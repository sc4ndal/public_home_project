import Photos
import XCTest
import HanrollCore
@testable import Hanroll

/// 사진 앱 저장 기본값(켜짐)과 첫 실행 때 묻는 창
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

    func testFirstLaunchAsksUntilUserChooses() throws {
        let model = try makeModel()
        XCTAssertTrue(model.savePhotosEnabled)
        model.launch()
        XCTAssertTrue(model.showICloudNotice)
        XCTAssertNil(defaults.object(forKey: "savePhotos"), "사용자가 고르기 전에는 고른 것으로 치지 않는다")

        // 고르기 전에 앱이 꺼졌으면 다시 묻는다
        let reopened = try makeModel()
        reopened.launch()
        XCTAssertTrue(reopened.showICloudNotice)
        reopened.setSavePhotos(true)
        XCTAssertEqual(defaults.object(forKey: "savePhotos") as? Bool, true)

        // 고른 뒤에는 다시 묻지 않는다
        let again = try makeModel()
        again.launch()
        XCTAssertTrue(again.savePhotosEnabled)
        XCTAssertFalse(again.showICloudNotice)
    }

    func testUserChoiceOffIsKept() throws {
        let first = try makeModel()
        first.launch()
        first.setSavePhotos(false)
        let model = try makeModel()
        model.launch()
        XCTAssertFalse(model.savePhotosEnabled)
        XCTAssertFalse(model.showICloudNotice)
    }
}
