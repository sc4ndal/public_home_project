import CoreImage
import Foundation
import HanrollCore

enum CameraPosition: String, Codable {
    case back, front
    var toggled: CameraPosition { self == .back ? .front : .back }
}

enum FlashSetting: String, CaseIterable, Codable {
    case off, auto, on
    var label: String {
        switch self {
        case .off: return "플래시 끔"
        case .auto: return "플래시 자동"
        case .on: return "플래시 켬"
        }
    }
    var symbol: String {
        switch self {
        case .off: return "bolt.slash"
        case .auto: return "bolt.badge.automatic"
        case .on: return "bolt.fill"
        }
    }
}

enum CameraAuthorization: Equatable {
    case notDetermined, authorized, denied, restricted
}

struct FocusCapabilities: Equatable {
    var focusPointOfInterest = false
    var exposurePointOfInterest = false
    var continuousAutoFocus = false
    var manualLensPosition = false
    /// 최소 초점 거리(mm). 알 수 없으면 nil.
    var minimumFocusDistanceMM: Int?

    var reasonIfFocusUnavailable: String? {
        focusPointOfInterest ? nil : "이 카메라는 초점 위치를 지정할 수 없어요. 노출 위치만 맞춰요."
    }
}

/// 현재 선택된 카메라의 지원 범위. 모두 하드웨어에서 읽는다.
struct DeviceCapabilities: Equatable {
    var position: CameraPosition
    var exposure: ExposureCapabilities
    var focus: FocusCapabilities
    var flashModes: [FlashSetting]
    var hasFrontCamera: Bool
    var hasBackCamera: Bool
    /// 줌 1.0에서의 35mm 환산 초점거리
    var baseFocalLength: Double
    var opticalZoomFactors: [Double]
    var minZoom: Double
    var maxZoom: Double
    var depthDeliverySupported: Bool
    var isSimulated: Bool

    var flashUnavailableReason: String? {
        if isSimulated { return "시뮬레이터에는 플래시가 없어요." }
        return flashModes.contains(.on) ? nil : "이 카메라는 플래시를 지원하지 않아요."
    }

    static let none = DeviceCapabilities(
        position: .back,
        exposure: ExposureCapabilities(supportsCustom: false, supportsContinuousAuto: false, supportsBias: false,
                                       minISO: .nan, maxISO: .nan, minDuration: .nan, maxDuration: .nan,
                                       minBias: 0, maxBias: 0, lensAperture: nil),
        focus: FocusCapabilities(), flashModes: [.off], hasFrontCamera: false, hasBackCamera: false,
        baseFocalLength: CameraConstants.fallbackBaseFocalLength, opticalZoomFactors: [], minZoom: 1, maxZoom: 1,
        depthDeliverySupported: false, isSimulated: false)
}

enum CameraConstants {
    /// 기기 화각을 읽지 못할 때 쓰는 줌 1.0의 35mm 환산 초점거리(문서화된 대체값).
    static let fallbackBaseFocalLength: Double = 26
    /// 프리뷰 버퍼 회전: UI가 세로 고정이므로 항상 세로 기준(센서 대비 시계 방향 90도).
    static let previewRotation: DisplayRotation = .r90
}

enum CameraSessionState: Equatable {
    case idle
    case running
    case interrupted(String)
    case failed(String)
}

enum FocusEvent: Equatable {
    case focusing(Point2)
    case succeeded
    case failed
    /// 초점 지정 미지원(노출만 맞춤)
    case exposureOnly
    /// 장면이 바뀌어 탭한 위치를 버리고 가운데 연속 자동 초점으로 돌아감
    case released
}

enum CameraEvent {
    case state(CameraSessionState)
    case capabilities(DeviceCapabilities)
    case meter(MeterReading)
    case focus(FocusEvent)
    case zoom(LensMapping.ZoomPlan)
    /// 열·전력 부담 단계가 바뀜(되돌릴 때는 잠시 지켜본 뒤)
    case pressure(CapturePressure)
}

struct CaptureRequest {
    var flash: FlashSetting
    /// 셔터를 누른 순간의 기기 방향
    var orientation: PhysicalOrientation
    /// 수동(custom) 노출로 찍는지. 화질 우선순위 선택에 쓴다.
    var customExposure: Bool
}

struct CapturedPhoto {
    var data: Data
    /// 캡처 결과 메타데이터의 실제 ISO·노출 시간(있으면)
    var actualISO: Double?
    var actualDuration: Double?
}

enum CameraError: LocalizedError {
    case noDevice
    case configurationFailed(String)
    case notRunning
    case noPhotoData
    case busy

    var errorDescription: String? {
        switch self {
        case .noDevice: return "사용할 수 있는 카메라가 없어요."
        case .configurationFailed(let m): return "카메라를 준비하지 못했어요: \(m)"
        case .notRunning: return "카메라가 아직 준비되지 않았어요."
        case .noPhotoData: return "사진 데이터를 받지 못했어요."
        case .busy: return "이전 촬영을 처리하고 있어요."
        }
    }
}

/// 카메라 세션·촬영을 감싼 서비스. 실기기(AVCameraService)와 시뮬레이터/테스트(SimulatedCameraService)가 구현한다.
protocol CameraService: AnyObject {
    /// 프리뷰 프레임(세로로 회전된 버퍼). 비디오 큐에서 호출된다.
    var onFrame: ((CIImage) -> Void)? { get set }
    /// 상태 이벤트. 메인 스레드에서 호출된다.
    var onEvent: ((CameraEvent) -> Void)? { get set }

    var isSimulated: Bool { get }
    func authorizationStatus() -> CameraAuthorization
    func requestAuthorization(_ completion: @escaping (Bool) -> Void)

    /// lensFocal: 처음부터 이 렌즈(35mm 환산)에 맞는 물리 카메라로 연다.
    func start(position: CameraPosition, lensFocal: Double)
    func stop()
    func apply(exposure: DeviceExposureCommand)
    func setExposureLock(_ locked: Bool)
    func focus(at devicePoint: Point2, lock: Bool)
    func resetFocus()
    /// nil이면 연속 자동 초점으로 돌아간다.
    func setManualFocus(lensPosition: Double?)
    func setLensFocal(_ focal35: Double)
    /// 촬영. completion은 임의 스레드에서 한 번 호출된다.
    func capture(_ request: CaptureRequest, completion: @escaping (Result<CapturedPhoto, Error>) -> Void)
}
