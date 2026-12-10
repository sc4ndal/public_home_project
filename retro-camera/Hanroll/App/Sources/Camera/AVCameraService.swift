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

    func start(position: CameraPosition) {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            guard self.authorizationStatus() == .authorized else { return }
            do {
                if self.device == nil || self.position != position {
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

    /// sessionQueue에서만 호출
    private func configure(position: CameraPosition) throws {
        guard let newDevice = AVCameraService.findDevice(position, lensFocal: lensFocal) else { throw CameraError.noDevice }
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
            photoOutput.maxPhotoQualityPrioritization = .quality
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
        do {
            try d.lockForConfiguration()
            defer { d.unlockForConfiguration() }
            switch command {
            case .auto(let bias):
                if !exposureLocked, d.isExposureModeSupported(.continuousAutoExposure), d.exposureMode == .custom {
                    d.exposureMode = .continuousAutoExposure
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
                d.setExposureModeCustom(duration: t, iso: i, completionHandler: nil)
            }
        } catch {
            emit(.state(.failed("노출을 바꾸지 못했어요.")))
        }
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
        let k = Double(d.temperatureAndTintValues(for: safe).temperature)
        return k.isFinite && k > 1000 && k < 20000 ? k : nil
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
            if lock, case .auto = self.currentCommand {
                // 노출 측정이 끝날 시간을 준 뒤 고정한다(구현 가정).
                self.sessionQueue.asyncAfter(deadline: .now() + 0.6) { [weak self] in
                    guard let self, self.focusLocked else { return }
                    self.setExposureLock(true)
                }
            }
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
            if self.position == .back, let current = self.device,
               let best = AVCameraService.findDevice(.back, lensFocal: focal35), best.uniqueID != current.uniqueID {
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
            guard self.session.isRunning, self.device != nil else {
                completion(.failure(CameraError.notRunning))
                return
            }
            self.configurePhotoConnection(request.orientation)

            let settings: AVCapturePhotoSettings
            if self.photoOutput.availablePhotoCodecTypes.contains(.hevc) {
                settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])
            } else {
                settings = AVCapturePhotoSettings()
            }
            let maxDims = self.photoOutput.maxPhotoDimensions
            if maxDims.width > 0, maxDims.height > 0 { settings.maxPhotoDimensions = maxDims }
            let flashMode: AVCaptureDevice.FlashMode
            switch request.flash {
            case .off: flashMode = .off
            case .auto: flashMode = .auto
            case .on: flashMode = .on
            }
            if self.photoOutput.supportedFlashModes.contains(flashMode) { settings.flashMode = flashMode }
            // 수동 노출은 요청한 duration·ISO 유지를 위해 .speed, 자동은 .balanced (실기기 확인 항목)
            let desired: AVCapturePhotoOutput.QualityPrioritization = request.customExposure ? .speed : .balanced
            let maxAllowed = self.photoOutput.maxPhotoQualityPrioritization
            settings.photoQualityPrioritization = desired.rawValue <= maxAllowed.rawValue ? desired : maxAllowed

            let id = settings.uniqueID
            let delegate = PhotoCaptureDelegate { [weak self] result in
                self?.sessionQueue.async { self?.inFlight[id] = nil }
                completion(result)
            }
            self.inFlight[id] = delegate
            self.photoOutput.capturePhoto(with: settings, delegate: delegate)
        }
    }

    /// 결과 사진 방향: 사진 출력 연결 한 곳에서만 반영한다(EXIF 방향으로 기록됨).
    private func configurePhotoConnection(_ orientation: PhysicalOrientation) {
        guard let conn = photoOutput.connection(with: .video) else { return }
        if #available(iOS 17.0, *), let rc = rotationCoordinator as? AVCaptureDevice.RotationCoordinator {
            let angle = rc.videoRotationAngleForHorizonLevelCapture
            if conn.isVideoRotationAngleSupported(angle) { conn.videoRotationAngle = angle }
        } else {
            let vo = AVCaptureVideoOrientation(rawValue: orientation.videoOrientationRawValue) ?? .portrait
            if conn.isVideoOrientationSupported { conn.videoOrientation = vo }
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
                case .videoDeviceNotAvailableDueToSystemPressure: message = "기기가 뜨거워 카메라를 잠시 멈췄어요."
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

/// 사진 한 장의 촬영 콜백을 모은다.
final class PhotoCaptureDelegate: NSObject, AVCapturePhotoCaptureDelegate {
    private let completion: (Result<CapturedPhoto, Error>) -> Void
    private var result: Result<CapturedPhoto, Error>?

    init(completion: @escaping (Result<CapturedPhoto, Error>) -> Void) {
        self.completion = completion
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let error {
            result = .failure(error)
            return
        }
        guard let data = photo.fileDataRepresentation() else {
            result = .failure(CameraError.noPhotoData)
            return
        }
        let exif = photo.metadata[kCGImagePropertyExifDictionary as String] as? [String: Any]
        let iso = (exif?[kCGImagePropertyExifISOSpeedRatings as String] as? [NSNumber])?.first?.doubleValue
        let duration = (exif?[kCGImagePropertyExifExposureTime as String] as? NSNumber)?.doubleValue
        result = .success(CapturedPhoto(data: data, actualISO: iso, actualDuration: duration))
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
        if let result {
            completion(result)
        } else {
            completion(.failure(error ?? CameraError.noPhotoData))
        }
    }
}
