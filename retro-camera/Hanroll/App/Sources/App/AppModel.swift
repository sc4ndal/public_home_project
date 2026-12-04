import Combine
import CoreImage
import Foundation
import HanrollCore
import Photos
import UIKit

/// 화면에 보여 줄 짧은 안내
struct Banner: Identifiable, Equatable {
    enum Kind { case info, warning, error }
    let id = UUID()
    var kind: Kind
    var text: String
    var action: BannerAction?
}

enum BannerAction: Equatable {
    case openSettings
    case retryDeniedPhotosSaves
    case openAlbum
}

enum SelectorPanel: Equatable {
    case body, lens, film, exposure
}

/// 앱 상태와 흐름. 모든 프로퍼티 변경은 메인 스레드에서 한다.
final class AppModel: ObservableObject {
    // MARK: 의존성
    let camera: CameraService
    let photos: PhotosSaving
    let store: AlbumStore?
    let catalog: Catalog
    let renderer = PreviewRenderer()
    let motion = MotionOrientationProvider()
    private let defaults: UserDefaults
    private let processingQueue = DispatchQueue(label: "hanroll.processing", qos: .userInitiated)

    // MARK: 카메라 상태
    @Published var cameraAuthorization: CameraAuthorization = .notDetermined
    @Published var sessionState: CameraSessionState = .idle
    @Published var capabilities: DeviceCapabilities = .none
    @Published var position: CameraPosition = .back
    @Published var meter: MeterReading?
    @Published var focusEvent: FocusEvent?
    @Published var focusMarker: CGPoint?
    @Published var focusLocked = false
    @Published var zoomPlan: LensMapping.ZoomPlan?
    @Published var orientation: PhysicalOrientation = .portrait
    @Published var frameSize: CGSize = .zero
    @Published var observedFPS: Double = 0

    // MARK: 사용자 설정
    @Published var bodyID: String { didSet { persistSelection(); refreshPreview() } }
    @Published var lensID: String { didSet { persistSelection(); lensChanged() } }
    @Published var filmID: String { didSet { persistSelection(); refreshPreview() } }
    @Published var aspect: AspectRatio { didSet { defaults.set(aspect.rawValue, forKey: Keys.aspect); refreshPreview() } }
    @Published var flash: FlashSetting = .off
    @Published var exposure = ExposureSettings() { didSet { exposureChanged() } }
    @Published var favorites: Set<String> { didSet { defaults.set(Array(favorites), forKey: Keys.favorites) } }
    @Published var savePhotosEnabled: Bool { didSet { defaults.set(savePhotosEnabled, forKey: Keys.savePhotos) } }
    @Published var manualFocusPosition: Double?
    @Published var openPanel: SelectorPanel?

    // MARK: 결과 상태
    @Published private(set) var plan: ExposurePlan
    @Published private(set) var records: [PhotoRecord] = []
    @Published private(set) var counter = RollCounter()
    @Published private(set) var inFlightCaptures = 0
    @Published var banners: [Banner] = []
    @Published var showAlbum = false
    @Published var showICloudNotice = false

    static let maxInFlightCaptures = 2
    private var lastAppliedCommand: DeviceExposureCommand?
    private var exposureApplyWork: DispatchWorkItem?
    private var lastExposureApply = Date.distantPast
    private var photosProcessing = false
    private var launched = false
    /// 사진 앱 저장 설정을 한 번도 저장한 적 없음(첫 실행). 기본값 켜짐을 안내하는 데 쓴다.
    private let photosChoiceUnset: Bool
    private let previewSeed: UInt64 = 0x5EED

    private enum Keys {
        static let body = "sel.body", lens = "sel.lens", film = "sel.film", aspect = "sel.aspect"
        static let favorites = "favorites", savePhotos = "savePhotos"
    }

    init(camera: CameraService, photos: PhotosSaving, store: AlbumStore?, catalog: Catalog, defaults: UserDefaults = .standard) {
        self.camera = camera
        self.photos = photos
        self.store = store
        self.catalog = catalog
        self.defaults = defaults
        let savedBody = defaults.string(forKey: Keys.body)
        let savedLens = defaults.string(forKey: Keys.lens)
        let savedFilm = defaults.string(forKey: Keys.film)
        bodyID = savedBody.flatMap { catalog.body($0)?.id } ?? catalog.bodies[0].id
        lensID = savedLens.flatMap { catalog.lens($0)?.id } ?? catalog.lenses[0].id
        filmID = savedFilm.flatMap { catalog.film($0)?.id } ?? catalog.films[0].id
        aspect = defaults.string(forKey: Keys.aspect).flatMap(AspectRatio.init(rawValue:)) ?? .threeTwo
        favorites = Set(defaults.stringArray(forKey: Keys.favorites) ?? [])
        // 사진 앱 저장은 기본 켜짐(사용자 결정). 사용자가 끈 적이 있으면 그 값을 따른다.
        photosChoiceUnset = defaults.object(forKey: Keys.savePhotos) == nil
        savePhotosEnabled = (defaults.object(forKey: Keys.savePhotos) as? Bool) ?? true
        plan = ExposureMath.plan(settings: ExposureSettings(), caps: DeviceCapabilities.none.exposure, meter: nil, focalLength35: 28)

        camera.onEvent = { [weak self] event in self?.handle(event) }
        let renderer = self.renderer
        camera.onFrame = { frame in renderer.enqueue(frame) }
        renderer.onFrameSizeChange = { [weak self] size in self?.frameSize = size }
        renderer.onFPS = { [weak self] fps in DispatchQueue.main.async { self?.observedFPS = fps } }
        motion.onChange = { [weak self] o in self?.orientation = o }
        if store == nil {
            post(.error, "앱 앨범 저장소를 열지 못했어요. 촬영한 사진을 저장할 수 없어요.")
        }
    }

    // MARK: 현재 프리셋

    var body: BodyPreset { catalog.body(bodyID) ?? catalog.bodies[0] }
    var lens: LensPreset { catalog.lens(lensID) ?? catalog.lenses[0] }
    var film: FilmPreset { catalog.film(filmID) ?? catalog.films[0] }
    var availableModes: [ExposureMode] { ExposureMath.availableModes(capabilities.exposure) }
    var effectiveFocalLength: Double { zoomPlan?.effectiveFocalLength ?? lens.focalLength }
    var canShoot: Bool {
        cameraAuthorization == .authorized && sessionState == .running && store != nil
            && inFlightCaptures < AppModel.maxInFlightCaptures
    }

    // MARK: 생명주기

    /// 앱 실행 직후 한 번
    func launch() {
        guard !launched else { return }
        launched = true
        if photosChoiceUnset {
            // 첫 실행: 기본값을 기록하고 iCloud 동기화 가능성을 한 번 알린다(권한 창은 첫 저장 때 뜬다).
            defaults.set(savePhotosEnabled, forKey: Keys.savePhotos)
            showICloudNotice = true
        }
        if let store {
            let report = store.loadAndRecover()
            reloadAlbum()
            if report.outcomeUnknown > 0 {
                post(.warning, "사진 앱에 저장됐는지 확인할 수 없는 사진이 \(report.outcomeUnknown)장 있어요. 앨범에서 다시 저장할지 고를 수 있어요.", action: .openAlbum)
            }
            if report.hasIssues {
                var parts: [String] = []
                if report.movedToOrphans > 0 { parts.append("기록 없는 파일 \(report.movedToOrphans)개를 따로 보관") }
                if !report.missingFiles.isEmpty { parts.append("파일이 없는 사진 \(report.missingFiles.count)장") }
                post(.warning, "앨범을 점검했어요: " + parts.joined(separator: ", ") + ".")
            }
            if report.completedCommits > 0 {
                post(.info, "중단됐던 저장 \(report.completedCommits)건을 마저 완료했어요.")
            }
        }
        refreshPreview()
        // 이미 권한이 정해진 경우에만 대기 중인 사진 앱 저장을 이어 한다(앱 시작만으로 권한 창을 띄우지 않음).
        processPendingPhotosSaves(allowPrompt: false)
    }

    /// 카메라 화면이 보일 때·앱이 포그라운드로 돌아올 때
    func activate() {
        cameraAuthorization = camera.authorizationStatus()
        switch cameraAuthorization {
        case .authorized:
            camera.start(position: position)
            motion.start()
        case .notDetermined:
            camera.requestAuthorization { [weak self] granted in
                guard let self else { return }
                self.cameraAuthorization = granted ? .authorized : .denied
                if granted { self.activate() }
            }
        case .denied, .restricted:
            break
        }
        checkDeniedPhotosSavesAfterPermissionChange()
        processPendingPhotosSaves(allowPrompt: false)
    }

    func deactivate() {
        camera.stop()
        motion.stop()
    }

    // MARK: 카메라 이벤트

    private func handle(_ event: CameraEvent) {
        switch event {
        case .state(let s):
            sessionState = s
            if case .interrupted(let message) = s { post(.warning, message) }
            if case .failed(let message) = s { post(.error, message) }
        case .capabilities(let caps):
            let previousMode = exposure.mode
            capabilities = caps
            // 선택 기기가 현재 모드를 지원하지 않을 때만 Auto로 복귀하고 이유를 알린다.
            let resolved = ExposureMath.resolveMode(previousMode, caps: caps.exposure)
            if resolved.mode != previousMode {
                exposure.mode = resolved.mode
                if let reason = resolved.fallbackReason { post(.warning, reason) }
            }
            if !caps.flashModes.contains(flash) { flash = .off }
            camera.setLensFocal(lens.focalLength)
            recomputePlan(forceApply: true)
        case .meter(let reading):
            meter = reading
            recomputePlan(forceApply: false)
        case .focus(let f):
            focusEvent = f
            if case .succeeded = f { SoundEffects.shared.play(.focus) }
        case .zoom(let z):
            zoomPlan = z
            recomputePlan(forceApply: false)
        }
    }

    // MARK: 노출

    private func exposureChanged() {
        recomputePlan(forceApply: true)
    }

    private func recomputePlan(forceApply: Bool) {
        let newPlan = ExposureMath.plan(settings: exposure, caps: capabilities.exposure, meter: meter,
                                        focalLength35: effectiveFocalLength)
        if newPlan != plan { plan = newPlan }
        refreshPreview()
        if forceApply || commandChangedSignificantly(newPlan.device) {
            scheduleExposureApply(newPlan.device)
        }
    }

    /// 측광 변화로 인한 재적용은 1/6 EV 이상 바뀔 때만
    private func commandChangedSignificantly(_ cmd: DeviceExposureCommand) -> Bool {
        guard let last = lastAppliedCommand else { return true }
        switch (last, cmd) {
        case let (.auto(a), .auto(b)): return abs(a - b) > 0.01
        case let (.custom(d1, i1), .custom(d2, i2)):
            guard d1 > 0, i1 > 0, d2 > 0, i2 > 0 else { return true }
            return abs(log2((d2 * i2) / (d1 * i1))) > 1.0 / 6 || abs(log2(d2 / d1)) > 1.0 / 6
        default: return true
        }
    }

    /// 슬라이더 조작 중 초당 여러 번 하드웨어 값을 바꾸지 않도록 최소 0.12초 간격으로 마지막 값만 적용한다.
    private func scheduleExposureApply(_ cmd: DeviceExposureCommand) {
        exposureApplyWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.lastAppliedCommand = cmd
            self.lastExposureApply = Date()
            self.camera.apply(exposure: cmd)
        }
        exposureApplyWork = work
        let wait = max(0, 0.12 - Date().timeIntervalSince(lastExposureApply))
        DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: work)
    }

    // MARK: 프리셋

    private func persistSelection() {
        defaults.set(bodyID, forKey: Keys.body)
        defaults.set(lensID, forKey: Keys.lens)
        defaults.set(filmID, forKey: Keys.film)
    }

    private func lensChanged() {
        if exposure.virtualAperture < lens.maxAperture - 0.05 {
            exposure.virtualAperture = lens.maxAperture
        }
        camera.setLensFocal(lens.focalLength)
        refreshPreview()
    }

    func cycle(_ panel: SelectorPanel, by step: Int) {
        Haptics.tick()
        SoundEffects.shared.play(.dial)
        switch panel {
        case .body: bodyID = rotate(catalog.bodies.map(\.id), current: bodyID, step: step)
        case .lens: lensID = rotate(catalog.lenses.map(\.id), current: lensID, step: step)
        case .film: filmID = rotate(catalog.films.map(\.id), current: filmID, step: step)
        case .exposure: break
        }
    }

    private func rotate(_ ids: [String], current: String, step: Int) -> String {
        guard !ids.isEmpty else { return current }
        let i = ids.firstIndex(of: current) ?? 0
        let n = ids.count
        return ids[((i + step) % n + n) % n]
    }

    func toggleFavorite(_ id: String) {
        if favorites.contains(id) { favorites.remove(id) } else { favorites.insert(id) }
        Haptics.tick()
    }

    func refreshPreview() {
        renderer.update(PreviewState(body: body, lens: lens, film: film, aspect: aspect,
                                     virtualAperture: exposure.virtualAperture,
                                     renderEV: plan.renderEV, previewSeed: previewSeed,
                                     focusPeaking: manualFocusPosition != nil))
    }

    // MARK: 초점

    func viewfinderGeometry(viewSize: CGSize) -> ViewfinderGeometry {
        let buffer = frameSize == .zero ? CGSize(width: 3, height: 4) : frameSize
        let bufferSize = Size2(Double(buffer.width), Double(buffer.height))
        return ViewfinderGeometry(viewSize: Size2(Double(viewSize.width), Double(viewSize.height)),
                                  bufferSize: bufferSize, crop: aspect.normalizedCrop(in: bufferSize),
                                  rotation: CameraConstants.previewRotation, mirrored: position == .front)
    }

    func tapFocus(at point: CGPoint, viewSize: CGSize, lock: Bool) {
        guard sessionState == .running else { return }
        let g = viewfinderGeometry(viewSize: viewSize)
        let device = g.devicePoint(fromView: Point2(Double(point.x), Double(point.y)))
        focusMarker = point
        focusLocked = lock
        manualFocusPosition = nil
        camera.focus(at: device, lock: lock)
        Haptics.tick()
        if !capabilities.focus.focusPointOfInterest, let reason = capabilities.focus.reasonIfFocusUnavailable {
            post(.info, reason)
        }
    }

    func unlockFocus() {
        focusLocked = false
        focusMarker = nil
        camera.resetFocus()
    }

    func setManualFocus(_ value: Double?) {
        manualFocusPosition = value
        if value != nil { focusLocked = false; focusMarker = nil }
        camera.setManualFocus(lensPosition: value)
        refreshPreview()
    }

    // MARK: 카메라 전환·플래시

    func switchCamera() {
        let next = position.toggled
        if next == .front && !capabilities.hasFrontCamera { post(.info, "전면 카메라가 없어요."); return }
        if next == .back && !capabilities.hasBackCamera { post(.info, "후면 카메라가 없어요."); return }
        position = next
        focusMarker = nil
        focusLocked = false
        manualFocusPosition = nil
        camera.start(position: next)
        Haptics.tick()
    }

    func cycleFlash() {
        if let reason = capabilities.flashUnavailableReason {
            post(.info, reason)
            return
        }
        let options = capabilities.flashModes
        guard let i = options.firstIndex(of: flash) else { flash = .off; return }
        flash = options[(i + 1) % options.count]
        Haptics.tick()
    }

    // MARK: 촬영

    func shutter() {
        guard store != nil else { post(.error, "앱 앨범 저장소가 없어 촬영할 수 없어요."); return }
        guard sessionState == .running else { post(.warning, "카메라가 준비되지 않았어요."); return }
        guard inFlightCaptures < AppModel.maxInFlightCaptures else {
            Haptics.warning()
            return
        }
        inFlightCaptures += 1
        Haptics.shutter()

        // 셔터 시점의 설정을 불변 스냅샷으로 고정
        let currentPlan = plan
        var sensorISO = meter?.iso ?? 0
        var shutterSeconds = meter?.duration ?? 0
        if case let .custom(d, i) = currentPlan.device { sensorISO = i; shutterSeconds = d }
        let snapshot = CaptureSnapshot(
            body: body, lens: lens, film: film, aspect: aspect, mode: currentPlan.mode,
            sensorISO: sensorISO, shutter: shutterSeconds,
            bias: currentPlan.biasEnabled ? exposure.bias : 0,
            virtualAperture: exposure.virtualAperture, renderEV: currentPlan.renderEV,
            frontCamera: position == .front,
            grainSeed: UInt64.random(in: 0...(UInt64(1) << 53)),
            approximateBlur: true,
            zoomKind: zoomPlan?.kind == .optical ? "광학" : "디지털 크롭",
            effectiveFocalLength: effectiveFocalLength)
        let wantsPhotos = savePhotosEnabled
        var custom = false
        if case .custom = currentPlan.device { custom = true }
        let request = CaptureRequest(flash: flash, orientation: orientation, customExposure: custom)

        camera.capture(request) { [weak self] result in
            guard let self else { return }
            self.processingQueue.async {
                self.finishCapture(result, snapshot: snapshot, wantsPhotos: wantsPhotos)
            }
        }
    }

    /// processingQueue(직렬)에서 실행: 처리 → 앱 내부 저장. 저장 성공 시에만 컷이 소모된다.
    private func finishCapture(_ result: Result<CapturedPhoto, Error>, snapshot: CaptureSnapshot, wantsPhotos: Bool) {
        guard let store else { return }
        let outcome: Result<PhotoRecord, Error>
        switch result {
        case .failure(let e):
            outcome = .failure(e)
        case .success(let photo):
            var snap = snapshot
            if let iso = photo.actualISO, iso.isFinite, iso > 0 { snap.sensorISO = iso }
            if let d = photo.actualDuration, d.isFinite, d > 0 { snap.shutter = d }
            do {
                let processed = try PhotoProcessor.process(photo, snapshot: snap)
                let record = try store.commit(imageData: processed.data, fileExtension: processed.fileExtension,
                                              createdAt: Date(), pixelWidth: processed.width, pixelHeight: processed.height,
                                              snapshot: snap, requestPhotosSave: wantsPhotos)
                outcome = .success(record)
            } catch {
                outcome = .failure(error)
            }
        }
        DispatchQueue.main.async {
            self.inFlightCaptures -= 1
            switch outcome {
            case .success(let record):
                self.reloadAlbum()
                SoundEffects.shared.play(.wind)
                if record.cut == RollCounter.cutsPerRoll {
                    self.post(.info, "롤 \(record.roll)을 다 찍었어요. 새 롤을 감았어요.")
                }
                if record.photosState == .pending {
                    self.processPendingPhotosSaves(allowPrompt: true)
                }
            case .failure(let error):
                Haptics.error()
                self.post(.error, "사진을 저장하지 못했어요. 컷은 사용되지 않았어요. 다시 찍어 주세요. (\(error.localizedDescription))")
            }
        }
    }

    func reloadAlbum() {
        guard let store else { return }
        records = store.records
        counter = store.counter
    }

    // MARK: 사진 앱 저장

    func setSavePhotos(_ enabled: Bool) {
        if enabled && !savePhotosEnabled { showICloudNotice = true }
        savePhotosEnabled = enabled
    }

    /// pending 항목만 자동 처리한다. allowPrompt가 false면 권한이 아직 정해지지 않은 경우 기다린다.
    func processPendingPhotosSaves(allowPrompt: Bool) {
        guard let store, !photosProcessing else { return }
        let pending = store.pendingPhotosSaves
        guard !pending.isEmpty else { return }
        let status = photos.authorizationStatus()
        switch status {
        case .notDetermined:
            guard allowPrompt else { return }
            photosProcessing = true
            photos.requestAuthorization { [weak self] _ in
                self?.photosProcessing = false
                self?.processPendingPhotosSaves(allowPrompt: false)
            }
        case .authorized, .limited:
            photosProcessing = true
            saveNext(pending[...])
        default:
            for rec in pending { _ = try? store.applyPhotosEvent(.failedPermissionDenied, to: rec.id) }
            reloadAlbum()
            post(.warning, "사진 앱 저장 권한이 없어 앱 안 앨범에만 저장했어요.", action: .openSettings)
        }
    }

    private func saveNext(_ queue: ArraySlice<PhotoRecord>) {
        guard let store, let rec = queue.first else {
            photosProcessing = false
            reloadAlbum()
            return
        }
        let rest = queue.dropFirst()
        do {
            // 요청 직전에 saving을 영속 저장
            try store.applyPhotosEvent(.beginSaving, to: rec.id)
        } catch {
            saveNext(rest)
            return
        }
        photos.save(fileURL: store.fileURL(for: rec)) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let localID):
                _ = try? store.applyPhotosEvent(.succeeded(localIdentifier: localID), to: rec.id)
            case .failure(.permissionDenied):
                _ = try? store.applyPhotosEvent(.failedPermissionDenied, to: rec.id)
                self.post(.warning, "사진 앱 저장 권한이 없어 앱 안 앨범에만 저장했어요.", action: .openSettings)
            case .failure(.retryable(let message)):
                _ = try? store.applyPhotosEvent(.failedRetryable, to: rec.id)
                self.post(.warning, "사진 앱에 저장하지 못했어요(\(message)). 앨범에서 다시 시도할 수 있어요.", action: .openAlbum)
            }
            self.saveNext(rest)
        }
    }

    /// 사용자가 앨범에서 재시도를 고른 경우에만 pending으로 바꾼다.
    func userRetryPhotosSave(_ id: UUID) {
        guard let store else { return }
        let authorized = [.authorized, .limited].contains(photos.authorizationStatus())
        do {
            try store.applyPhotosEvent(.userRetry(permissionNowAuthorized: authorized), to: id)
            reloadAlbum()
            processPendingPhotosSaves(allowPrompt: true)
        } catch {
            post(.warning, "아직 사진 앱 저장 권한이 없어요. 설정 앱에서 '사진 추가'를 허용해 주세요.", action: .openSettings)
        }
    }

    /// 사진 앱에 저장하지 않은 사진을 나중에 사진 앱에 저장하기로 고름
    func requestPhotosSave(_ id: UUID) {
        guard let store else { return }
        do {
            try store.applyPhotosEvent(.userRequestedSave, to: id)
            reloadAlbum()
            processPendingPhotosSaves(allowPrompt: true)
        } catch {}
    }

    private func checkDeniedPhotosSavesAfterPermissionChange() {
        guard let store else { return }
        let denied = store.records.filter { $0.photosState == .permissionDenied }
        guard !denied.isEmpty, [.authorized, .limited].contains(photos.authorizationStatus()) else { return }
        guard !banners.contains(where: { $0.action == .retryDeniedPhotosSaves }) else { return }
        post(.info, "사진 앱 저장 권한이 허용됐어요. 저장하지 못한 \(denied.count)장을 다시 저장할까요?", action: .retryDeniedPhotosSaves)
    }

    func retryAllDenied() {
        guard let store else { return }
        for rec in store.records where rec.photosState == .permissionDenied {
            _ = try? store.applyPhotosEvent(.userRetry(permissionNowAuthorized: true), to: rec.id)
        }
        reloadAlbum()
        processPendingPhotosSaves(allowPrompt: false)
    }

    #if DEBUG
    func debugStartNewRoll() {
        do {
            try store?.startNewRollForDebug()
            reloadAlbum()
        } catch {
            post(.error, "새 롤을 시작하지 못했어요.")
        }
    }
    #endif

    // MARK: 안내

    func post(_ kind: Banner.Kind, _ text: String, action: BannerAction? = nil) {
        let banner = Banner(kind: kind, text: text, action: action)
        banners.append(banner)
        if banners.count > 3 { banners.removeFirst(banners.count - 3) }
        if action == nil {
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
                self?.banners.removeAll { $0.id == banner.id }
            }
        }
    }

    func dismiss(_ banner: Banner) {
        banners.removeAll { $0.id == banner.id }
    }

    func perform(_ action: BannerAction, from banner: Banner) {
        dismiss(banner)
        switch action {
        case .openSettings:
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        case .retryDeniedPhotosSaves:
            retryAllDenied()
        case .openAlbum:
            showAlbum = true
        }
    }

    func thumbnailURL(for record: PhotoRecord) -> URL? { store?.fileURL(for: record) }
    func isFileMissing(_ record: PhotoRecord) -> Bool { store?.isFileMissing(record.id) ?? false }
}
