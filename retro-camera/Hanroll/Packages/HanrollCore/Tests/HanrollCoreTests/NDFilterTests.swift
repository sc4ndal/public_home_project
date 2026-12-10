import XCTest
@testable import HanrollCore

/// ND 필터 장노출 계획: 셔터 × 2^스톱, 최대 시간, 프레임 수
final class NDFilterTests: XCTestCase {
    func testStopsAreStandardFilterStrengths() {
        XCTAssertEqual(NDFilter.none.stops, 0)
        XCTAssertEqual(NDFilter.nd8.stops, 3)      // 1/8
        XCTAssertEqual(NDFilter.nd64.stops, 6)     // 1/64
        XCTAssertEqual(NDFilter.nd1000.stops, 10)  // 1/1024 ≈ 1/1000
        XCTAssertEqual(pow(2, NDFilter.nd8.stops), 8)
        XCTAssertEqual(pow(2, NDFilter.nd64.stops), 64)
        XCTAssertEqual(NDFilter.nd64.label, "ND64 (6스톱)")
    }

    func testDaylightWithND1000GivesTwoSecondExposure() {
        // 맑은 날 1/500초에 ND1000(10스톱) → 1024/500 ≈ 2초, 30fps로 약 61프레임
        let p = LongExposure.plan(sensorShutter: 1.0 / 500, filter: .nd1000)
        XCTAssertEqual(p.seconds, 1024.0 / 500, accuracy: 1e-9)
        XCTAssertEqual(p.frameCount, 61)
        XCTAssertFalse(p.capped)
        XCTAssertTrue(p.isStacked)
        XCTAssertEqual(LongExposure.describe(p, filter: .nd1000), "ND1000 · 2\" 장노출")
    }

    func testShortResultIsTakenAsSinglePhoto() {
        // 1/500초에 ND8 → 1/62초: 프레임 1장 분량이라 흐름이 거의 없다
        let p = LongExposure.plan(sensorShutter: 1.0 / 500, filter: .nd8)
        XCTAssertEqual(p.seconds, 8.0 / 500, accuracy: 1e-12)
        XCTAssertEqual(p.frameCount, 1)
        XCTAssertFalse(p.isStacked)
        XCTAssertTrue(LongExposure.describe(p, filter: .nd8).contains("한 장으로"))
    }

    func testLongRequestsAreCappedAtMaximum() {
        // 실내 1/30초에 ND1000 → 34초 → 15초에서 끊는다
        let p = LongExposure.plan(sensorShutter: 1.0 / 30, filter: .nd1000)
        XCTAssertEqual(p.requestedSeconds, 1024.0 / 30, accuracy: 1e-9)
        XCTAssertEqual(p.seconds, LongExposure.maxSeconds)
        XCTAssertTrue(p.capped)
        XCTAssertEqual(p.frameCount, 450)
        XCTAssertTrue(LongExposure.describe(p, filter: .nd1000).contains("최대 15\""))
    }

    func testSlowSensorShutterLowersFrameRate() {
        // 프레임마다 1/4초를 쓰면 1초에 4장뿐이다
        let p = LongExposure.plan(sensorShutter: 0.25, filter: .nd8)
        XCTAssertEqual(p.seconds, 2, accuracy: 1e-9)
        XCTAssertEqual(p.frameCount, 8)
    }

    func testInvalidShutterFallsBack() {
        let p = LongExposure.plan(sensorShutter: .nan, filter: .nd64, frameRate: 0)
        XCTAssertEqual(p.frameShutter, 1.0 / 60, accuracy: 1e-12)
        XCTAssertEqual(p.seconds, 64.0 / 60, accuracy: 1e-9)
        XCTAssertEqual(p.frameCount, 32)
        XCTAssertEqual(LongExposure.describe(p, filter: .none), "")
    }

    func testPlanIsCodable() throws {
        let p = LongExposure.plan(sensorShutter: 1.0 / 125, filter: .nd64)
        let back = try JSONDecoder().decode(LongExposure.Plan.self, from: JSONEncoder().encode(p))
        XCTAssertEqual(back, p)
        var snap = Fixtures.snapshot()
        snap.ndFilter = .nd64
        snap.stackedFrames = 15
        snap.frameShutter = 1.0 / 125
        let decoded = try JSONDecoder().decode(CaptureSnapshot.self, from: JSONEncoder().encode(snap))
        XCTAssertEqual(decoded, snap)
    }
}
