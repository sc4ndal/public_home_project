import Photos
import XCTest
import HanrollCore
@testable import Hanroll

/// 필름 룩·렌즈 선택(카메라별 렌즈, 예전 선택 이어받기, 렌즈 바꿀 때 가상 조리개)
final class AppModelSelectionTests: XCTestCase {
    private final class FakePhotos: PhotosSaving {
        func authorizationStatus() -> PHAuthorizationStatus { .notDetermined }
        func requestAuthorization(_ completion: @escaping (PHAuthorizationStatus) -> Void) { completion(.denied) }
        func save(fileURL: URL, completion: @escaping (Result<String, PhotosSaveFailure>) -> Void) {
            completion(.failure(.retryable("test")))
        }
    }

    private var suiteName = ""
    private var defaults: UserDefaults!

    override func setUp() {
        suiteName = "hanroll.tests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suiteName)
    }

    private func makeModel() throws -> AppModel {
        AppModel(camera: SimulatedCameraService(), photos: FakePhotos(), store: nil,
                 catalog: try Catalog.bundled(), defaults: defaults)
    }

    func testDefaultsPickWideBackLensAndSelfiePortraitFrontLens() throws {
        let model = try makeModel()
        XCTAssertEqual(model.backLensID, "lens_w28")
        XCTAssertEqual(model.frontLensID, "lens_sp32")
        XCTAssertEqual(model.lens.id, "lens_w28")
        XCTAssertEqual(model.availableLenses.map(\.id), ["lens_w28", "lens_s35", "lens_n50", "lens_p85"])
        XCTAssertEqual(model.exposure.virtualAperture, model.lens.maxAperture, accuracy: 1e-9)
    }

    func testOldFilmSelectionCarriesOverAsLook() throws {
        defaults.set("film_noeul", forKey: "sel.film")
        let model = try makeModel()
        XCTAssertEqual(model.lookID, "film_noeul")
        XCTAssertEqual(model.film.id, "film_noeul")
        XCTAssertEqual(model.body.id, "film_noeul")
    }

    func testFrontOnlyLensSavedForBackFallsBack() throws {
        defaults.set("lens_sp32", forKey: "sel.lens")
        defaults.set("lens_p85", forKey: "sel.lens.front")
        let model = try makeModel()
        XCTAssertEqual(model.backLensID, "lens_w28")
        XCTAssertEqual(model.frontLensID, "lens_sp32")
    }

    func testSelectLensOpensApertureAndIgnoresLensForOtherCamera() throws {
        let model = try makeModel()
        model.selectLens("lens_n50")
        XCTAssertEqual(model.lens.id, "lens_n50")
        XCTAssertEqual(model.exposure.virtualAperture, 1.4, accuracy: 1e-9)
        XCTAssertEqual(defaults.string(forKey: "sel.lens"), "lens_n50")

        model.selectLens("lens_sp32")   // 전면 전용이라 후면에서는 고를 수 없다
        XCTAssertEqual(model.lens.id, "lens_n50")
    }

    func testCycleStaysWithinCameraLensesAndLooks() throws {
        let model = try makeModel()
        model.cycle(.lens, by: -1)
        XCTAssertEqual(model.lens.id, "lens_p85")
        model.cycle(.lens, by: 1)
        XCTAssertEqual(model.lens.id, "lens_w28")

        let looks = try Catalog.bundled().looks.map(\.id)
        model.cycle(.film, by: -1)
        XCTAssertEqual(model.lookID, looks.last)
        model.selectLook(looks[3])
        XCTAssertEqual(model.lookID, looks[3])
        XCTAssertEqual(defaults.string(forKey: "sel.look"), looks[3])
    }

    func testManualExposureIsIgnoredWithoutDeviceSupport() throws {
        let model = try makeModel()
        XCTAssertFalse(model.manualExposureSupported)
        model.setISO(800)
        XCTAssertEqual(model.exposure.mode, .auto)
        XCTAssertEqual(model.plan.mode, .auto)
    }
}
