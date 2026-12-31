import XCTest
@testable import HanrollCore

final class ExposureSettleTests: XCTestCase {
    func testNoWaitWhenNothingIsPending() {
        var s = ExposureSettle()
        XCTAssertNil(s.wait())
        let g = s.issue()
        XCTAssertFalse(s.isSettled)
        XCTAssertEqual(s.complete(g), [])
        XCTAssertTrue(s.isSettled)
        XCTAssertNil(s.wait())
    }

    func testCaptureWaitsForTheLastValueSentBeforeIt() throws {
        var s = ExposureSettle()
        let first = s.issue(), second = s.issue()
        let shot = try XCTUnwrap(s.wait())
        // 뒤에 보낸 값(측광 추적 등)은 기다리지 않는다
        let third = s.issue()
        XCTAssertEqual(s.complete(first), [], "이전 값의 신호로 찍으면 안 된다")
        XCTAssertEqual(s.complete(second), [shot])
        XCTAssertEqual(s.complete(third), [], "두 번 찍으면 안 된다")
    }

    func testTimeoutFiresOnceAndLateSignalIsIgnored() throws {
        var s = ExposureSettle()
        let g = s.issue()
        let shot = try XCTUnwrap(s.wait())
        XCTAssertTrue(s.timeOut(shot))
        XCTAssertFalse(s.timeOut(shot))
        XCTAssertEqual(s.complete(g), [])
    }

    func testResetReturnsWaitersAndIgnoresOldCamera() throws {
        var s = ExposureSettle()
        let old = s.issue()
        let shot = try XCTUnwrap(s.wait())
        XCTAssertEqual(s.reset(), [shot])
        XCTAssertTrue(s.isSettled)
        let new = s.issue()
        let shot2 = try XCTUnwrap(s.wait())
        XCTAssertEqual(s.complete(old), [], "이전 카메라의 늦은 신호")
        XCTAssertEqual(s.complete(new), [shot2])
    }

    func testTimeoutCoversSlowShuttersButStaysBounded() {
        XCTAssertEqual(ExposureSettle.timeout(previousShutter: 0.01, newShutter: 0.01), 0.44, accuracy: 1e-9)
        XCTAssertGreaterThan(ExposureSettle.timeout(previousShutter: 0.5, newShutter: 0.5), 2)
        XCTAssertEqual(ExposureSettle.timeout(previousShutter: 10, newShutter: 10), 3)
        XCTAssertEqual(ExposureSettle.timeout(previousShutter: .nan, newShutter: -1), 0.4, accuracy: 1e-9)
    }

    func testExposureCheckReportsOnlyRealDifferences() throws {
        XCTAssertEqual(ExposureCheck.describe(requestedShutter: 1.0 / 30, requestedISO: 400,
                                              actualShutter: 1.0 / 30.2, actualISO: 401), "그대로 찍힘")
        let d = try XCTUnwrap(ExposureCheck.difference(requestedShutter: 1.0 / 30, requestedISO: 400,
                                                       actualShutter: 1.0 / 15, actualISO: 200))
        XCTAssertEqual(d.shutter, 1, accuracy: 1e-9)
        XCTAssertEqual(d.iso, -1, accuracy: 1e-9, "합은 같아도 셔터와 ISO를 따로 본다")
        let text = try XCTUnwrap(ExposureCheck.describe(requestedShutter: 1.0 / 30, requestedISO: 400,
                                                        actualShutter: 1.0 / 15, actualISO: 200))
        XCTAssertTrue(text.contains("ISO 400") && text.contains("1/30") && text.contains("+1.0") && text.contains("-1.0"), text)
        XCTAssertNil(ExposureCheck.describe(requestedShutter: 0, requestedISO: 400, actualShutter: 1, actualISO: 1))
    }

    func testLensPositionKeepsDistanceAcrossCameras() {
        // 최소 초점 거리가 다른 카메라로 바뀌어도 1.5m는 1.5m
        let wide = ZoneFocus.portrait.lensPosition(minimumFocusMM: 150)
        let tele = DepthOfField.convertLensPosition(wide, fromMinimumFocusMM: 150, toMinimumFocusMM: 600)
        XCTAssertEqual(tele, ZoneFocus.portrait.lensPosition(minimumFocusMM: 600), accuracy: 1e-9)
        XCTAssertEqual(DepthOfField.convertLensPosition(1, fromMinimumFocusMM: 150, toMinimumFocusMM: 600), 1, accuracy: 0.001)
        XCTAssertEqual(DepthOfField.convertLensPosition(0.4, fromMinimumFocusMM: 150, toMinimumFocusMM: 150), 0.4, accuracy: 1e-9)
    }
}
