import CoreImage
import Foundation
import HanrollCore
import ImageIO
import UniformTypeIdentifiers

/// 시뮬레이터·단위 테스트용 가짜 카메라. 합성한 샘플 장면으로 촬영·필터·앱 내부 저장 경로를 시험한다.
/// 실제 카메라나 Photos 저장을 검증한 것으로 보고하지 않는다.
final class SimulatedCameraService: CameraService {
    var onFrame: ((CIImage) -> Void)?
    var onEvent: ((CameraEvent) -> Void)?
    let isSimulated = true

    /// 가짜 장면의 측광 목표: 1/100초 × ISO 100
    static let sceneExposureProduct: Double = 1.0
    /// 프리뷰 버퍼 크기(세로)
    static let previewSize = CGSize(width: 720, height: 960)
    /// 촬영 결과 원본 크기(가로로 저장하고 EXIF 방향 6을 붙인다)
    static let photoSize = CGSize(width: 2400, height: 1800)

    private let queue = DispatchQueue(label: "hanroll.simcamera")
    private var timer: DispatchSourceTimer?
    private var command: DeviceExposureCommand = .auto(bias: 0)
    private var position: CameraPosition = .back
    private var lensFocal: Double = 28
    private let startTime = Date()
    private var frozenTime: Double?

    static let capabilities = DeviceCapabilities(
        position: .back,
        exposure: ExposureCapabilities(supportsCustom: true, supportsContinuousAuto: true, supportsBias: true,
                                       minISO: 25, maxISO: 3200, minDuration: 1.0 / 8000, maxDuration: 1,
                                       minBias: -3, maxBias: 3, lensAperture: 1.8),
        focus: FocusCapabilities(focusPointOfInterest: true, exposurePointOfInterest: true,
                                 continuousAutoFocus: true, manualLensPosition: true, minimumFocusDistanceMM: 100),
        flashModes: [.off], hasFrontCamera: true, hasBackCamera: true,
        baseFocalLength: 26, opticalZoomFactors: [], minZoom: 1, maxZoom: 10,
        depthDeliverySupported: false, isSimulated: true)

    func authorizationStatus() -> CameraAuthorization { .authorized }
    func requestAuthorization(_ completion: @escaping (Bool) -> Void) { completion(true) }

    func start(position: CameraPosition, lensFocal: Double) {
        queue.async { [weak self] in
            guard let self else { return }
            self.position = position
            self.lensFocal = lensFocal
            var caps = SimulatedCameraService.capabilities
            caps.position = position
            self.emit(.capabilities(caps))
            self.emitZoom()
            guard self.timer == nil else { return }
            let t = DispatchSource.makeTimerSource(queue: self.queue)
            t.schedule(deadline: .now(), repeating: 1.0 / 30)
            t.setEventHandler { [weak self] in self?.tick() }
            t.resume()
            self.timer = t
            self.emit(.state(.running))
        }
    }

    func stop() {
        queue.async { [weak self] in
            self?.timer?.cancel()
            self?.timer = nil
            self?.emit(.state(.idle))
        }
    }

    func apply(exposure: DeviceExposureCommand) {
        queue.async { [weak self] in self?.command = exposure }
    }

    func setExposureLock(_ locked: Bool) {}

    func focus(at devicePoint: Point2, lock: Bool) {
        emit(.focus(.focusing(devicePoint)))
        queue.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.emit(.focus(.succeeded)) }
    }

    func resetFocus() {}
    func setManualFocus(lensPosition: Double?) {}

    func setLensFocal(_ focal35: Double) {
        queue.async { [weak self] in
            self?.lensFocal = focal35
            self?.emitZoom()
        }
    }

    func capture(_ request: CaptureRequest, completion: @escaping (Result<CapturedPhoto, Error>) -> Void) {
        queue.async { [weak self] in
            guard let self else { return }
            let t = self.elapsed()
            let (duration, iso) = self.currentSensorValues()
            let scene = SimulatedCameraService.scene(time: t, size: SimulatedCameraService.photoSize.portrait,
                                                     ev: self.brightnessEV(), zoom: self.zoomFactor(), mirrored: self.position == .front)
            guard let data = SimulatedCameraService.encodeSamplePhoto(upright: scene, iso: iso, duration: duration) else {
                completion(.failure(CameraError.noPhotoData))
                return
            }
            completion(.success(CapturedPhoto(data: data, actualISO: iso, actualDuration: duration)))
        }
    }

    // MARK: 내부

    private func tick() {
        let image = SimulatedCameraService.scene(time: elapsed(), size: SimulatedCameraService.previewSize,
                                                 ev: brightnessEV(), zoom: zoomFactor(), mirrored: position == .front)
        onFrame?(image)
        let (d, i) = currentSensorValues()
        let offset: Double
        if case .auto = command { offset = 0 } else { offset = log2(d * i / SimulatedCameraService.sceneExposureProduct) }
        // 시뮬레이터: 초점은 약 0.6m(최소 0.1m 기준 렌즈 위치 0.83), 광원은 맑은 날 5200K로 가정
        emit(.meter(MeterReading(duration: d, iso: i, targetOffset: offset, lensPosition: 0.83, whiteBalanceKelvin: 5200)))
    }

    private func elapsed() -> Double { frozenTime ?? Date().timeIntervalSince(startTime) }

    private func currentSensorValues() -> (Double, Double) {
        switch command {
        case .auto(let bias): return (0.01 * pow(2, bias), 100)
        case .custom(let d, let i): return (d, i)
        }
    }

    /// 설정값에 따른 장면 밝기(EV). 파인더 밝기에 반영된다.
    private func brightnessEV() -> Double {
        switch command {
        case .auto(let bias): return bias
        case .custom(let d, let i): return log2(d * i / SimulatedCameraService.sceneExposureProduct)
        }
    }

    private func zoomFactor() -> Double {
        let plan = LensMapping.plan(lensFocal: lensFocal, baseFocal: SimulatedCameraService.capabilities.baseFocalLength,
                                    opticalFactors: [], minZoom: 1, maxZoom: 10)
        return plan.zoomFactor
    }

    private func emitZoom() {
        emit(.zoom(LensMapping.plan(lensFocal: lensFocal, baseFocal: SimulatedCameraService.capabilities.baseFocalLength,
                                    opticalFactors: [], minZoom: 1, maxZoom: 10)))
    }

    private func emit(_ e: CameraEvent) {
        DispatchQueue.main.async { [weak self] in self?.onEvent?(e) }
    }

    /// 움직이는 합성 장면(하늘 그라데이션 + 색 막대 + 원 + 체커). 크기 단위는 짧은 변 비율.
    static func scene(time: Double, size: CGSize, ev: Double, zoom: Double, mirrored: Bool) -> CIImage {
        let rect = CGRect(origin: .zero, size: size)
        let s = min(size.width, size.height)
        let sky = CIFilter(name: "CILinearGradient", parameters: [
            "inputPoint0": CIVector(x: 0, y: 0),
            "inputPoint1": CIVector(x: 0, y: size.height),
            "inputColor0": CIColor(red: 0.85, green: 0.6, blue: 0.35),
            "inputColor1": CIColor(red: 0.25, green: 0.45, blue: 0.85),
        ])!.outputImage!.cropped(to: rect)
        let checker = CIFilter(name: "CICheckerboardGenerator", parameters: [
            "inputCenter": CIVector(x: size.width / 2, y: 0),
            "inputColor0": CIColor(red: 0.15, green: 0.15, blue: 0.15),
            "inputColor1": CIColor(red: 0.9, green: 0.9, blue: 0.88),
            "inputWidth": s * 0.06,
            "inputSharpness": 1,
        ])!.outputImage!.cropped(to: CGRect(x: 0, y: 0, width: size.width, height: size.height * 0.25))
        let phase = CGFloat(sin(time * 0.8))
        let sun = CIFilter(name: "CIRadialGradient", parameters: [
            "inputCenter": CIVector(x: size.width * (0.5 + 0.25 * phase), y: size.height * 0.62),
            "inputRadius0": s * 0.12,
            "inputRadius1": s * 0.14,
            "inputColor0": CIColor(red: 1, green: 0.95, blue: 0.8),
            "inputColor1": CIColor(red: 0, green: 0, blue: 0, alpha: 0),
        ])!.outputImage!.cropped(to: rect)
        var bars = CIImage.empty()
        let colors: [CIColor] = [CIColor(red: 0.85, green: 0.1, blue: 0.1), CIColor(red: 0.1, green: 0.7, blue: 0.2),
                                 CIColor(red: 0.1, green: 0.25, blue: 0.85), CIColor(red: 0.95, green: 0.85, blue: 0.1)]
        for (i, c) in colors.enumerated() {
            let w = size.width / CGFloat(colors.count)
            bars = CIImage(color: c).cropped(to: CGRect(x: CGFloat(i) * w, y: size.height * 0.25, width: w, height: size.height * 0.08))
                .composited(over: bars)
        }
        var image = sun.composited(over: bars.composited(over: checker.composited(over: sky)))
        // 줌: 중앙 확대
        if zoom > 1.0001 {
            let z = CGFloat(zoom)
            image = image.transformed(by: CGAffineTransform(translationX: -size.width / 2, y: -size.height / 2)
                .concatenating(CGAffineTransform(scaleX: z, y: z))
                .concatenating(CGAffineTransform(translationX: size.width / 2, y: size.height / 2)))
        }
        if mirrored {
            image = image.transformed(by: CGAffineTransform(scaleX: -1, y: 1).concatenating(CGAffineTransform(translationX: size.width, y: 0)))
        }
        // 노출값에 따른 밝기
        let clampedEV = min(max(ev.isFinite ? ev : 0, -6), 6)
        image = image.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: clampedEV])
        return image.cropped(to: rect)
    }

    /// 바로 선 장면을 가로 픽셀 + EXIF 방향 6으로 저장하고, 제거 경로 시험을 위해 가짜 GPS를 넣는다.
    static func encodeSamplePhoto(upright: CIImage, iso: Double, duration: Double) -> Data? {
        // 방향 6(오른쪽-위)으로 표시될 때 바로 서도록 픽셀은 반시계 90도로 눕혀 저장한다.
        let stored = upright.oriented(.left)
        let normalized = stored.transformed(by: CGAffineTransform(translationX: -stored.extent.minX, y: -stored.extent.minY))
        guard let cg = SharedCI.context.createCGImage(normalized, from: normalized.extent, format: .RGBA8,
                                                      colorSpace: CGColorSpace(name: CGColorSpace.sRGB)) else { return nil }
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        let props: [String: Any] = [
            kCGImagePropertyOrientation as String: 6,
            kCGImagePropertyGPSDictionary as String: [
                kCGImagePropertyGPSLatitude as String: 12.3456,
                kCGImagePropertyGPSLatitudeRef as String: "N",
                kCGImagePropertyGPSLongitude as String: 65.4321,
                kCGImagePropertyGPSLongitudeRef as String: "E",
            ],
            kCGImagePropertyExifDictionary as String: [
                kCGImagePropertyExifISOSpeedRatings as String: [iso],
                kCGImagePropertyExifExposureTime as String: duration,
            ],
            kCGImageDestinationLossyCompressionQuality as String: 0.92,
        ]
        CGImageDestinationAddImage(dest, cg, props as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }
}

private extension CGSize {
    var portrait: CGSize { width > height ? CGSize(width: height, height: width) : self }
}
