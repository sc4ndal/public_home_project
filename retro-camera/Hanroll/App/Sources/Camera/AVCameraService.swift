import AVFoundation
import CoreImage
import Foundation
import HanrollCore
import ImageIO

/// 실기기 카메라. AVCaptureSession + AVCaptureVideoDataOutput(프리뷰) + AVCapturePhotoOutput(촬영).
/// 모든 세션·장치 조작은 sessionQueue에서 한다.
final class AVCameraService: NSObject, CameraService {
    var onFrame: ((CIImage) -> Void)?
    var onEvent: ((CameraEvent) -> Void)?
    let isSimulated = false

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "hanroll.camera.session")
    private let videoQueue = DispatchQueue(label: "hanroll.camera.video", qos: .userInteractive)
    private let videoOutput = AVCaptureVideoDataOutput()
    private let photoOutput = AVCapturePhotoOutput()

    private var input: AVCaptureDeviceInput?
    private var device: AVCaptureDevice?
    private var position: CameraPosition = .back
    private var outputsAdded = false
    /// iOS 17 AVCaptureDevice.RotationCoordinator (iOS 16에서는 nil)
    private var rotationCoordinator: AnyObject?
    private var inFlight: [Int64: PhotoCaptureDelegate] = [:]
    private var meterTimer: DispatchSourceTimer?
    private var notificationTokens: [NSObjectProtocol] = []
    private var focusObservation: NSKeyValueObservation?
    private var focusTimeout: DispatchWorkItem?
    private var awaitingFocusResult = false
    private var focusLocked = false
    private var manualFocusActive = false
    private var exposureLocked = false
    private var currentCommand: DeviceExposureCommand = .auto(bias: 0)
    /// 노출 고정을 예약한 작업(측광이 끝날 시간을 준 뒤 고정)
    private var exposureLockWork: DispatchWorkItem?
    /// 수동 노출이 센서에 적용될 때까지 촬영을 미룬다. sessionQueue에서만 다룬다.
    private var exposureSettle = ExposureSettle()
    private var exposureWaitLimit: Double = 0
    private var waitingCaptures: [Int: (Bool) -> Void] = [:]
    /// 열·전력 부담에 따라 프레임을 줄인다. sessionQueue에서만 다룬다.
    private var pressureObservation: NSKeyValueObservation?
    private var pressureGovernor = CapturePressureGovernor()
    private var frameRateLimited = false
    private var lensFocal: Double = 28
    private(set) var capabilities = DeviceCapabilities.none

    override init() {
        super.init()
        observeSessionNotifications()
    }

    deinit {
        for token in notificationTokens { NotificationCenter.default.removeObserver(token) }
    }

    // MARK: 권한

    func authorizationStatus() -> CameraAuthorization {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return .authorized
        case .notDetermined: return .notDetermined
        case .denied: return .denied
        case .restricted: return .restricted
        @unknown default: return .denied
        }
    }

    func requestAuthorization(_ completion: @escaping (Bool) -> Void) {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async { completion(granted) }
        }
    }

    // MARK: 세션

    func start(position: CameraPosition, lensFocal: Double) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            self.lensFocal = lensFocal
            guard self.authorizationStatus() == .authorized else { return }
            do {
                if self.device == nil || self.position != position || self.lensNeedsOtherCamera() {
                    try self.configure(position: position)
                }
                if !self.session.isRunning {
                    self.session.startRunning()
                }
                self.startMeterTimer()
                self.emit(.state(self.session.isRunning ? .running : .failed("카메라 세션을 시작하지 못했어요.")))
            } catch {
                self.emit(.state(.failed(error.localizedDescription)))
            }
        }
    }

    func stop() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            self.meterTimer?.cancel()
            self.meterTimer = nil
            self.dropWaitingCaptures()
            if self.session.isRunning { self.session.stopRunning() }
            self.emit(.state(.idle))
        }
    }

    /// 후면은 물리 카메라(초광각·광각·망원)를 직접 쓴다.
    /// 여러 렌즈를 묶은 가상 카메라(builtInTripleCamera·DualWide·Dual)는 custom 노출(셔터·ISO 직접 조절)과
    /// 수동 초점(렌즈 위치 고정)을 지원하지 않는다(Apple AVCaptureDevice.DeviceType 문서).
    /// 그래서 렌즈 mm에 맞는 물리 카메라를 골라 그 위에서 크롭한다. 대신 가까이 찍을 때 초광각으로 자동 전환(매크로)은 없다.
    private static func backCameras() -> [AVCaptureDevice] {
        let types: [AVCaptureDevice.DeviceType] = [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera]
        return types.compactMap { AVCaptureDevice.default($0, for: .video, position: .back) }
    }

    private static func frontCamera() -> AVCaptureDevice? {
        AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
    }

    /// 카메라 하나의 35mm 환산 초점거리(현재 포맷의 수평 화각에서 계산)
    private static func equivalentFocal(_ d: AVCaptureDevice) -> Double {
        LensMapping.equivalentFocalLength(horizontalFOVDegrees: Double(d.activeFormat.videoFieldOfView)) ?? .nan
    }

    private static func findDevice(_ position: CameraPosition, lensFocal: Double) -> AVCaptureDevice? {
        if position == .front { return frontCamera() }
        let cameras = backCameras()
        guard let i = LensMapping.choosePhysicalCamera(lensFocal: lensFocal, cameraFocals: cameras.map(equivalentFocal)) else {
            return cameras.first { $0.deviceType == .builtInWideAngleCamera } ?? cameras.first
        }
        return cameras[i]
    }

    /// 후면에서 지금 렌즈에 맞는 물리 카메라가 쓰는 중인 것과 다른지(예: 망원이 있는 기기의 85mm)
    private func lensNeedsOtherCamera() -> Bool {
        guard position == .back, let current = device,
              let best = AVCameraService.findDevice(.back, lensFocal: lensFocal) else { return false }
        return best.uniqueID != current.uniqueID
    }

    /// sessionQueue에서만 호출
    private func configure(position: CameraPosition) throws {
        // 이전 카메라의 노출을 기다리던 촬영은 찍을 수 없다.
        dropWaitingCaptures()
        guard let newDevice = AVCameraService.findDevice(position, lensFocal: lensFocal) else { throw CameraError.noDevice }
        if frameRateLimited, let old = device { releaseFrameRateLimit(old) }
        let newInput: AVCaptureDeviceInput
        do {
            newInput = try AVCaptureDeviceInput(device: newDevice)
        } catch {
            throw CameraError.configurationFailed(error.localizedDescription)
        }

        session.beginConfiguration()
        if session.canSetSessionPreset(.photo) { session.sessionPreset = .photo }
        if let old = input { session.removeInput(old) }
        guard session.canAddInput(newInput) else {
            if let old = input, session.canAddInput(old) { session.addInput(old) }
            session.commitConfiguration()
            throw CameraError.configurationFailed("입력을 추가할 수 없어요.")
        }
        session.addInput(newInput)

        if !outputsAdded {
            videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
            // 늦은 프레임은 버려 처리 큐가 쌓이지 않게 한다.
            videoOutput.alwaysDiscardsLateVideoFrames = true
            videoOutput.setSampleBufferDelegate(self, queue: videoQueue)
            guard session.canAddOutput(videoOutput), session.canAddOutput(photoOutput) else {
                session.commitConfiguration()
                throw CameraError.configurationFailed("출력을 추가할 수 없어요.")
            }
            session.addOutput(videoOutput)
            session.addOutput(photoOutput)
            photoOutput.maxPhotoQualityPrioritization = .balanced
            outputsAdded = true
        }
        configurePreviewConnection(front: position == .front)
        session.commitConfiguration()

        input = newInput
        device = newDevice
        self.position = position
        focusLocked = false
        manualFocusActive = false
        exposureLocked = false

        // 출력이 연결되고 세션 프리셋이 반영된 activeFormat 기준으로 최대 사진 크기를 고른다.
        session.beginConfiguration()
        configureMaxPhotoDimensions(for: newDevice)
        session.commitConfiguration()

        if #available(iOS 17.0, *) {
            rotationCoordinator = AVCaptureDevice.RotationCoordinator(device: newDevice, previewLayer: nil)
        }
        configureDeviceDefaults(newDevice)
        observeFocus(newDevice)
        observePressure(newDevice)
        capabilities = readCapabilities(newDevice)
        emit(.capabilities(capabilities))
        applyLensFocalLocked()
        applyExposureLocked(currentCommand)
    }

    private func configurePreviewConnection(front: Bool) {
        guard let conn = videoOutput.connection(with: .video) else { return }
        if #available(iOS 17.0, *) {
            if conn.isVideoRotationAngleSupported(90) { conn.videoRotationAngle = 90 }
        } else {
            if conn.isVideoOrientationSupported { conn.videoOrientation = .portrait }
        }
        if conn.isVideoMirroringSupported {
            conn.automaticallyAdjustsVideoMirroring = false
            conn.isVideoMirrored = front
        }
    }

    private func configureMaxPhotoDimensions(for device: AVCaptureDevice) {
        let supported = device.activeFormat.supportedMaxPhotoDimensions
        let sizes = supported.map { Size2(Double($0.width), Double($0.height)) }
        guard let chosen = PhotoDimensionPolicy.choose(supported: sizes, physicalMemory: ProcessInfo.processInfo.physicalMemory),
              let match = supported.first(where: { Double($0.width) == chosen.width && Double($0.height) == chosen.height })
        else { return }
        photoOutput.maxPhotoDimensions = match
    }

    private func configureDeviceDefaults(_ d: AVCaptureDevice) {
        do {
            try d.lockForConfiguration()
            defer { d.unlockForConfiguration() }
            if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
            if d.isExposureModeSupported(.continuousAutoExposure) { d.exposureMode = .continuousAutoExposure }
            // 화이트밸런스는 자동만 쓴다(WhiteBalancePolicy). 지원하지 않으면 기기 상태를 그대로 둔다.
            if d.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) { d.whiteBalanceMode = .continuousAutoWhiteBalance }
            d.isSubjectAreaChangeMonitoringEnabled = true
        } catch {
            emit(.state(.failed("카메라 설정을 바꾸지 못했어요.")))
        }
    }

    private func readCapabilities(_ d: AVCaptureDevice) -> DeviceCapabilities {
        let fmt = d.activeFormat
        let exposure = ExposureCapabilities(
            supportsCustom: d.isExposureModeSupported(.custom),
            supportsContinuousAuto: d.isExposureModeSupported(.continuousAutoExposure),
            supportsBias: d.maxExposureTargetBias > d.minExposureTargetBias,
            minISO: Double(fmt.minISO), maxISO: Double(fmt.maxISO),
            minDuration: fmt.minExposureDuration.seconds, maxDuration: fmt.maxExposureDuration.seconds,
            minBias: Double(d.minExposureTargetBias), maxBias: Double(d.maxExposureTargetBias),
            lensAperture: Double(d.lensAperture))
        let focus = FocusCapabilities(
            focusPointOfInterest: d.isFocusPointOfInterestSupported && d.isFocusModeSupported(.autoFocus),
            exposurePointOfInterest: d.isExposurePointOfInterestSupported,
            continuousAutoFocus: d.isFocusModeSupported(.continuousAutoFocus),
            manualLensPosition: d.isLockingFocusWithCustomLensPositionSupported,
            minimumFocusDistanceMM: d.minimumFocusDistance > 0 ? d.minimumFocusDistance : nil)
        var flash: [FlashSetting] = [.off]
        if d.hasFlash {
            let modes = photoOutput.supportedFlashModes
            if modes.contains(.auto) { flash.append(.auto) }
            if modes.contains(.on) { flash.append(.on) }
        }
        let base = LensMapping.equivalentFocalLength(horizontalFOVDegrees: Double(fmt.videoFieldOfView))
            ?? CameraConstants.fallbackBaseFocalLength
        return DeviceCapabilities(
            position: position, exposure: exposure, focus: focus, flashModes: flash,
            hasFrontCamera: AVCameraService.frontCamera() != nil,
            hasBackCamera: !AVCameraService.backCameras().isEmpty,
            baseFocalLength: base,
            opticalZoomFactors: d.virtualDeviceSwitchOverVideoZoomFactors.map { $0.doubleValue },
            minZoom: Double(d.minAvailableVideoZoomFactor), maxZoom: Double(d.maxAvailableVideoZoomFactor),
            depthDeliverySupported: photoOutput.isDepthDataDeliverySupported,
            isSimulated: false)
    }

    // MARK: 노출

    func apply(exposure: DeviceExposureCommand) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            self.currentCommand = exposure
            self.applyExposureLocked(exposure)
        }
    }

    /// sessionQueue에서만 호출. 하드웨어 범위로 한 번 더 제한한 값만 넘긴다.
    private func applyExposureLocked(_ command: DeviceExposureCommand) {
        guard let d = device else { return }
        var relock = false
        do {
            try d.lockForConfiguration()
            defer { d.unlockForConfiguration() }
            switch command {
            case .auto(let bias):
                if d.isExposureModeSupported(.continuousAutoExposure), d.exposureMode == .custom {
                    // 수동에서 자동으로 돌아오면 다시 측광한다. 초점·노출 고정 중이었으면 측광 뒤 다시 고정한다.
                    d.exposureMode = .continuousAutoExposure
                    exposureLocked = false
                    relock = focusLocked
                }
                let b = Float(min(max(bias, Double(d.minExposureTargetBias)), Double(d.maxExposureTargetBias)))
                if b.isFinite { d.setExposureTargetBias(b, completionHandler: nil) }
            case .custom(let duration, let iso):
                guard d.isExposureModeSupported(.custom) else { return }
                let fmt = d.activeFormat
                let range = CMTimeRange(start: fmt.minExposureDuration, end: fmt.maxExposureDuration)
                let requested = CMTime(seconds: duration.isFinite ? duration : fmt.minExposureDuration.seconds,
                                       preferredTimescale: 1_000_000_000)
                let t = CMTimeClampToRange(requested, range: range)
                let i = Float(min(max(iso.isFinite ? iso : Double(fmt.minISO), Double(fmt.minISO)), Double(fmt.maxISO)))
                // custom 모드에서는 EV를 duration·ISO 계산에 이미 반영했으므로 bias는 0으로 둔다.
                if d.exposureTargetBias != 0 { d.setExposureTargetBias(0, completionHandler: nil) }
                exposureLocked = false
                exposureWaitLimit = ExposureSettle.timeout(previousShutter: d.exposureDuration.seconds, newShutter: t.seconds)
                let generation = exposureSettle.issue()
                d.setExposureModeCustom(duration: t, iso: i) { [weak self] _ in
                    self?.sessionQueue.async { self?.exposureApplied(generation) }
                }
            }
        } catch {
            emit(.state(.failed("노출을 바꾸지 못했어요.")))
        }
        if relock { lockExposureAfterMetering() }
    }

    /// 보낸 노출 값이 센서에 적용됐다. 그 값을 기다리던 촬영을 한다.
    private func exposureApplied(_ generation: Int) {
        for id in exposureSettle.complete(generation) { waitingCaptures.removeValue(forKey: id)?(true) }
    }

    /// 카메라가 바뀌거나 멈출 때: 기다리던 촬영을 실패로 끝낸다(컷은 쓰지 않는다).
    private func dropWaitingCaptures() {
        for id in exposureSettle.reset() { waitingCaptures.removeValue(forKey: id)?(false) }
    }

    /// 측광이 끝날 시간을 준 뒤 노출을 고정한다(구현 가정). 그사이 고정이 풀리면 하지 않는다.
    private func lockExposureAfterMetering() {
        exposureLockWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.focusLocked else { return }
            self.setExposureLock(true)
        }
        exposureLockWork = work
        sessionQueue.asyncAfter(deadline: .now() + 0.6, execute: work)
    }

    func setExposureLock(_ locked: Bool) {
        sessionQueue.async { [weak self] in
            guard let self, let d = self.device else { return }
            guard case .auto = self.currentCommand else { return }
            do {
                try d.lockForConfiguration()
                defer { d.unlockForConfiguration() }
                if locked, d.isExposureModeSupported(.locked) {
                    d.exposureMode = .locked
                    self.exposureLocked = true
                } else if !locked, d.isExposureModeSupported(.continuousAutoExposure) {
                    d.exposureMode = .continuousAutoExposure
                    self.exposureLocked = false
                }
            } catch {}
        }
    }

    private func startMeterTimer() {
        meterTimer?.cancel()
        let timer = DispatchSource.makeTimerSource(queue: sessionQueue)
        timer.schedule(deadline: .now() + 0.25, repeating: 0.25)
        timer.setEventHandler { [weak self] in
            guard let self, let d = self.device else { return }
            let reading = MeterReading(duration: d.exposureDuration.seconds, iso: Double(d.iso),
                                       targetOffset: Double(d.exposureTargetOffset),
                                       lensPosition: Double(d.lensPosition),
                                       whiteBalanceKelvin: Self.sceneKelvin(d))
            self.emit(.meter(reading))
            self.pressureChanged(self.pressureGovernor.tick(at: Self.now()))
            self.updateFrameRateLimit(d)
        }
        timer.resume()
        meterTimer = timer
    }

    /// 자동 화이트밸런스가 맞춘 이득값으로 장면 광원 색온도를 추정한다(필름 색온도 재현용).
    private static func sceneKelvin(_ d: AVCaptureDevice) -> Double? {
        let g = d.deviceWhiteBalanceGains
        let maxGain = d.maxWhiteBalanceGain
        guard maxGain >= 1, g.redGain.isFinite, g.greenGain.isFinite, g.blueGain.isFinite else { return nil }
        // 범위 밖 이득값을 넘기면 예외가 나므로 1…최대로 맞춘다.
        func clamp(_ v: Float) -> Float { min(max(v, 1), maxGain) }
        let safe = AVCaptureDevice.WhiteBalanceGains(redGain: clamp(g.redGain), greenGain: clamp(g.greenGain),
                                                     blueGain: clamp(g.blueGain))
        let auto = d.whiteBalanceMode == .continuousAutoWhiteBalance || d.whiteBalanceMode == .autoWhiteBalance
        return WhiteBalancePolicy.sceneKelvin(autoRunning: auto,
                                              measured: Double(d.temperatureAndTintValues(for: safe).temperature))
    }

    // MARK: 열·전력 부담

    private static func now() -> Double { Date().timeIntervalSinceReferenceDate }

    private func observePressure(_ d: AVCaptureDevice) {
        pressureObservation = d.observe(\.systemPressureState, options: [.initial, .new]) { [weak self] dev, _ in
            let level = CapturePressure(dev.systemPressureState.level)
            self?.sessionQueue.async {
                guard let self, self.device === dev else { return }
                self.pressureChanged(self.pressureGovernor.report(level, at: Self.now()))
            }
        }
    }

    private func pressureChanged(_ changed: Bool) {
        if changed { emit(.pressure(pressureGovernor.applied)) }
    }

    /// 부담 단계에 맞춰 카메라가 보내는 프레임 상한을 걸거나 푼다. 찍는 중이거나 노출 적용을 기다릴 때는 바꾸지 않는다
    /// (측광 주기마다 다시 보므로 끝나면 반영된다). sessionQueue에서만 호출.
    private func updateFrameRateLimit(_ d: AVCaptureDevice) {
        guard inFlight.isEmpty, waitingCaptures.isEmpty else { return }
        var shutter: Double?
        if case .custom(let t, _) = currentCommand { shutter = t }
        let ranges = d.activeFormat.videoSupportedFrameRateRanges.filter { $0.minFrameRate <= $0.maxFrameRate }
        let change = CapturePressurePlan(pressureGovernor.applied)
            .frameRateChange(supported: ranges.map { $0.minFrameRate...$0.maxFrameRate }, fixedShutter: shutter,
                             limited: frameRateLimited)
        switch change {
        case .keep: break
        case .reset: releaseFrameRateLimit(d)
        case .limit(let rate):
            // 지원 범위의 끝값은 기기가 준 시간을 그대로 쓴다. 범위를 조금이라도 벗어나면 예외가 난다.
            let duration = ranges.first { $0.minFrameRate == rate }?.maxFrameDuration
                ?? ranges.first { $0.maxFrameRate == rate }?.minFrameDuration
                ?? CMTime(value: 1, timescale: CMTimeScale(rate.rounded()))
            guard d.activeVideoMinFrameDuration != duration, (try? d.lockForConfiguration()) != nil else { return }
            if d.activeVideoMaxFrameDuration < duration { d.activeVideoMaxFrameDuration = duration }
            d.activeVideoMinFrameDuration = duration
            d.unlockForConfiguration()
            frameRateLimited = true
        }
    }

    private func releaseFrameRateLimit(_ d: AVCaptureDevice) {
        guard (try? d.lockForConfiguration()) != nil else { return }
        d.activeVideoMinFrameDuration = .invalid
        d.activeVideoMaxFrameDuration = .invalid
        d.unlockForConfiguration()
        frameRateLimited = false
    }

    // MARK: 초점

    private func observeFocus(_ d: AVCaptureDevice) {
        focusObservation = d.observe(\.isAdjustingFocus, options: [.new]) { [weak self] dev, _ in
            guard let self else { return }
            self.sessionQueue.async {
                guard self.awaitingFocusResult, !dev.isAdjustingFocus else { return }
                self.awaitingFocusResult = false
                self.focusTimeout?.cancel()
                if self.focusLocked, dev.isFocusModeSupported(.locked), (try? dev.lockForConfiguration()) != nil {
                    dev.focusMode = .locked
                    dev.unlockForConfiguration()
                }
                self.emit(.focus(.succeeded))
            }
        }
    }

    func focus(at p: Point2, lock: Bool) {
        sessionQueue.async { [weak self] in
            guard let self, let d = self.device else { return }
            let point = CGPoint(x: p.x, y: p.y)
            var focusing = false
            do {
                try d.lockForConfiguration()
                defer { d.unlockForConfiguration() }
                self.manualFocusActive = false
                if d.isFocusPointOfInterestSupported, d.isFocusModeSupported(.autoFocus) {
                    d.focusPointOfInterest = point
                    d.focusMode = .autoFocus
                    focusing = true
                }
                if case .auto = self.currentCommand, d.isExposurePointOfInterestSupported {
                    d.exposurePointOfInterest = point
                    if lock, d.isExposureModeSupported(.autoExpose) {
                        d.exposureMode = .autoExpose
                    } else if d.isExposureModeSupported(.continuousAutoExposure) {
                        d.exposureMode = .continuousAutoExposure
                    }
                }
                self.focusLocked = lock
                self.exposureLocked = false
                // 고정 중에는 장면 변화로 다시 맞추지 않는다.
                d.isSubjectAreaChangeMonitoringEnabled = !lock
            } catch {
                self.emit(.focus(.failed))
                return
            }
            self.exposureLockWork?.cancel()
            if lock, case .auto = self.currentCommand { self.lockExposureAfterMetering() }
            if focusing {
                self.awaitingFocusResult = true
                self.emit(.focus(.focusing(p)))
                let timeout = DispatchWorkItem { [weak self] in
                    guard let self, self.awaitingFocusResult else { return }
                    self.awaitingFocusResult = false
                    self.emit(.focus(.failed))
                }
                self.focusTimeout?.cancel()
                self.focusTimeout = timeout
                self.sessionQueue.asyncAfter(deadline: .now() + 2.5, execute: timeout)
            } else {
                self.emit(.focus(.exposureOnly))
            }
        }
    }

    func resetFocus() {
        sessionQueue.async { [weak self] in
            guard let self, let d = self.device else { return }
            self.focusLocked = false
            self.manualFocusActive = false
            self.forgetFocusResult()
            do {
                try d.lockForConfiguration()
                defer { d.unlockForConfiguration() }
                let center = CGPoint(x: 0.5, y: 0.5)
                if d.isFocusPointOfInterestSupported { d.focusPointOfInterest = center }
                if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
                if case .auto = self.currentCommand {
                    if d.isExposurePointOfInterestSupported { d.exposurePointOfInterest = center }
                    if d.isExposureModeSupported(.continuousAutoExposure) { d.exposureMode = .continuousAutoExposure }
                    self.exposureLocked = false
                }
                d.isSubjectAreaChangeMonitoringEnabled = true
            } catch {}
        }
    }

    /// 탭 초점의 결과를 더 기다리지 않는다(다른 초점 방식으로 바뀜).
    private func forgetFocusResult() {
        awaitingFocusResult = false
        focusTimeout?.cancel()
    }

    func setManualFocus(lensPosition: Double?) {
        sessionQueue.async { [weak self] in
            guard let self, let d = self.device else { return }
            guard let lp = lensPosition else {
                self.manualFocusActive = false
                self.resetFocus()
                return
            }
            guard d.isLockingFocusWithCustomLensPositionSupported else { return }
            let value = Float(min(max(lp.isFinite ? lp : 0.5, 0), 1))
            self.forgetFocusResult()
            if self.focusLocked {
                // 화면의 "초점·노출 고정"이 풀리므로 노출 고정도 같이 푼다.
                self.focusLocked = false
                self.setExposureLock(false)
            }
            do {
                try d.lockForConfiguration()
                defer { d.unlockForConfiguration() }
                self.manualFocusActive = true
                d.isSubjectAreaChangeMonitoringEnabled = false
                d.setFocusModeLocked(lensPosition: value, completionHandler: nil)
            } catch {}
        }
    }

    // MARK: 렌즈(줌)

    func setLensFocal(_ focal35: Double) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            self.lensFocal = focal35
            // 후면에서 렌즈에 맞는 물리 카메라가 바뀌면(예: 망원이 있는 기기의 85mm) 입력을 바꾼다.
            if self.lensNeedsOtherCamera() {
                do {
                    try self.configure(position: .back)   // 줌·노출도 새 카메라에 다시 적용한다
                } catch {
                    self.emit(.state(.failed(error.localizedDescription)))
                }
                return
            }
            self.applyLensFocalLocked()
        }
    }

    private func applyLensFocalLocked() {
        guard let d = device else { return }
        let plan = LensMapping.plan(lensFocal: lensFocal, baseFocal: capabilities.baseFocalLength,
                                    opticalFactors: capabilities.opticalZoomFactors,
                                    minZoom: Double(d.minAvailableVideoZoomFactor),
                                    maxZoom: Double(d.maxAvailableVideoZoomFactor))
        do {
            try d.lockForConfiguration()
            defer { d.unlockForConfiguration() }
            d.videoZoomFactor = CGFloat(plan.zoomFactor)
        } catch {}
        emit(.zoom(plan))
    }

    // MARK: 촬영

    func capture(_ request: CaptureRequest, completion: @escaping (Result<CapturedPhoto, Error>) -> Void) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            // 방향은 셔터를 누른 지금 정한다. 노출 적용을 기다리는 사이(최대 3초) 기기를 돌려도 바뀌지 않는다.
            let rotation = self.captureRotation(request.orientation)
            // 수동 노출: 다이얼에서 고른 마지막 값이 센서에 적용된 뒤 찍는다.
            if request.customExposure, let id = self.exposureSettle.wait() {
                self.waitingCaptures[id] = { [weak self] ready in
                    guard ready, let self else { completion(.failure(CameraError.notRunning)); return }
                    self.takePhoto(request, rotation: rotation, completion: completion)
                }
                self.sessionQueue.asyncAfter(deadline: .now() + self.exposureWaitLimit) { [weak self] in
                    // 완료 신호가 오지 않아도 셔터가 멈추지 않게 찍는다. 실제 값은 사진 정보에 남는다.
                    guard let self, self.exposureSettle.timeOut(id) else { return }
                    self.waitingCaptures.removeValue(forKey: id)?(true)
                }
                return
            }
            self.takePhoto(request, rotation: rotation, completion: completion)
        }
    }

    /// 결과 사진의 방향. 셔터 순간의 값을 들고 있다가 촬영할 때 연결에 적용한다.
    private enum CaptureRotation {
        case angle(CGFloat)                       // iOS 17 이상
        case video(AVCaptureVideoOrientation)     // iOS 16
    }

    private func captureRotation(_ orientation: PhysicalOrientation) -> CaptureRotation {
        if #available(iOS 17.0, *), let rc = rotationCoordinator as? AVCaptureDevice.RotationCoordinator {
            return .angle(rc.videoRotationAngleForHorizonLevelCapture)
        }
        return .video(AVCaptureVideoOrientation(rawValue: orientation.videoOrientationRawValue) ?? .portrait)
    }

    /// 촬영 데이터 형식. HEIC(HEVC)를 먼저 쓰고, 기기가 지원하지 않으면 JPEG(기본 설정).
    private func makePhotoSettings() -> AVCapturePhotoSettings {
        if photoOutput.availablePhotoCodecTypes.contains(.hevc),
           photoOutput.supportedPhotoCodecTypes(for: .heic).contains(.hevc) {
            return AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])
        }
        return AVCapturePhotoSettings()
    }

    /// 셔터·ISO를 지켜야 하는 상태인지(수동 또는 노출 고정. 고정하려고 측광하는 짧은 동안도 포함)
    private func exposureIsFixed(_ request: CaptureRequest, _ d: AVCaptureDevice) -> Bool {
        request.customExposure || focusLocked || exposureLocked || d.exposureMode == .custom || d.exposureMode == .locked
    }

    /// sessionQueue에서만 호출
    private func takePhoto(_ request: CaptureRequest, rotation: CaptureRotation, completion: @escaping (Result<CapturedPhoto, Error>) -> Void) {
        // 연결이 꺼진 상태에서 capturePhoto를 부르면 예외로 앱이 종료된다.
        guard session.isRunning, let device,
              let connection = photoOutput.connection(with: .video), connection.isActive, connection.isEnabled else {
            completion(.failure(CameraError.notRunning))
            return
        }
        configurePhotoConnection(connection, rotation)

        let settings = makePhotoSettings()
        let maxDims = photoOutput.maxPhotoDimensions
        if maxDims.width > 0, maxDims.height > 0 { settings.maxPhotoDimensions = maxDims }
        let flashMode: AVCaptureDevice.FlashMode
        switch request.flash {
        case .off: flashMode = .off
        case .auto: flashMode = .auto
        case .on: flashMode = .on
        }
        if photoOutput.supportedFlashModes.contains(flashMode) { settings.flashMode = flashMode }
        // 수동·고정 노출은 .speed라야 셔터·ISO가 지켜진다. .balanced는 어두우면 여러 장을 합치느라 값을 바꿀 수 있다
        // (Apple setExposureModeCustom 문서). 자동 노출은 화질을 위해 .balanced.
        let desired: AVCapturePhotoOutput.QualityPrioritization = exposureIsFixed(request, device) ? .speed : .balanced
        let maxAllowed = photoOutput.maxPhotoQualityPrioritization
        settings.photoQualityPrioritization = desired.rawValue <= maxAllowed.rawValue ? desired : maxAllowed

        // 촬영마다 설정과 delegate를 새로 만들고, 최종 완료 콜백이 올 때까지 들고 있는다
        // (Apple "Tracking photo capture progress"의 방식. 콜백은 settings.uniqueID로 짝을 맞춘다).
        let id = settings.uniqueID
        let delegate = PhotoCaptureDelegate { [weak self] result in
            self?.sessionQueue.async { self?.inFlight[id] = nil }
            completion(result)
        }
        inFlight[id] = delegate
        photoOutput.capturePhoto(with: settings, delegate: delegate)
    }

    /// 결과 사진 방향: 사진 출력 연결 한 곳에서만 반영한다(EXIF 방향으로 기록됨).
    private func configurePhotoConnection(_ conn: AVCaptureConnection, _ rotation: CaptureRotation) {
        switch rotation {
        case .angle(let angle):
            if #available(iOS 17.0, *), conn.isVideoRotationAngleSupported(angle) { conn.videoRotationAngle = angle }
        case .video(let orientation):
            if conn.isVideoOrientationSupported { conn.videoOrientation = orientation }
        }
        if conn.isVideoMirroringSupported {
            conn.automaticallyAdjustsVideoMirroring = false
            conn.isVideoMirrored = (position == .front)
        }
    }

    // MARK: 알림

    private func observeSessionNotifications() {
        let nc = NotificationCenter.default
        notificationTokens.append(nc.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: nil) { [weak self] note in
            var message = "카메라가 잠시 중단됐어요."
            if let raw = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int,
               let reason = AVCaptureSession.InterruptionReason(rawValue: raw) {
                switch reason {
                case .videoDeviceNotAvailableInBackground: message = "앱이 백그라운드에 있어 카메라를 멈췄어요."
                case .audioDeviceInUseByAnotherClient, .videoDeviceInUseByAnotherClient: message = "다른 앱이나 통화가 카메라를 사용 중이에요."
                case .videoDeviceNotAvailableWithMultipleForegroundApps: message = "여러 앱을 함께 띄운 상태에서는 카메라를 쓸 수 없어요."
                case .videoDeviceNotAvailableDueToSystemPressure: message = "기기의 열·전력 부담이 너무 커서 카메라를 잠시 멈췄어요."
                default: break  // 새 SDK에서 추가된 이유는 기본 문구로 안내
                }
            }
            self?.emit(.state(.interrupted(message)))
        })
        notificationTokens.append(nc.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: nil) { [weak self] _ in
            guard let self else { return }
            self.sessionQueue.async {
                if !self.session.isRunning { self.session.startRunning() }
                self.emit(.state(self.session.isRunning ? .running : .failed("카메라를 다시 시작하지 못했어요.")))
            }
        })
        notificationTokens.append(nc.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: nil) { [weak self] note in
            guard let self else { return }
            let error = note.userInfo?[AVCaptureSessionErrorKey] as? AVError
            self.sessionQueue.async {
                if error?.code == .mediaServicesWereReset {
                    self.session.startRunning()
                }
                self.emit(.state(self.session.isRunning ? .running : .failed("카메라 오류가 발생했어요. 앱을 다시 열어 주세요.")))
            }
        })
        notificationTokens.append(nc.addObserver(forName: AVCaptureDevice.subjectAreaDidChangeNotification, object: nil, queue: nil) { [weak self] note in
            guard let self else { return }
            self.sessionQueue.async {
                guard let d = self.device, (note.object as? AVCaptureDevice) === d else { return }
                guard !self.focusLocked, !self.manualFocusActive else { return }
                self.resetFocus()
                self.emit(.focus(.released))
            }
        })
    }

    private func emit(_ event: CameraEvent) {
        DispatchQueue.main.async { [weak self] in self?.onEvent?(event) }
    }
}

extension AVCameraService: AVCaptureVideoDataOutputSampleBufferDelegate {
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        onFrame?(CIImage(cvPixelBuffer: buffer))
    }
}

private extension CapturePressure {
    init(_ level: AVCaptureDevice.SystemPressureState.Level) {
        switch level {
        case .nominal: self = .nominal
        case .fair: self = .fair
        case .serious: self = .serious
        case .critical: self = .critical
        case .shutdown: self = .shutdown
        default: self = .nominal   // 나중에 생긴 단계는 뜻을 모르므로 줄이지 않는다
        }
    }
}

/// 사진 한 장의 촬영 콜백을 모은다. 저장해도 되는지는 CaptureOutcome이 최종 완료 콜백에서 정한다.
final class PhotoCaptureDelegate: NSObject, AVCapturePhotoCaptureDelegate {
    private let completion: (Result<CapturedPhoto, Error>) -> Void
    private var outcome = CaptureOutcome<CapturedPhoto>()

    init(completion: @escaping (Result<CapturedPhoto, Error>) -> Void) {
        self.completion = completion
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let error {
            outcome.processed(.failure(error))
            return
        }
        guard let data = photo.fileDataRepresentation() else {
            outcome.processed(.failure(CameraError.noPhotoData))
            return
        }
        let exif = photo.metadata[kCGImagePropertyExifDictionary as String] as? [String: Any]
        let iso = (exif?[kCGImagePropertyExifISOSpeedRatings as String] as? [NSNumber])?.first?.doubleValue
        let duration = (exif?[kCGImagePropertyExifExposureTime as String] as? NSNumber)?.doubleValue
        outcome.processed(.success(CapturedPhoto(data: data, actualISO: iso, actualDuration: duration)))
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
        completion(outcome.finish(error: error, missing: CameraError.noPhotoData))
    }
}
