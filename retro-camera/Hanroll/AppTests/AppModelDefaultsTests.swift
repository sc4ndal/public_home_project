import Photos
import XCTest
import HanrollCore
@testable import Hanroll

/// 사진 앱 저장 기본값(켜짐)과 첫 실행 안내
final class AppModelDefaultsTests: XCTestCase {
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

    func testFirstLaunchDefaultsToSavingAndShowsNoticeOnce() throws {
        let model = try makeModel()
        XCTAssertTrue(model.savePhotosEnabled)
        model.launch()
        XCTAssertTrue(model.showICloudNotice)
        XCTAssertEqual(defaults.object(forKey: "savePhotos") as? Bool, true)

        // 두 번째 실행: 안내를 다시 띄우지 않는다
        let again = try makeModel()
        again.launch()
        XCTAssertTrue(again.savePhotosEnabled)
        XCTAssertFalse(again.showICloudNotice)
    }

    func testUserChoiceOffIsKept() throws {
        defaults.set(false, forKey: "savePhotos")
        let model = try makeModel()
        model.launch()
        XCTAssertFalse(model.savePhotosEnabled)
        XCTAssertFalse(model.showICloudNotice)
    }
}
