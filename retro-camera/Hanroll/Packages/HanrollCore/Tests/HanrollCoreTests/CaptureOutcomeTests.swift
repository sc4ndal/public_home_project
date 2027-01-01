import XCTest
@testable import HanrollCore

final class CaptureOutcomeTests: XCTestCase {
    private enum E: Error, Equatable { case processing, final, missing }

    private func result(_ photos: [Result<String, Error>], final: Error?) -> Result<String, E> {
        var o = CaptureOutcome<String>()
        photos.forEach { o.processed($0) }
        return o.finish(error: final, missing: E.missing).mapError { $0 as! E }
    }

    func testPhotoWithoutErrorsIsSaved() {
        XCTAssertEqual(result([.success("a")], final: nil), .success("a"))
    }

    func testFinalErrorDiscardsPhotoAlreadyReceived() {
        XCTAssertEqual(result([.success("a")], final: E.final), .failure(.final))
    }

    func testProcessingErrorStopsSaving() {
        XCTAssertEqual(result([.failure(E.processing)], final: nil), .failure(.processing))
        XCTAssertEqual(result([.failure(E.processing)], final: E.final), .failure(.processing), "먼저 난 오류를 알린다")
        XCTAssertEqual(result([.failure(E.processing), .success("a")], final: nil), .failure(.processing))
        XCTAssertEqual(result([.success("a"), .failure(E.processing)], final: nil), .failure(.processing))
    }

    func testNothingReceived() {
        XCTAssertEqual(result([], final: nil), .failure(.missing))
        XCTAssertEqual(result([], final: E.final), .failure(.final))
    }
}
