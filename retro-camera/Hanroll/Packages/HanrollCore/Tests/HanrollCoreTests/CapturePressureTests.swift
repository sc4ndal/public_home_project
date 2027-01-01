import XCTest
@testable import HanrollCore

final class CapturePressureTests: XCTestCase {
    private let photoFormat: [ClosedRange<Double>] = [1...30]

    func testPlanGetsLighterStepByStep() {
        XCTAssertNil(CapturePressurePlan(.nominal).maxFrameRate)
        XCTAssertEqual(CapturePressurePlan(.fair), CapturePressurePlan(.nominal), "살짝 오른 정도로는 줄이지 않는다")
        let serious = CapturePressurePlan(.serious), critical = CapturePressurePlan(.critical)
        XCTAssertEqual(serious.maxFrameRate, 20)
        XCTAssertTrue(serious.reduceEffects)
        XCTAssertFalse(serious.pauseSubjectAnalysis)
        XCTAssertEqual(critical.maxFrameRate, 15)
        XCTAssertTrue(critical.reduceEffects && critical.pauseSubjectAnalysis)
        XCTAssertEqual(CapturePressurePlan(.shutdown), critical)
    }

    private func change(_ level: CapturePressure, _ supported: [ClosedRange<Double>], shutter: Double? = nil,
                        limited: Bool = false) -> CapturePressurePlan.FrameRateChange {
        CapturePressurePlan(level).frameRateChange(supported: supported, fixedShutter: shutter, limited: limited)
    }

    func testLimitStaysInsideSupportedRanges() {
        XCTAssertEqual(change(.serious, photoFormat), .limit(20))
        XCTAssertEqual(change(.serious, [1...15, 24...60]), .limit(15), "20은 지원하지 않는 값이라 그 아래로")
        XCTAssertEqual(change(.serious, [24...60]), .limit(24), "상한보다 느린 값이 없으면 가장 느린 지원값")
        XCTAssertEqual(change(.serious, [30...30]), .keep, "바꿀 수 없는 포맷")
        XCTAssertEqual(change(.serious, [1...15]), .keep, "이미 상한보다 느리다")
        XCTAssertEqual(change(.serious, []), .keep)
    }

    func testEveryLimitIsSupportedForEveryLevel() {
        let formats: [[ClosedRange<Double>]] = [[1...30], [3...30], [1...60], [2...24, 30...60], [18...30], [25...25, 50...50]]
        var limits = 0
        for level in CapturePressure.allCases {
            for ranges in formats {
                guard case .limit(let limit) = change(level, ranges) else { continue }
                limits += 1
                XCTAssertTrue(ranges.contains { $0.contains(limit) }, "\(level) \(ranges) → \(limit)")
            }
        }
        XCTAssertEqual(limits, 18, "serious 이상 세 단계 × 여섯 포맷")
    }

    func testLimitIsReleasedOnlyWhenItWasSet() {
        XCTAssertEqual(change(.nominal, photoFormat), .keep)
        XCTAssertEqual(change(.nominal, photoFormat, limited: true), .reset)
        XCTAssertEqual(change(.fair, photoFormat, limited: true), .reset)
        XCTAssertEqual(change(.serious, [30...30], limited: true), .reset)
    }

    func testSlowFixedShutterIsLeftAlone() {
        XCTAssertEqual(change(.critical, photoFormat, shutter: 0.5), .keep, "1/2초면 이미 초당 2장")
        XCTAssertEqual(change(.critical, photoFormat, shutter: 1.0 / 15, limited: true), .keep)
        XCTAssertEqual(change(.nominal, photoFormat, shutter: 0.5, limited: true), .keep, "느린 셔터를 쓰는 동안은 풀지도 않는다")
        XCTAssertEqual(change(.nominal, photoFormat, shutter: 1.0 / 125, limited: true), .reset)
        XCTAssertEqual(change(.critical, photoFormat, shutter: 1.0 / 125), .limit(15))
    }

    func testRisesAtOnceAndRecoversAfterTenSeconds() {
        var g = CapturePressureGovernor()
        XCTAssertFalse(g.report(.nominal, at: 0))
        XCTAssertTrue(g.report(.serious, at: 1))
        XCTAssertTrue(g.report(.critical, at: 2))
        XCTAssertEqual(g.applied, .critical)
        XCTAssertFalse(g.report(.fair, at: 3))
        XCTAssertFalse(g.tick(at: 12.9))
        XCTAssertEqual(g.applied, .critical)
        XCTAssertTrue(g.tick(at: 13))
        XCTAssertEqual(g.applied, .fair)
        XCTAssertFalse(g.tick(at: 100))
    }

    func testFlappingDoesNotRecoverEarly() {
        var g = CapturePressureGovernor()
        XCTAssertTrue(g.report(.serious, at: 0))
        for t in stride(from: 1.0, to: 60, by: 4) {
            XCTAssertFalse(g.report(.fair, at: t))
            XCTAssertFalse(g.report(.serious, at: t + 2), "같은 단계로 돌아오면 다시 센다")
        }
        XCTAssertEqual(g.applied, .serious)
    }

    func testClockMovedBack() {
        var g = CapturePressureGovernor()
        _ = g.report(.serious, at: 1000)
        XCTAssertFalse(g.report(.nominal, at: 1001))
        XCTAssertFalse(g.tick(at: 500))
        XCTAssertFalse(g.tick(at: 509))
        XCTAssertTrue(g.tick(at: 510))
    }

    /// 프레임을 줄인 동안에도 짧은 ND 장노출이 "프레임 부족"으로 실패하지 않아야 한다.
    func testLongExposurePlanFollowsLoweredFrameRate() {
        let normal = LongExposure.plan(sensorShutter: 1.0 / 60, filter: .nd8)
        XCTAssertTrue(normal.isStacked)
        let hot = LongExposure.plan(sensorShutter: 1.0 / 60, filter: .nd8, frameRate: 15)
        XCTAssertFalse(hot.isStacked, "0.13초에 두 장뿐이면 한 장으로 찍는다")
        XCTAssertTrue(LongExposure.plan(sensorShutter: 1.0 / 60, filter: .nd64, frameRate: 15).isStacked)
    }
}
