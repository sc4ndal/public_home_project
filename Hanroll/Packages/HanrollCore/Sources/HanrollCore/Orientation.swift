import Foundation

/// 기기의 물리적 방향. UIDeviceOrientation 명명과 같다.
/// - landscapeLeft: 기기 윗부분이 왼쪽(홈 버튼/하단이 오른쪽)
/// - landscapeRight: 기기 윗부분이 오른쪽
public enum PhysicalOrientation: String, Codable, CaseIterable {
    case portrait, portraitUpsideDown, landscapeLeft, landscapeRight

    /// 세로 고정 UI에서 아이콘을 세상 기준으로 바로 세우기 위한 회전(도, 시계 방향 양수).
    public var iconRotationDegrees: Double {
        switch self {
        case .portrait: return 0
        case .landscapeLeft: return 90
        case .landscapeRight: return -90
        case .portraitUpsideDown: return 180
        }
    }

    /// 사진 출력 연결에 줄 회전 각도(iOS 17 videoRotationAngle 의미, 후면 카메라 기준).
    /// 센서 기본 방향은 landscapeLeft와 같다.
    public var captureRotationAngle: Double {
        switch self {
        case .portrait: return 90
        case .landscapeLeft: return 0
        case .landscapeRight: return 180
        case .portraitUpsideDown: return 270
        }
    }

    /// iOS 16 폴백에서 AVCaptureVideoOrientation 원시값.
    /// (AVCaptureVideoOrientation: portrait=1, portraitUpsideDown=2, landscapeRight=3, landscapeLeft=4)
    /// 기기 landscapeLeft는 비디오 landscapeRight에 해당한다(명명이 반대).
    public var videoOrientationRawValue: Int {
        switch self {
        case .portrait: return 1
        case .portraitUpsideDown: return 2
        case .landscapeLeft: return 3
        case .landscapeRight: return 4
        }
    }

    public var isLandscape: Bool { self == .landscapeLeft || self == .landscapeRight }
}

/// CoreMotion 중력 벡터로 기기 방향을 추정한다. 히스테리시스로 경계에서 흔들리지 않게 한다.
public struct OrientationEstimator {
    public private(set) var current: PhysicalOrientation
    /// 새 방향의 축 성분이 다른 축보다 이 값 이상 커야 전환한다.
    public var hysteresis: Double = 0.2
    /// 화면이 위/아래를 향해 거의 평평하면 방향을 바꾸지 않는다.
    public var flatThreshold: Double = 0.85

    public init(initial: PhysicalOrientation = .portrait) { current = initial }

    /// - Parameters: gx, gy, gz: CMDeviceMotion.gravity (단위 g)
    @discardableResult
    public mutating func update(gx: Double, gy: Double, gz: Double) -> PhysicalOrientation {
        guard gx.isFinite, gy.isFinite, gz.isFinite else { return current }
        if abs(gz) > flatThreshold { return current }
        let ax = abs(gx), ay = abs(gy)
        if ax > ay + hysteresis {
            current = gx < 0 ? .landscapeLeft : .landscapeRight
        } else if ay > ax + hysteresis {
            current = gy < 0 ? .portrait : .portraitUpsideDown
        }
        return current
    }
}

/// EXIF 방향값(1–8) 처리. 결과 사진은 픽셀에 방향을 반영한 뒤 1로 기록한다.
public enum EXIFOrientation {
    public static let up = 1

    public static func isValid(_ v: Int) -> Bool { (1...8).contains(v) }

    /// 이 방향값을 적용하면 가로·세로가 바뀌는지.
    public static func swapsDimensions(_ v: Int) -> Bool { (5...8).contains(v) }

    /// 원본 픽셀 크기와 EXIF 방향으로 바로 세운 뒤의 크기.
    public static func uprightSize(pixelSize: Size2, orientation: Int) -> Size2 {
        swapsDimensions(orientation) ? Size2(pixelSize.height, pixelSize.width) : pixelSize
    }
}
