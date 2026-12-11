import XCTest
@testable import HanrollCore

final class PreviewQualityTests: XCTestCase {
    typealias G = PreviewQualityGovernor

    func testLowCameraFrameRateAloneDoesNotReduce() {
        // 어두운 곳: 카메라가 초당 15장만 보내도 전부 그렸다면 줄이지 않는다(0.3.0은 24장 미만이면 줄였다).
        var s = G.State()
        for _ in 0..<10 { s = G.step(s, drawnShare: 1, deliveredPerSecond: 15) }
        XCTAssertFalse(s.reduced)
        XCTAssertEqual(s.reductions, 0)
    }

    func testTwoSlowSecondsReduce() {
        var s = G.State()
        s = G.step(s, drawnShare: 0.5, deliveredPerSecond: 30)
        XCTAssertFalse(s.reduced)
        s = G.step(s, drawnShare: 0.5, deliveredPerSecond: 30)
        XCTAssertTrue(s.reduced)
        XCTAssertEqual(s.reductions, 1)
    }

    func testOneFastSecondResetsTheCount() {
        var s = G.State()
        s = G.step(s, drawnShare: 0.5, deliveredPerSecond: 30)
        s = G.step(s, drawnShare: 0.95, deliveredPerSecond: 30)
        s = G.step(s, drawnShare: 0.5, deliveredPerSecond: 30)
        XCTAssertFalse(s.reduced)
    }

    func testStalledCameraIsNotJudged() {
        // 전환·일시정지로 거의 안 보내면 그린 비율이 낮아도 판단하지 않는다.
        var s = G.State()
        for _ in 0..<5 { s = G.step(s, drawnShare: 0, deliveredPerSecond: 3) }
        XCTAssertFalse(s.reduced)
    }

    func testRetriesAfterTenSecondsAndGivesUpAfterThree() {
        var s = G.State()
        for round in 1...G.maxReductions {
            s = G.step(s, drawnShare: 0.4, deliveredPerSecond: 30)
            s = G.step(s, drawnShare: 0.4, deliveredPerSecond: 30)
            XCTAssertTrue(s.reduced)
            XCTAssertEqual(s.reductions, round)
            s.reducedFor = 9.5
            s = G.step(s, drawnShare: 1, deliveredPerSecond: 30)
            XCTAssertTrue(s.reduced, "10초 전에는 다시 켜지 않음")
            s.reducedFor = G.retryAfterSeconds
            s = G.step(s, drawnShare: 1, deliveredPerSecond: 30)
            if round < G.maxReductions {
                XCTAssertFalse(s.reduced, "다시 시도")
                s.reducedFor = 0
            } else {
                XCTAssertTrue(s.reduced, "세 번 줄였으면 줄인 채로 둔다")
            }
        }
    }

    func testNonFiniteInputsAreIgnored() {
        var s = G.State()
        for _ in 0..<4 { s = G.step(s, drawnShare: .nan, deliveredPerSecond: .infinity) }
        XCTAssertFalse(s.reduced)
    }
}
