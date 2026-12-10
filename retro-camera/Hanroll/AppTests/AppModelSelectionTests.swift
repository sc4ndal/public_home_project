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

    func testDefaultsPickFirstLensForBothCameras() throws {
        let model = try makeModel()
        XCTAssertEqual(model.backLensID, "lens_gr28")
        XCTAssertEqual(model.frontLensID, "lens_gr28")
        XCTAssertEqual(model.lens.id, "lens_gr28")
        XCTAssertEqual(model.availableLenses.map(\.id),
                       ["lens_gr28", "lens_xa35", "lens_ql40", "lens_fd50", "lens_h58", "lens_j85", "lens_fs30"])
        XCTAssertEqual(model.exposure.virtualAperture, model.lens.maxAperture, accuracy: 1e-9)
        XCTAssertEqual(model.lensFilter, .none)
        XCTAssertFalse(model.gridEnabled)
    }

    func testOldFilmSelectionCarriesOverAsNewLook() throws {
        defaults.set("film_noeul", forKey: "sel.film")
        let model = try makeModel()
        XCTAssertEqual(model.lookID, "film_gold200")
        XCTAssertEqual(model.film.id, "film_gold200")
        XCTAssertEqual(model.body.id, "film_gold200")
    }

    func testOldLensAndFavoriteIDsMoveToNewPresets() throws {
        defaults.set("lens_n50", forKey: "sel.lens")
        defaults.set("lens_sp32", forKey: "sel.lens.front")
        defaults.set(["lens_p85", "film_gyeoul", "film_bw400"], forKey: "favorites")
        let model = try makeModel()
        XCTAssertEqual(model.backLensID, "lens_fd50")
        XCTAssertEqual(model.frontLensID, "lens_xa35")
        XCTAssertEqual(model.favorites, ["lens_j85", "film_slide50", "film_bw400"])
    }

    func testBackOnlyLensSavedForFrontFallsBack() throws {
        defaults.set("lens_j85", forKey: "sel.lens.front")
        let model = try makeModel()
        XCTAssertEqual(model.frontLensID, "lens_gr28")
    }

    func testSelectLensOpensApertureAndIgnoresLensForOtherCamera() throws {
        let model = try makeModel()
        model.selectLens("lens_fd50")
        XCTAssertEqual(model.lens.id, "lens_fd50")
        XCTAssertEqual(model.exposure.virtualAperture, 1.4, accuracy: 1e-9)
        XCTAssertEqual(defaults.string(forKey: "sel.lens"), "lens_fd50")

        model.selectLens("lens_nope")   // 목록에 없는 렌즈는 무시한다
        XCTAssertEqual(model.lens.id, "lens_fd50")
    }

    func testCycleStaysWithinCameraLensesAndLooks() throws {
        let model = try makeModel()
        model.cycle(.lens, by: -1)
        XCTAssertEqual(model.lens.id, "lens_fs30")
        XCTAssertEqual(model.exposure.virtualAperture, 10, accuracy: 1e-9)
        model.cycle(.lens, by: 1)
        XCTAssertEqual(model.lens.id, "lens_gr28")

        let looks = try Catalog.bundled().looks.map(\.id)
        model.cycle(.film, by: -1)
        XCTAssertEqual(model.lookID, looks.last)
        model.selectLook(looks[3])
        XCTAssertEqual(model.lookID, looks[3])
        XCTAssertEqual(defaults.string(forKey: "sel.look"), looks[3])
    }

    func testLensFilterAndGridArePersisted() throws {
        let model = try makeModel()
        model.cycleLensFilter()
        XCTAssertEqual(model.lensFilter, .star4)
        model.toggleGrid()
        XCTAssertTrue(model.gridEnabled)
        let again = try makeModel()
        XCTAssertEqual(again.lensFilter, .star4)
        XCTAssertTrue(again.gridEnabled)
    }

    func testManualExposureIsIgnoredWithoutDeviceSupport() throws {
        let model = try makeModel()
        XCTAssertFalse(model.manualExposureSupported)
        model.setISO(800)
        XCTAssertEqual(model.exposure.mode, .auto)
        XCTAssertEqual(model.plan.mode, .auto)
    }
}
