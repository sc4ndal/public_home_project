import CoreImage
import HanrollCore
import Photos
import XCTest
@testable import Hanroll

/// 셔터를 누르는 순서·초점 표시·사진 앱 저장 순서·촬영 실패·열 부담·백업 제외. 호출을 기록하는 가짜 카메라로 확인한다.
final class CameraFlowTests: XCTestCase {
    private enum Call: Equatable {
        case start(CameraPosition, Double)
        case apply(DeviceExposureCommand)
        case manualFocus(Double?)
        case lens(Double)
        case capture(custom: Bool)
    }

    private final class SpyCamera: CameraService {
        var onFrame: ((CIImage) -> Void)?
        var onEvent: ((CameraEvent) -> Void)?
        let isSimulated = true
        var calls: [Call] = []
        var requests: [CaptureRequest] = []
        var pending: [(Result<CapturedPhoto, Error>) -> Void] = []

        func authorizationStatus() -> CameraAuthorization { .authorized }
        func requestAuthorization(_ completion: @escaping (Bool) -> Void) { completion(true) }
        func start(position: CameraPosition, lensFocal: Double) { calls.append(.start(position, lensFocal)) }
        func stop() {}
        func apply(exposure: DeviceExposureCommand) { calls.append(.apply(exposure)) }
        func setExposureLock(_ locked: Bool) {}
        func focus(at devicePoint: Point2, lock: Bool) {}
        func resetFocus() {}
        func setManualFocus(lensPosition: Double?) { calls.append(.manualFocus(lensPosition)) }
        func setLensFocal(_ focal35: Double) { calls.append(.lens(focal35)) }
        func capture(_ request: CaptureRequest, completion: @escaping (Result<CapturedPhoto, Error>) -> Void) {
            calls.append(.capture(custom: request.customExposure))
            requests.append(request)
            pending.append(completion)
        }
    }

    /// 저장 완료를 테스트가 정하는 사진 앱
    private final class SlowPhotos: PhotosSaving {
        var pending: [(Result<String, PhotosSaveFailure>) -> Void] = []
        func authorizationStatus() -> PHAuthorizationStatus { .authorized }
        func requestAuthorization(_ completion: @escaping (PHAuthorizationStatus) -> Void) { completion(.authorized) }
        func save(fileURL: URL, completion: @escaping (Result<String, PhotosSaveFailure>) -> Void) { pending.append(completion) }
    }

    private var suite = ""
    private var root: URL!
    private var camera: SpyCamera!
    private var photos: SlowPhotos!
    private var model: AppModel!
    private var store: AlbumStore!

    override func setUpWithError() throws {
        suite = "hanroll.tests.\(UUID().uuidString)"
        root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        camera = SpyCamera()
        photos = SlowPhotos()
        store = try AlbumStore(root: root)
        model = AppModel(camera: camera, photos: photos, store: store, catalog: try Catalog.bundled(),
                         defaults: try XCTUnwrap(UserDefaults(suiteName: suite)), fetchUpdateSource: { _, done in done(nil) })
        model.launch()
        camera.onEvent?(.capabilities(SimulatedCameraService.capabilities))
        camera.onEvent?(.state(.running))
        settle()
        camera.calls = []
    }

    override func tearDownWithError() throws {
        model = nil
        UserDefaults().removePersistentDomain(forName: suite)
        try? FileManager.default.removeItem(at: root)
    }

    /// 미뤄 둔 메인 큐 작업(노출 적용 0.12초 간격)이 끝나게 한다.
    private func settle(_ seconds: Double = 0.3) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }

    private func waitUntil(_ message: String, _ condition: () -> Bool) {
        let end = Date().addingTimeInterval(30)
        while !condition(), Date() < end { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
        XCTAssertTrue(condition(), message)
    }

    private func photo(iso: Double = 100, duration: Double = 0.01) throws -> CapturedPhoto {
        let scene = CIImage(color: CIColor(red: 0.4, green: 0.4, blue: 0.4)).cropped(to: CGRect(x: 0, y: 0, width: 300, height: 400))
        let data = try XCTUnwrap(SimulatedCameraService.encodeSamplePhoto(upright: scene, iso: iso, duration: duration))
        return CapturedPhoto(data: data, actualISO: iso, actualDuration: duration)
    }

    func testLastDialValueReachesCameraBeforeCapture() throws {
        model.setISO(400)
        model.setShutter(1.0 / 60)
        model.setShutter(1.0 / 30)   // 0.12초 간격 제한 때문에 아직 보내지 않은 값
        model.shutter()
        let capture = try XCTUnwrap(camera.calls.firstIndex(of: .capture(custom: true)))
        let before = camera.calls[..<capture].last
        XCTAssertEqual(before, .apply(.custom(duration: 1.0 / 30, iso: 400)), "촬영 직전에 마지막 값이 가야 한다")
        let count = camera.calls.count
        settle()
        XCTAssertEqual(camera.calls.count, count, "미뤄 둔 작업이 같은 값을 또 보내지 않는다")

        // 기록된 값이 설정과 다르면 사진 정보에서 알 수 있다
        camera.pending.removeFirst()(.success(try photo(iso: 200, duration: 1.0 / 15)))
        waitUntil("저장") { self.model.records.count == 1 }
        let s = try XCTUnwrap(model.records.first?.snapshot)
        XCTAssertEqual(s.requestedISO, 400)
        XCTAssertEqual(try XCTUnwrap(s.requestedShutter), 1.0 / 30, accuracy: 1e-9)
        XCTAssertEqual(s.sensorISO, 200)
    }

    func testSecondFrameIsTakenOnlyOnce() throws {
        model.compositeMode = .multipleExposure
        model.shutter()
        camera.pending.removeFirst()(.success(try photo()))
        waitUntil("첫 장") { self.model.hasHeldFrame }
        model.shutter()
        model.shutter()   // 두 번째 장을 처리하는 동안 또 누름
        XCTAssertEqual(camera.pending.count, 1, "같은 첫 장으로 두 컷이 생기면 안 된다")
        camera.pending.removeFirst()(.success(try photo()))
        waitUntil("한 컷 저장") { self.model.records.count == 1 }
        XCTAssertFalse(model.hasHeldFrame)
        model.shutter()
        XCTAssertEqual(camera.pending.count, 1, "끝나면 다음 컷의 첫 장을 찍을 수 있다")
    }

    func testCameraChangeClearsLockAndKeepsManualFocusDistance() throws {
        model.tapFocus(at: CGPoint(x: 10, y: 10), viewSize: CGSize(width: 300, height: 400), lock: true)
        XCTAssertTrue(model.focusLocked)
        camera.onEvent?(.capabilities(SimulatedCameraService.capabilities))
        XCTAssertFalse(model.focusLocked, "새 카메라에는 고정이 없다")
        XCTAssertNil(model.focusMarker)

        model.setZoneFocus(.portrait)
        camera.calls = []
        var tele = SimulatedCameraService.capabilities
        tele.focus.minimumFocusDistanceMM = 600
        camera.onEvent?(.capabilities(tele))
        let expected = ZoneFocus.portrait.lensPosition(minimumFocusMM: 600)
        XCTAssertEqual(try XCTUnwrap(model.manualFocusPosition), expected, accuracy: 1e-9)
        XCTAssertTrue(camera.calls.contains(.manualFocus(model.manualFocusPosition)), "새 카메라에 다시 건다")

        tele.focus.manualLensPosition = false
        camera.onEvent?(.capabilities(tele))
        XCTAssertNil(model.manualFocusPosition)
    }

    func testFocusMarkerDisappearsWhenSceneChanges() {
        model.tapFocus(at: CGPoint(x: 10, y: 10), viewSize: CGSize(width: 300, height: 400), lock: false)
        camera.onEvent?(.focus(.succeeded))
        XCTAssertNotNil(model.focusMarker)
        camera.onEvent?(.focus(.released))
        XCTAssertNil(model.focusMarker)
        XCTAssertNil(model.focusEvent)
    }

    func testSwitchingCameraOpensItOnceWithItsLens() {
        model.switchCamera()
        let front = model.lens.focalLength
        XCTAssertEqual(camera.calls.filter { if case .start = $0 { return true } else { return false } }, [.start(.front, front)])
        XCTAssertFalse(camera.calls.contains { if case .lens = $0 { return true } else { return false } },
                       "후면 카메라를 전면 렌즈로 한 번 더 구성하지 않는다")
    }

    /// 촬영이 오류로 끝나면 앱 앨범에도 사진 앱에도 저장하지 않고 컷을 쓰지 않는다.
    func testFailedCaptureSavesNothing() throws {
        let cut = model.counter.nextCut
        model.shutter()
        XCTAssertEqual(model.inFlightCaptures, 1)
        camera.pending.removeFirst()(.failure(CameraError.noPhotoData))
        waitUntil("촬영 끝") { self.model.inFlightCaptures == 0 }
        XCTAssertTrue(model.records.isEmpty)
        XCTAssertTrue(store.records.isEmpty)
        XCTAssertEqual(model.counter.nextCut, cut)
        XCTAssertTrue(photos.pending.isEmpty)
        XCTAssertTrue(model.banners.contains { $0.kind == .error })
        let files = try FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent("photos").path)
        XCTAssertEqual(files, [])

        model.shutter()
        XCTAssertEqual(camera.pending.count, 1, "실패한 뒤에도 바로 다시 찍을 수 있다")
    }

    /// 방향은 셔터를 누른 순간 값으로 정해지고, 처리 중에 기기를 돌려도 바뀌지 않는다.
    func testOrientationIsFixedAtShutter() {
        for (held, turned) in [(PhysicalOrientation.landscapeLeft, PhysicalOrientation.portrait),
                               (.portrait, .landscapeRight)] {
            model.orientation = held
            model.shutter()
            model.orientation = turned
            settle(0.05)
            XCTAssertEqual(camera.requests.last?.orientation, held)
        }
        XCTAssertEqual(camera.requests.count, 2)
    }

    func testPressureLightensPreviewOnlyAndRecovers() {
        func notices() -> Int { model.banners.filter { $0.text.contains("부담") }.count }
        camera.onEvent?(.pressure(.fair))
        XCTAssertFalse(model.renderer.effectsReduced)
        XCTAssertEqual(notices(), 0)

        camera.onEvent?(.pressure(.serious))
        XCTAssertTrue(model.renderer.effectsReduced)
        XCTAssertFalse(model.renderer.pressurePlan.pauseSubjectAnalysis)
        XCTAssertEqual(notices(), 1)

        camera.onEvent?(.pressure(.critical))
        XCTAssertTrue(model.renderer.pressurePlan.pauseSubjectAnalysis)
        XCTAssertEqual(notices(), 2)
        model.shutter()
        XCTAssertEqual(camera.pending.count, 1, "부담이 커도 촬영은 막지 않는다")

        camera.onEvent?(.pressure(.nominal))
        XCTAssertFalse(model.renderer.effectsReduced)
        XCTAssertEqual(notices(), 2, "나아질 때는 알리지 않는다")
    }

    /// 프레임을 줄인 동안에는 모을 수 있는 장수로 장노출 여부를 정한다.
    func testShortLongExposureFallsBackToSinglePhotoUnderPressure() {
        camera.onEvent?(.meter(MeterReading(duration: 1.0 / 60, iso: 100, targetOffset: 0)))
        model.ndFilter = .nd8
        XCTAssertEqual(model.longExposurePlan?.isStacked, true)
        camera.onEvent?(.pressure(.critical))
        XCTAssertEqual(model.longExposurePlan?.isStacked, false)
        model.ndFilter = .none
    }

    /// 앱 안 앨범은 백업에서 빠지고, 사진을 저장한 뒤에도 그대로다.
    func testAlbumIsExcludedFromBackup() throws {
        // 임시 폴더는 시스템이 원래 백업하지 않으므로 실제와 같은 위치에서 확인한다.
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let album = base.appendingPathComponent("AlbumTest-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: album) }
        let store = try AlbumStore(root: album)
        XCTAssertFalse(BackupExclusion.isApplied(to: album), "전제: 새 폴더는 백업 대상이다")
        let model = AppModel(camera: camera, photos: photos, store: store, catalog: try Catalog.bundled(),
                             defaults: try XCTUnwrap(UserDefaults(suiteName: suite)), fetchUpdateSource: { _, done in done(nil) })
        model.launch()
        XCTAssertTrue(BackupExclusion.isApplied(to: album))

        camera.onEvent?(.capabilities(SimulatedCameraService.capabilities))
        camera.onEvent?(.state(.running))
        model.shutter()
        camera.pending.removeFirst()(.success(try photo()))
        waitUntil("저장") { model.records.count == 1 }
        XCTAssertTrue(BackupExclusion.isApplied(to: album))
    }

    func testPhotoTakenDuringPhotosSaveIsAlsoSaved() throws {
        model.shutter()
        camera.pending.removeFirst()(.success(try photo()))
        waitUntil("첫 저장 요청") { self.photos.pending.count == 1 }
        model.shutter()
        camera.pending.removeFirst()(.success(try photo()))
        waitUntil("두 번째 사진") { self.model.records.count == 2 }
        XCTAssertEqual(photos.pending.count, 1, "한 번에 하나씩 저장한다")
        photos.pending.removeFirst()(.success("a"))
        waitUntil("두 번째 저장 요청") { self.photos.pending.count == 1 }
        photos.pending.removeFirst()(.success("b"))
        waitUntil("모두 저장") { self.model.records.allSatisfy { $0.photosState == .saved } }
    }
}
