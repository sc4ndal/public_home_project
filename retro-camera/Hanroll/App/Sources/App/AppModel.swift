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
    /// 새 버전: SideStore 열기(없으면 릴리스 페이지)
    case openUpdate
}

/// 소스 JSON 받기. 실패하면 nil.
typealias UpdateSourceFetcher = (URL, @escaping (Data?) -> Void) -> Void

/// 실제 네트워크로 소스 받기
let liveUpdateSourceFetcher: UpdateSourceFetcher = { url, done in
    // 앱 테스트 중에는 네트워크를 쓰지 않는다
    if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { done(nil); return }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    URLSession.shared.dataTask(with: request) { data, response, _ in
        let ok = (response as? HTTPURLResponse).map { (200..<300).contains($0.statusCode) } ?? false
        DispatchQueue.main.async { done(ok ? data : nil) }
    }.resume()
}

enum SelectorPanel: Equatable {
    case lens, film, exposure
}

/// 노출 패널에서 다이얼로 조절하는 항목
enum ExposureTab: String, CaseIterable, Identifiable {
    case shutter, iso, ev, aperture, focus
    var id: String { rawValue }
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
    /// 카메라에 걸린 열·전력 부담. 미리보기를 줄이는 기준이다(CapturePressurePlan).
    @Published private(set) var pressure: CapturePressure = .nominal

    // MARK: 사용자 설정
    /// 필름 룩(예전의 바디+필름). id는 예전 필름 id와 같다.
    @Published var lookID: String { didSet { persistSelection(); refreshPreview() } }
    /// 카메라별로 마지막에 쓴 렌즈
    @Published var backLensID: String { didSet { persistSelection(); if position == .back { lensChanged() } } }
    @Published var frontLensID: String { didSet { persistSelection(); if position == .front { lensChanged() } } }
    @Published var aspect: AspectRatio { didSet { defaults.set(aspect.rawValue, forKey: Keys.aspect); refreshPreview() } }
    @Published var flash: FlashSetting = .off
    @Published var exposure = ExposureSettings() { didSet { exposureChanged() } }
    @Published var favorites: Set<String> { didSet { defaults.set(Array(favorites), forKey: Keys.favorites) } }
    @Published var savePhotosEnabled: Bool { didSet { defaults.set(savePhotosEnabled, forKey: Keys.savePhotos) } }
    @Published var manualFocusPosition: Double?
    /// 렌즈 앞 필터(스타 4·6·8). 앱을 다시 켜도 유지한다.
    @Published var lensFilter: LensFilter { didSet { defaults.set(lensFilter.rawValue, forKey: Keys.lensFilter); refreshPreview() } }
    /// 뷰파인더 3×3 구도선(사진에는 들어가지 않음)
    @Published var gridEnabled: Bool { didSet { defaults.set(gridEnabled, forKey: Keys.grid) } }
    /// 렌즈 앞 ND 필터. 셔터가 2^스톱배 길어진 것처럼 프레임을 모아 평균한다(장노출).
    @Published var ndFilter: NDFilter { didSet { defaults.set(ndFilter.rawValue, forKey: Keys.ndFilter) } }
    /// 셀프 타이머(2·10초). 앱을 다시 켜도 유지한다.
    @Published var selfTimer: SelfTimer { didSet { defaults.set(selfTimer.rawValue, forKey: Keys.selfTimer) } }
    /// 데이트백처럼 사진 오른쪽 아래에 날짜를 찍는다.
    @Published var dateStampEnabled: Bool { didSet { defaults.set(dateStampEnabled, forKey: Keys.dateStamp) } }
    /// 흑백 색 필터(흑백 필름에서만 적용)
    @Published var bwFilter: BWFilter { didSet { defaults.set(bwFilter.rawValue, forKey: Keys.bwFilter); refreshPreview() } }
    /// 증감 현상(스톱, -1…+2)
    @Published var pushPull: Int { didSet { defaults.set(pushPull, forKey: Keys.pushPull); refreshPreview() } }
    /// 두 번 찍어 한 컷(다중 노출·하프 프레임). 앱을 다시 켜면 꺼진다.
    @Published var compositeMode: FrameComposite? { didSet { compositeModeChanged(from: oldValue) } }
    /// 벌브: 셔터를 누르고 있는 동안 노광. 앱을 다시 켜면 꺼진다.
    @Published var bulbEnabled = false { didSet { if bulbEnabled { selfTimerCountdown = nil; timerToken = nil } } }
    /// 셀프 타이머 남은 초(세는 중일 때)
    @Published private(set) var selfTimerCountdown: Int?
    /// 다중 노출·하프 프레임의 첫 장을 찍어 두었는지
    @Published private(set) var hasHeldFrame = false
    /// 진행 중인 장노출(화면 진행 표시용)
    @Published private(set) var longExposureRun: LongExposureRun?
    /// 프리뷰에서 지금 적용 중인 심도 계획(피사체를 못 찾았거나 흐림이 없으면 nil)
    @Published private(set) var depthPlan: DepthOfField.Plan?
    @Published var openPanel: SelectorPanel?
    @Published var exposureTab: ExposureTab = .shutter

    // MARK: 결과 상태
    @Published private(set) var plan: ExposurePlan
    @Published private(set) var records: [PhotoRecord] = []
    @Published private(set) var counter = RollCounter()
    @Published private(set) var inFlightCaptures = 0
    @Published var banners: [Banner] = []
    @Published var showAlbum = false
    /// 사진 앱에도 저장할지 묻는 창
    @Published var showICloudNotice = false

    static let maxInFlightCaptures = 2
    private var lastAppliedCommand: DeviceExposureCommand?
    private var exposureApplyWork: DispatchWorkItem?
    /// 아직 기기에 보내지 않고 미뤄 둔 노출 값
    private var pendingExposure: DeviceExposureCommand?
    private var lastExposureApply = Date.distantPast
    private var photosProcessing = false
    /// 사진 앱 저장 중에 새로 들어온 사진이 있어 끝나면 한 번 더 처리해야 하는지
    private var photosNeedAnotherPass = false
    private var launched = false
    /// 사진 앱에도 저장할지 사용자가 아직 고른 적 없음(첫 실행)
    private let photosChoiceUnset: Bool
    private let previewSeed: UInt64 = 0x5EED
    /// 카메라 프레임을 장노출 스태커에도 넘긴다.
    private let frameTap = FrameTap()
    private var pendingLongExposure: PendingLongExposure?
    private var timerToken: UUID?
    /// 다중 노출·하프 프레임의 첫 장
    private var heldFrame: PhotoProcessor.HeldFrame? { didSet { hasHeldFrame = heldFrame != nil } }
    /// 두 장짜리 컷의 한 장을 처리 중(다음 셔터를 막는다)
    private var compositeInFlight = false

    private enum Keys {
        static let look = "sel.look", backLens = "sel.lens", frontLens = "sel.lens.front", aspect = "sel.aspect"
        /// 바디와 필름을 따로 고르던 때의 필름 선택(룩 id와 같다)
        static let legacyFilm = "sel.film"
        static let favorites = "favorites", savePhotos = "savePhotos"
        static let lensFilter = "sel.lensFilter", grid = "view.grid", ndFilter = "sel.ndFilter"
        static let selfTimer = "sel.selfTimer", dateStamp = "sel.dateStamp", bwFilter = "sel.bwFilter", pushPull = "sel.pushPull"
        static let updateLastCheck = "update.lastCheck", updateAnnounced = "update.announced"
    }

    /// 앱 안 새 버전 알림용 소스 받기(테스트에서 바꿔 끼움)
    let fetchUpdateSource: UpdateSourceFetcher
    private var updateCheckInFlight = false


    init(camera: CameraService, photos: PhotosSaving, store: AlbumStore?, catalog: Catalog, defaults: UserDefaults = .standard,
         fetchUpdateSource: @escaping UpdateSourceFetcher = liveUpdateSourceFetcher) {
        self.camera = camera
        self.fetchUpdateSource = fetchUpdateSource
        self.photos = photos
        self.store = store
        self.catalog = catalog
        self.defaults = defaults
        // 0.2.x의 렌즈·룩 id는 실제 자료로 바꾼 새 id로 옮긴다.
        let savedLook = defaults.string(forKey: Keys.look) ?? defaults.string(forKey: Keys.legacyFilm)
        lookID = savedLook.flatMap { catalog.resolveLook($0)?.id } ?? catalog.looks[0].id
        func savedLens(_ key: String, front: Bool) -> String {
            if let id = defaults.string(forKey: key), let lens = catalog.resolveLens(id), lens.fits(front: front) { return lens.id }
            return (catalog.defaultLens(front: front) ?? catalog.lenses[0]).id
        }
        backLensID = savedLens(Keys.backLens, front: false)
        frontLensID = savedLens(Keys.frontLens, front: true)
        aspect = defaults.string(forKey: Keys.aspect).flatMap(AspectRatio.init(rawValue:)) ?? .threeTwo
        favorites = Set((defaults.stringArray(forKey: Keys.favorites) ?? []).map { id in
            catalog.resolveLens(id)?.id ?? catalog.resolveLook(id)?.id ?? id
        })
        lensFilter = defaults.string(forKey: Keys.lensFilter).flatMap(LensFilter.init(rawValue:)) ?? .none
        gridEnabled = defaults.bool(forKey: Keys.grid)
        ndFilter = defaults.string(forKey: Keys.ndFilter).flatMap(NDFilter.init(rawValue:)) ?? .none
        selfTimer = SelfTimer(rawValue: defaults.integer(forKey: Keys.selfTimer)) ?? .off
        dateStampEnabled = defaults.bool(forKey: Keys.dateStamp)
        bwFilter = defaults.string(forKey: Keys.bwFilter).flatMap(BWFilter.init(rawValue:)) ?? .none
        pushPull = PushPull.clamped(defaults.integer(forKey: Keys.pushPull))
        // 사진 앱 저장은 기본 켜짐(사용자 결정). 사용자가 끈 적이 있으면 그 값을 따른다.
        photosChoiceUnset = defaults.object(forKey: Keys.savePhotos) == nil
        savePhotosEnabled = (defaults.object(forKey: Keys.savePhotos) as? Bool) ?? true
        plan = ExposureMath.plan(settings: ExposureSettings(), caps: DeviceCapabilities.none.exposure, meter: nil, focalLength35: 28)
        // 가상 조리개는 고른 렌즈의 최대 개방에서 시작
        exposure.virtualAperture = lens.maxAperture

        camera.onEvent = { [weak self] event in self?.handle(event) }
        let renderer = self.renderer
        let tap = frameTap
        camera.onFrame = { frame in
            renderer.enqueue(frame)
            tap.send(frame)
        }
        renderer.onFrameSizeChange = { [weak self] size in self?.frameSize = size }
        renderer.onFPS = { [weak self] fps in DispatchQueue.main.async { self?.observedFPS = fps } }
        renderer.onDepthPlan = { [weak self] plan in
            guard let self, self.depthPlan != plan else { return }
            self.depthPlan = plan
        }
        motion.onChange = { [weak self] o in self?.orientation = o }
        if store == nil {
            post(.error, "앱 앨범 저장소를 열지 못했어요. 촬영한 사진을 저장할 수 없어요.")
        }
    }

    // MARK: 현재 프리셋

    var look: LookPreset { catalog.look(lookID) ?? catalog.looks[0] }
    /// 필터 파이프라인의 바디 단계 값(필름 룩의 톤)
    var body: BodyPreset { look.body }
    var film: FilmPreset { look.film }
    var lensID: String { position == .front ? frontLensID : backLensID }
    var lens: LensPreset {
        if let l = catalog.lens(lensID), l.fits(front: position == .front) { return l }
        return catalog.defaultLens(front: position == .front) ?? catalog.lenses[0]
    }
    /// 지금 카메라에서 고를 수 있는 렌즈
    var availableLenses: [LensPreset] { catalog.lenses(front: position == .front) }
    var availableModes: [ExposureMode] { ExposureMath.availableModes(capabilities.exposure) }
    var effectiveFocalLength: Double { zoomPlan?.effectiveFocalLength ?? lens.focalLength }
    var canShoot: Bool {
        cameraAuthorization == .authorized && sessionState == .running && store != nil
            && (inFlightCaptures < AppModel.maxInFlightCaptures || longExposureRun != nil)
    }

    /// 뷰파인더·크롭 비율. 하프 프레임은 반쪽(4:3)을 보여 준다.
    var captureAspect: AspectRatio { compositeMode == .halfFrame ? FrameComposite.halfAspect : aspect }

    /// 흑백 색 필터가 지금 필름에 적용되는지
    var bwFilterActive: Bool { bwFilter != .none && film.isMonochrome }

    /// 증감 현상을 반영한 사용 감도(EI)
    var exposureIndex: Double { PushPull.exposureIndex(filmISO: film.iso, stops: pushPull) }

    // MARK: 생명주기

    /// 앱 실행 직후 한 번
    func launch() {
        guard !launched else { return }
        launched = true
        // 사진 앱 저장만 기기 밖(iCloud 사진)으로 나갈 수 있다. 첫 실행 때 사용자가 고르게 하고,
        // 고르기 전에 앱이 꺼지면 다음에 다시 묻는다(권한 창은 첫 저장 때 뜬다).
        if photosChoiceUnset { showICloudNotice = true }
        if let store {
            do {
                try BackupExclusion.apply(to: store.root)
            } catch {
                post(.warning, "앱 안 앨범을 백업에서 빼지 못했어요. 기기 백업에 사진이 들어갈 수 있어요.")
            }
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
        checkForUpdate()
        cameraAuthorization = camera.authorizationStatus()
        switch cameraAuthorization {
        case .authorized:
            camera.start(position: position, lensFocal: lens.focalLength)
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
        if selfTimerCountdown != nil { timerToken = nil; selfTimerCountdown = nil }
        camera.stop()
        motion.stop()
    }

    // MARK: 카메라 이벤트

    private func handle(_ event: CameraEvent) {
        switch event {
        case .state(let s):
            sessionState = s
            if s != .running { cancelLongExposure("카메라가 멈춰 장노출을 취소했어요. 컷은 사용되지 않았어요.") }
            if case .interrupted(let message) = s { post(.warning, message) }
            if case .failed(let message) = s { post(.error, message) }
        case .capabilities(let caps):
            let previousMode = exposure.mode
            let previousMinimumFocus = capabilities.focus.minimumFocusDistanceMM.map(Double.init)
            capabilities = caps
            restoreFocusAfterCameraChange(previousMinimumFocusMM: previousMinimumFocus)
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
            if case .released = f {
                // 장면이 바뀌어 가운데 자동 초점으로 돌아갔다. 옛 위치 표시를 지운다.
                if focusMarker != nil { focusMarker = nil }
                if focusEvent != nil { focusEvent = nil }
                return
            }
            focusEvent = f
            if case .succeeded = f { SoundEffects.shared.play(.focus) }
        case .zoom(let z):
            zoomPlan = z
            recomputePlan(forceApply: false)
        case .pressure(let level):
            pressureChanged(to: level)
        }
    }

    /// 열·전력 부담에 맞춰 미리보기만 가볍게 한다. 찍는 사진의 필터·심도·크기는 그대로다.
    private func pressureChanged(to level: CapturePressure) {
        let old = CapturePressurePlan(pressure), new = CapturePressurePlan(level)
        let worse = level > pressure && new != old
        pressure = level
        renderer.setPressure(new)
        guard worse else { return }
        if level >= .critical {
            post(.warning, "기기의 열·전력 부담이 아주 커요. 더 커지면 카메라가 멈추니 잠시 쉬게 해 주세요.")
        } else {
            post(.info, "기기의 열·전력 부담이 커져 미리보기를 가볍게 했어요. 찍는 사진에는 효과가 모두 들어가요.")
        }
    }

    /// 물리 카메라가 바뀌면(예: 28mm → 85mm) 초점 고정은 풀리고 수동 초점도 자동으로 돌아간다.
    /// 화면 표시를 맞추고, 수동 초점은 같은 거리로 새 카메라에 다시 건다.
    private func restoreFocusAfterCameraChange(previousMinimumFocusMM: Double?) {
        focusLocked = false
        focusMarker = nil
        focusEvent = nil
        guard let old = manualFocusPosition else { return }
        guard capabilities.focus.manualLensPosition else {
            manualFocusPosition = nil
            post(.info, "이 렌즈의 카메라는 수동 초점을 지원하지 않아 자동 초점으로 바꿨어요.")
            return
        }
        let position = DepthOfField.convertLensPosition(
            old, fromMinimumFocusMM: previousMinimumFocusMM,
            toMinimumFocusMM: capabilities.focus.minimumFocusDistanceMM.map(Double.init))
        manualFocusPosition = position
        camera.setManualFocus(lensPosition: position)
    }

    // MARK: 노출

    private func exposureChanged() {
        recomputePlan(forceApply: true)
    }

    private func recomputePlan(forceApply: Bool) {
        // 다이얼 값은 관례 숫자(ISO 3200, 1/30초)이므로 기기 범위와의 작은 차이는 여기서 흡수한다(한계 경고를 띄우지 않음).
        var settings = exposure
        settings.shutter = ExposureDial.deviceShutter(settings.shutter, caps: capabilities.exposure)
        settings.iso = ExposureDial.deviceISO(settings.iso, caps: capabilities.exposure)
        let newPlan = ExposureMath.plan(settings: settings, caps: capabilities.exposure, meter: meter,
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
        pendingExposure = cmd
        let work = DispatchWorkItem { [weak self] in self?.applyPendingExposure() }
        exposureApplyWork = work
        let wait = max(0, 0.12 - Date().timeIntervalSince(lastExposureApply))
        DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: work)
    }

    /// 미뤄 둔 노출 값을 지금 보낸다. 셔터를 누를 때도 불러, 방금 고른 값이 촬영보다 먼저 기기에 가게 한다.
    private func applyPendingExposure() {
        guard let cmd = pendingExposure else { return }
        exposureApplyWork?.cancel()
        pendingExposure = nil
        lastAppliedCommand = cmd
        lastExposureApply = Date()
        camera.apply(exposure: cmd)
    }

    // MARK: 수동 노출(다이얼)

    /// 기기가 센서 ISO·셔터 직접 조절(custom)을 지원하는지
    var manualExposureSupported: Bool { capabilities.exposure.customUsable }

    /// 지금 셔터. 고정이면 다이얼에서 고른 표준값(1/30 등), 자동이면 카메라가 고른 값.
    var currentShutter: Double? {
        if !plan.mode.shutterIsAuto { return exposure.shutter }
        if case .custom(let d, _) = plan.device { return d }
        return meter?.duration
    }

    /// 지금 센서 ISO. 고정이면 다이얼에서 고른 표준값, 자동이면 카메라가 고른 값.
    var currentISO: Double? {
        if !plan.mode.isoIsAuto { return exposure.iso }
        if case .custom(_, let i) = plan.device { return i }
        return meter?.iso
    }

    var shutterIsAuto: Bool { plan.mode.shutterIsAuto }
    var isoIsAuto: Bool { plan.mode.isoIsAuto }

    /// 셔터를 자동으로 되돌리거나 지금 값으로 고정한다.
    func setShutterAuto(_ auto: Bool) {
        guard auto || ensureManualSupported() else { return }
        var e = exposure
        if !auto, let t = currentShutter, t.isFinite, t > 0 { e.shutter = ExposureDial.nearestShutter(t, caps: capabilities.exposure) }
        keepISOIfFixed(&e)
        e.mode = ExposureMode.from(shutterAuto: auto, isoAuto: plan.mode.isoIsAuto)
        exposure = e
        Haptics.tick()
    }

    /// ISO를 자동으로 되돌리거나 지금 값으로 고정한다.
    func setISOAuto(_ auto: Bool) {
        guard auto || ensureManualSupported() else { return }
        var e = exposure
        if !auto, let i = currentISO, i.isFinite, i > 0 { e.iso = ExposureDial.nearestISO(i, caps: capabilities.exposure) }
        keepShutterIfFixed(&e)
        e.mode = ExposureMode.from(shutterAuto: plan.mode.shutterIsAuto, isoAuto: auto)
        exposure = e
        Haptics.tick()
    }

    /// 다이얼로 고른 셔터. 자동이었다면 셔터만 수동으로 바뀐다(ISO는 그대로).
    func setShutter(_ t: Double) {
        guard t.isFinite, t > 0, ensureManualSupported() else { return }
        var e = exposure
        e.shutter = t
        keepISOIfFixed(&e)
        e.mode = ExposureMode.from(shutterAuto: false, isoAuto: plan.mode.isoIsAuto)
        if e != exposure { exposure = e }
    }

    /// 다이얼로 고른 센서 ISO. 자동이었다면 ISO만 수동으로 바뀐다(셔터는 그대로).
    func setISO(_ iso: Double) {
        guard iso.isFinite, iso > 0, ensureManualSupported() else { return }
        var e = exposure
        e.iso = iso
        keepShutterIfFixed(&e)
        e.mode = ExposureMode.from(shutterAuto: plan.mode.shutterIsAuto, isoAuto: false)
        if e != exposure { exposure = e }
    }

    func setBias(_ b: Double) {
        guard b.isFinite, plan.biasEnabled else { return }
        if abs(b - exposure.bias) > 1e-9 { exposure.bias = b }
    }

    func setVirtualAperture(_ f: Double) {
        guard f.isFinite, f > 0 else { return }
        if abs(f - exposure.virtualAperture) > 1e-9 { exposure.virtualAperture = f }
    }

    /// 다른 쪽 값이 이미 고정돼 있으면 그 값을 그대로 둔다(예전 모드에서 남은 값이 섞이지 않게).
    private func keepISOIfFixed(_ e: inout ExposureSettings) {
        if !plan.mode.isoIsAuto { e.iso = exposure.iso }
    }

    private func keepShutterIfFixed(_ e: inout ExposureSettings) {
        if !plan.mode.shutterIsAuto { e.shutter = exposure.shutter }
    }

    private func ensureManualSupported() -> Bool {
        if manualExposureSupported { return true }
        if !banners.contains(where: { $0.text.hasPrefix("이 카메라는 셔터·ISO") }) {
            post(.info, "이 카메라는 셔터·ISO 직접 조절을 지원하지 않아 자동 노출만 쓸 수 있어요.")
        }
        return false
    }

    /// 노출 패널을 특정 항목으로 연다. 이미 그 항목이 열려 있으면 닫는다.
    func toggleExposurePanel(_ tab: ExposureTab) {
        if openPanel == .exposure && exposureTab == tab {
            openPanel = nil
        } else {
            exposureTab = tab
            openPanel = .exposure
        }
        Haptics.tick()
    }

    // MARK: 프리셋

    private func persistSelection() {
        defaults.set(lookID, forKey: Keys.look)
        defaults.set(backLensID, forKey: Keys.backLens)
        defaults.set(frontLensID, forKey: Keys.frontLens)
    }

    /// startingCamera: 이어서 camera.start가 같은 렌즈로 카메라를 연다(두 번 구성하지 않게 렌즈를 따로 보내지 않음).
    private func lensChanged(startingCamera: Bool = false) {
        // 렌즈를 바꾸면 가상 조리개는 그 렌즈의 최대 개방에서 시작한다(인물 렌즈의 흐림이 바로 보이게).
        if abs(exposure.virtualAperture - lens.maxAperture) > 0.01 {
            exposure.virtualAperture = lens.maxAperture
        }
        if !startingCamera { camera.setLensFocal(lens.focalLength) }
        refreshPreview()
    }

    func cycle(_ panel: SelectorPanel, by step: Int) {
        Haptics.tick()
        SoundEffects.shared.play(.dial)
        switch panel {
        case .lens:
            let next = rotate(availableLenses.map(\.id), current: lens.id, step: step)
            if position == .front { frontLensID = next } else { backLensID = next }
        case .film: lookID = rotate(catalog.looks.map(\.id), current: lookID, step: step)
        case .exposure: break
        }
    }

    /// 하단 칩에서 렌즈를 바로 고른다(지금 카메라에 맞는 렌즈만).
    func selectLens(_ id: String) {
        guard id != lens.id, let l = catalog.lens(id), l.fits(front: position == .front) else { return }
        Haptics.tick()
        SoundEffects.shared.play(.dial)
        if position == .front { frontLensID = id } else { backLensID = id }
    }

    /// 하단 칩에서 필름 룩을 바로 고른다.
    func selectLook(_ id: String) {
        guard id != lookID, catalog.look(id) != nil else { return }
        Haptics.tick()
        SoundEffects.shared.play(.dial)
        lookID = id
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
        renderer.update(PreviewState(body: body, lens: lens, film: film, aspect: captureAspect,
                                     virtualAperture: exposure.virtualAperture,
                                     renderEV: plan.renderEV, previewSeed: previewSeed,
                                     focusPeaking: manualFocusPosition != nil,
                                     lensFilter: lensFilter, sceneKelvin: meter?.whiteBalanceKelvin,
                                     depth: depthInputs, bwFilter: bwFilter,
                                     filterCompensated: plan.mode != .manual, pushPull: pushPull))
    }

    /// 가상 조리개 흐림이 보일 만한지(가까운 인물 0.5m 기준 배경 흐림이 대각선의 0.2% 이상). 아니면 피사체 분리를 하지 않는다.
    var depthEffectPossible: Bool {
        DepthOfField.plan(focal35: effectiveFocalLength, fNumber: exposure.virtualAperture, subjectDistance: 0.5,
                          focusDistance: nil, subjectFromFace: true).backgroundBlur >= 0.002
    }

    private var depthInputs: PreviewDepthInputs? {
        guard depthEffectPossible else { return nil }
        return PreviewDepthInputs(focal35: effectiveFocalLength, fNumber: exposure.virtualAperture,
                                  lensPosition: manualFocusPosition ?? meter?.lensPosition,
                                  manualFocus: manualFocusPosition != nil,
                                  minimumFocusMM: capabilities.focus.minimumFocusDistanceMM.map(Double.init))
    }

    /// 셔터 줄 버튼: 필터 없음 → 스타 4 → 6 → 8 → 없음
    func cycleLensFilter() {
        lensFilter = lensFilter.next
        Haptics.tick()
        SoundEffects.shared.play(.dial)
    }

    func toggleGrid() {
        gridEnabled.toggle()
        Haptics.tick()
    }

    // MARK: 초점

    func viewfinderGeometry(viewSize: CGSize) -> ViewfinderGeometry {
        let buffer = frameSize == .zero ? CGSize(width: 3, height: 4) : frameSize
        let bufferSize = Size2(Double(buffer.width), Double(buffer.height))
        return ViewfinderGeometry(viewSize: Size2(Double(viewSize.width), Double(viewSize.height)),
                                  bufferSize: bufferSize, crop: captureAspect.normalizedCrop(in: bufferSize),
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
        cancelLongExposure()
        position = next
        focusMarker = nil
        focusLocked = false
        manualFocusPosition = nil
        lensChanged(startingCamera: true)   // 카메라마다 따로 기억한 렌즈로 바뀐다
        camera.start(position: next, lensFocal: lens.focalLength)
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
        // 장노출 중에 다시 누르면 거기서 끝내고 저장한다(벌브처럼).
        if longExposureRun != nil {
            finishLongExposure(early: true)
            return
        }
        // 셀프 타이머를 세는 중에 다시 누르면 취소
        if selfTimerCountdown != nil {
            cancelSelfTimer()
            return
        }
        // 벌브는 누르고 있는 동안만 노광한다(bulbPress·bulbRelease).
        guard !bulbEnabled, readyToShoot() else { return }
        if selfTimer != .off {
            startSelfTimer()
            return
        }
        fire()
    }

    /// 지금 찍을 수 있는지 확인하고, 아니면 이유를 알린다.
    private func readyToShoot() -> Bool {
        guard store != nil else { post(.error, "앱 앨범 저장소가 없어 촬영할 수 없어요."); return false }
        guard sessionState == .running else { post(.warning, "카메라가 준비되지 않았어요."); return false }
        guard inFlightCaptures < AppModel.maxInFlightCaptures else {
            Haptics.warning()
            return false
        }
        if compositeInFlight {
            Haptics.warning()
            post(.info, "앞 장을 처리하고 있어요. 잠시 후 다시 눌러 주세요.")
            return false
        }
        return true
    }

    /// 셔터 시점의 설정을 불변 스냅샷으로 고정
    private func makeSnapshot() -> CaptureSnapshot {
        let currentPlan = plan
        var sensorISO = meter?.iso ?? 0
        var shutterSeconds = meter?.duration ?? 0
        if case let .custom(d, i) = currentPlan.device { sensorISO = i; shutterSeconds = d }
        // 셔터·ISO를 모두 고정했을 때만 기록된 값과 비교한다(하나라도 자동이면 측광을 따라 바뀌는 게 정상).
        var requested: (shutter: Double, iso: Double)?
        if currentPlan.mode == .manual, case let .custom(d, i) = currentPlan.device { requested = (d, i) }
        return CaptureSnapshot(
            body: body, lens: lens, film: film,
            aspect: compositeMode == .halfFrame ? .threeTwo : aspect, mode: currentPlan.mode,
            sensorISO: sensorISO, shutter: shutterSeconds,
            bias: currentPlan.biasEnabled ? exposure.bias : 0,
            virtualAperture: exposure.virtualAperture, renderEV: currentPlan.renderEV,
            frontCamera: position == .front,
            grainSeed: UInt64.random(in: 0...(UInt64(1) << 53)),
            approximateBlur: true,
            zoomKind: zoomPlan?.kind == .optical ? "광학" : "디지털 크롭",
            effectiveFocalLength: effectiveFocalLength,
            lensFilter: lensFilter,
            sceneKelvin: meter?.whiteBalanceKelvin,
            lensPosition: manualFocusPosition ?? meter?.lensPosition,
            manualFocus: manualFocusPosition != nil,
            minimumFocusMM: capabilities.focus.minimumFocusDistanceMM.map(Double.init),
            ndFilter: ndFilter == .none ? nil : ndFilter,
            dateStamp: dateStampEnabled ? DateStamp.text(for: Date()) : nil,
            bwFilter: bwFilterActive ? bwFilter : nil,
            pushPull: pushPull == 0 ? nil : pushPull,
            composite: compositeMode,
            selfTimer: selfTimer == .off || bulbEnabled ? nil : selfTimer.seconds,
            requestedShutter: requested?.shutter, requestedISO: requested?.iso)
    }

    /// 이번 셔터가 다중 노출·하프 프레임의 몇 번째 장인지 정한다.
    private func nextRole() -> CaptureRole {
        guard compositeMode != nil else { return .single }
        compositeInFlight = true
        if let held = heldFrame { return .second(held) }
        return .first
    }

    /// 실제로 찍는다(타이머가 끝났거나 바로 찍을 때).
    private func fire() {
        inFlightCaptures += 1
        Haptics.shutter()
        applyPendingExposure()
        let snapshot = makeSnapshot()
        let wantsPhotos = savePhotosEnabled
        let role = nextRole()
        if let longPlan = longExposurePlan, longPlan.isStacked {
            startLongExposure(longPlan, snapshot: snapshot, wantsPhotos: wantsPhotos, role: role, bulb: false)
            return
        }
        var custom = false
        if case .custom = plan.device { custom = true }
        let request = CaptureRequest(flash: flash, orientation: orientation, customExposure: custom)

        camera.capture(request) { [weak self] result in
            guard let self else { return }
            self.processingQueue.async {
                self.finishCapture(result, snapshot: snapshot, wantsPhotos: wantsPhotos, role: role)
            }
        }
    }

    // MARK: 셀프 타이머

    private func startSelfTimer() {
        let token = UUID()
        timerToken = token
        selfTimerCountdown = selfTimer.seconds
        Haptics.tick()
        SoundEffects.shared.play(.dial)
        scheduleTimerTick(token)
    }

    private func scheduleTimerTick(_ token: UUID) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self, self.timerToken == token, let left = self.selfTimerCountdown else { return }
            if left <= 1 {
                self.timerToken = nil
                self.selfTimerCountdown = nil
                if self.readyToShoot() { self.fire() }
                return
            }
            self.selfTimerCountdown = left - 1
            Haptics.tick()
            SoundEffects.shared.play(.dial)
            self.scheduleTimerTick(token)
        }
    }

    func cancelSelfTimer() {
        guard selfTimerCountdown != nil else { return }
        timerToken = nil
        selfTimerCountdown = nil
        Haptics.warning()
        post(.info, "셀프 타이머를 취소했어요.")
    }

    // MARK: 다중 노출·하프 프레임

    private func compositeModeChanged(from old: FrameComposite?) {
        guard old != compositeMode else { return }
        if heldFrame != nil {
            heldFrame = nil
            // 두 번째 장을 처리 중이면 그 컷은 그대로 저장된다.
            if !compositeInFlight { post(.info, "찍어 둔 첫 장을 버렸어요. 컷은 사용되지 않았어요.") }
        }
        refreshPreview()
    }

    /// 찍어 둔 첫 장을 버린다(컷은 쓰지 않는다).
    func discardHeldFrame() {
        guard heldFrame != nil, !compositeInFlight else { return }
        heldFrame = nil
        Haptics.warning()
        post(.info, "첫 장을 버렸어요. 컷은 사용되지 않았어요.")
    }

    // MARK: 벌브

    /// 셔터를 누르는 순간: 프레임을 모으기 시작한다.
    func bulbPress() {
        guard bulbEnabled, longExposureRun == nil, readyToShoot() else { return }
        inFlightCaptures += 1
        Haptics.shutter()
        applyPendingExposure()
        let snapshot = makeSnapshot()
        let frame = currentShutter ?? meter?.duration ?? 1.0 / 60
        startLongExposure(Bulb.plan(frameShutter: frame), snapshot: snapshot, wantsPhotos: savePhotosEnabled,
                          role: nextRole(), bulb: true)
    }

    /// 셔터를 떼는 순간: 거기까지 모은 빛으로 사진을 만든다.
    func bulbRelease() {
        guard pendingLongExposure?.bulb == true else { return }
        finishLongExposure(early: true)
    }

    /// 벌브로 이 시간이면 프리뷰와 같은 밝기(초)
    var bulbCorrectSeconds: Double {
        Bulb.correctSeconds(frameShutter: currentShutter ?? meter?.duration ?? 1.0 / 60, ndStops: ndFilter.stops)
    }

    // MARK: 존 포커스

    func setZoneFocus(_ zone: ZoneFocus) {
        guard capabilities.focus.manualLensPosition else {
            post(.info, "이 카메라는 수동 초점을 지원하지 않아요.")
            return
        }
        Haptics.tick()
        setManualFocus(zone.lensPosition(minimumFocusMM: capabilities.focus.minimumFocusDistanceMM.map(Double.init)))
    }

    /// processingQueue(직렬)에서 실행: 처리 → 앱 내부 저장. 저장 성공 시에만 컷이 소모된다.
    private func finishCapture(_ result: Result<CapturedPhoto, Error>, snapshot: CaptureSnapshot, wantsPhotos: Bool,
                               role: CaptureRole = .single) {
        guard let store else { return }
        if case .first = role {
            // 첫 장은 처리하지 않고 들고 있다가 두 번째와 합친다.
            DispatchQueue.main.async {
                self.inFlightCaptures -= 1
                self.compositeInFlight = false
                switch result {
                case .success(let photo):
                    // 그사이 모드를 바꿨으면 버린다.
                    guard self.compositeMode == snapshot.composite, self.compositeMode != nil else { return }
                    var snap = snapshot
                    if let iso = photo.actualISO, iso.isFinite, iso > 0 { snap.sensorISO = iso }
                    if let d = photo.actualDuration, d.isFinite, d > 0 { snap.shutter = d }
                    self.heldFrame = PhotoProcessor.HeldFrame(photo: photo, snapshot: snap)
                    SoundEffects.shared.play(.focus)
                    let next = snapshot.composite == .halfFrame ? "오른쪽(또는 아래) 반쪽" : "겹칠 장면"
                    self.post(.info, "첫 장을 찍었어요. \(next)을 찍으면 한 컷이 돼요.")
                case .failure(let error):
                    Haptics.error()
                    self.post(.error, "첫 장을 찍지 못했어요. 다시 찍어 주세요. (\(error.localizedDescription))")
                }
            }
            return
        }
        var held: PhotoProcessor.HeldFrame?
        if case .second(let h) = role { held = h }
        let outcome: Result<PhotoRecord, Error>
        switch result {
        case .failure(let e):
            outcome = .failure(e)
        case .success(let photo):
            var snap = snapshot
            if let iso = photo.actualISO, iso.isFinite, iso > 0 { snap.sensorISO = iso }
            if let d = photo.actualDuration, d.isFinite, d > 0 { snap.shutter = d }
            if held == nil { snap.composite = nil }
            do {
                let processed = try PhotoProcessor.process(photo, snapshot: snap, held: held)
                // 피사체를 분리해 실제로 흐렸으면 그 계획을 사진 정보에 남긴다(깊이 센서 없이 추정한 거리).
                snap.depthOfField = processed.depthOfField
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
            if held != nil { self.compositeInFlight = false }
            switch outcome {
            case .success(let record):
                if held != nil { self.heldFrame = nil }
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
                let keep = held != nil ? " 첫 장은 그대로 있어요." : ""
                self.post(.error, "사진을 저장하지 못했어요. 컷은 사용되지 않았어요. 다시 찍어 주세요.\(keep) (\(error.localizedDescription))")
            }
        }
    }

    // MARK: 장노출(ND 필터)

    /// ND 필터를 끼웠을 때의 장노출 계획(지금 셔터 × 2^스톱). ND가 없으면 nil.
    var longExposurePlan: LongExposure.Plan? {
        guard ndFilter != .none else { return nil }
        // 부담 때문에 카메라 프레임을 줄였으면 모을 수 있는 장수도 그만큼 준다.
        return LongExposure.plan(sensorShutter: currentShutter ?? meter?.duration ?? 1.0 / 60, filter: ndFilter,
                                 frameRate: CapturePressurePlan(pressure).maxFrameRate ?? LongExposure.defaultFrameRate)
    }

    private func startLongExposure(_ p: LongExposure.Plan, snapshot: CaptureSnapshot, wantsPhotos: Bool,
                                   role: CaptureRole, bulb: Bool) {
        let stacker = LongExposureStacker()
        let start = Date()
        let job = PendingLongExposure(token: UUID(), stacker: stacker, snapshot: snapshot, wantsPhotos: wantsPhotos,
                                      orientation: orientation, plan: p, startedAt: start, role: role, bulb: bulb)
        pendingLongExposure = job
        longExposureRun = LongExposureRun(filter: ndFilter, seconds: p.seconds, startedAt: start,
                                          bulbCorrectSeconds: bulb ? bulbCorrectSeconds : nil)
        frameTap.set { frame in stacker.add(frame) }
        DispatchQueue.main.asyncAfter(deadline: .now() + p.seconds) { [weak self] in
            guard let self, self.pendingLongExposure?.token == job.token else { return }
            self.finishLongExposure(early: false)
        }
    }

    /// 프레임 모으기를 끝내고 평균 이미지로 사진을 만든다. early: 셔터를 다시 눌러 일찍 끝냄.
    private func finishLongExposure(early: Bool) {
        guard let job = pendingLongExposure else { return }
        pendingLongExposure = nil
        longExposureRun = nil
        frameTap.set(nil)
        Haptics.shutter()
        let seconds = early ? min(max(Date().timeIntervalSince(job.startedAt), 1.0 / 30), job.plan.seconds) : job.plan.seconds
        let iso = job.snapshot.sensorISO
        job.stacker.finish { [weak self] image, frames, _ in
            guard let self else { return }
            var snap = job.snapshot
            snap.stackedFrames = frames
            snap.frameShutter = job.plan.frameShutter
            if job.bulb { snap.bulbSeconds = seconds }
            let result: Result<CapturedPhoto, Error>
            if var image, frames >= 2 {
                if job.bulb {
                    // 벌브: 평균은 한 프레임 노출이므로, 누른 시간만큼 쌓인 빛으로 밝기를 올린다(ND는 그만큼 뺀다).
                    let ev = Bulb.gainEV(heldSeconds: seconds, frameShutter: job.plan.frameShutter,
                                         ndStops: job.snapshot.ndFilter?.stops ?? 0)
                    image = image.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: ev])
                }
                if let data = LongExposureStacker.encode(LongExposureStacker.upright(image, orientation: job.orientation),
                                                         iso: iso, seconds: seconds) {
                    result = .success(CapturedPhoto(data: data, actualISO: iso > 0 ? iso : nil, actualDuration: seconds))
                } else {
                    result = .failure(LongExposureError.notEnoughFrames)
                }
            } else {
                result = .failure(job.bulb ? LongExposureError.bulbTooShort : LongExposureError.notEnoughFrames)
            }
            self.processingQueue.async {
                self.finishCapture(result, snapshot: snap, wantsPhotos: job.wantsPhotos, role: job.role)
            }
        }
    }

    /// 장노출을 버린다(컷은 쓰지 않는다).
    func cancelLongExposure(_ message: String = "장노출을 취소했어요. 컷은 사용되지 않았어요.") {
        guard let job = pendingLongExposure else { return }
        pendingLongExposure = nil
        longExposureRun = nil
        frameTap.set(nil)
        job.stacker.finish { _, _, _ in }
        inFlightCaptures -= 1
        if case .single = job.role {} else { compositeInFlight = false }
        Haptics.warning()
        post(.info, message)
    }

    func reloadAlbum() {
        guard let store else { return }
        records = store.records
        counter = store.counter
    }

    // MARK: 사진 앱 저장

    /// 사진 앱에도 저장할지 사용자가 고름(첫 실행 창, 앨범 화면 토글). 고른 값을 기억한다.
    func setSavePhotos(_ enabled: Bool) {
        savePhotosEnabled = enabled
    }

    /// pending 항목만 자동 처리한다. allowPrompt가 false면 권한이 아직 정해지지 않은 경우 기다린다.
    func processPendingPhotosSaves(allowPrompt: Bool) {
        guard let store else { return }
        guard !photosProcessing else {
            // 저장하는 사이 찍은 사진은 지금 줄에 없다. 끝난 뒤 다시 본다.
            photosNeedAnotherPass = true
            return
        }
        photosNeedAnotherPass = false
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
            if photosNeedAnotherPass { processPendingPhotosSaves(allowPrompt: false) }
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

    // MARK: 새 버전 알림

    /// 사이트의 SideStore 소스에 더 새 버전이 있으면 한 번 알린다. 6시간에 한 번만 받는다.
    func checkForUpdate(now: Date = Date(),
                        installedVersion: String? = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
                        installedBuild: String? = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String) {
        guard !updateCheckInFlight, let installedVersion,
              UpdateCheck.shouldCheck(now: now, lastCheck: defaults.object(forKey: Keys.updateLastCheck) as? Date) else { return }
        updateCheckInFlight = true
        fetchUpdateSource(UpdateCheck.sourceURL) { [weak self] data in
            guard let self else { return }
            self.updateCheckInFlight = false
            // 받지 못했으면 시각을 남기지 않아 다음에 다시 시도한다
            guard let data else { return }
            self.defaults.set(now, forKey: Keys.updateLastCheck)
            guard let update = UpdateCheck.updateToAnnounce(
                sourceData: data, installedVersion: installedVersion, installedBuild: installedBuild,
                alreadyAnnounced: self.defaults.string(forKey: Keys.updateAnnounced)) else { return }
            self.defaults.set(update.key, forKey: Keys.updateAnnounced)
            self.post(.info, "새 버전(\(update.version))이 나왔어요. SideStore에서 업데이트할 수 있어요.", action: .openUpdate)
        }
    }

    private func openUpdate() {
        // SideStore가 없거나 열리지 않으면 릴리스 페이지(Sideloadly용 ipa)를 연다
        guard let sidestore = URL(string: "sidestore://") else { return }
        UIApplication.shared.open(sidestore) { opened in
            if !opened { UIApplication.shared.open(UpdateCheck.releasesURL) }
        }
    }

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
        case .openUpdate:
            openUpdate()
        }
    }

    func thumbnailURL(for record: PhotoRecord) -> URL? { store?.fileURL(for: record) }
    func isFileMissing(_ record: PhotoRecord) -> Bool { store?.isFileMissing(record.id) ?? false }
}

/// 진행 중인 장노출(화면 표시용)
struct LongExposureRun: Equatable {
    var filter: NDFilter
    var seconds: Double
    var startedAt: Date
    /// 벌브면 적정 노출 시간(초). 누른 시간과 비교해 보여 준다.
    var bulbCorrectSeconds: Double?
}

/// 다중 노출·하프 프레임에서 이번 셔터의 역할
enum CaptureRole {
    case single
    /// 첫 장: 처리하지 않고 들고 있는다.
    case first
    /// 두 번째: 첫 장과 합쳐 한 컷으로 저장한다.
    case second(PhotoProcessor.HeldFrame)
}

/// 장노출 한 장의 촬영 정보
private struct PendingLongExposure {
    var token: UUID
    var stacker: LongExposureStacker
    var snapshot: CaptureSnapshot
    var wantsPhotos: Bool
    var orientation: PhysicalOrientation
    var plan: LongExposure.Plan
    var startedAt: Date
    var role: CaptureRole
    var bulb: Bool
}

enum LongExposureError: LocalizedError {
    case notEnoughFrames
    case bulbTooShort

    var errorDescription: String? {
        switch self {
        case .notEnoughFrames: return "장노출 프레임을 충분히 받지 못했어요."
        case .bulbTooShort: return "벌브는 셔터를 누르고 있는 동안 노광해요. 조금 더 길게 눌러 주세요."
        }
    }
}
