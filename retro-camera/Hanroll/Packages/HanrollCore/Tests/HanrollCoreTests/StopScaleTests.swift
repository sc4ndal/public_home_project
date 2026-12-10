import XCTest
@testable import HanrollCore

final class StopScaleTests: XCTestCase {
    let caps = Fixtures.caps   // ISO 32–3072, 1/16000–1초

    /// 1스톱 큰 눈금(인덱스 3의 배수)에는 카메라에 새겨진 관례 숫자가 온다.
    func testFullStopsAreConventionalNumbers() {
        func fullStops(_ s: StopScale) -> [Double] { s.values.indices.filter(StopScale.isFullStop).map { s.values[$0] } }
        let shutter = fullStops(.shutter).map { $0 < 0.3 ? (1 / $0).rounded() : $0 }
        XCTAssertEqual(Array(shutter.prefix(15)), [32000, 16000, 8000, 4000, 2000, 1000, 500, 250, 125, 60, 30, 15, 8, 4, 0.5])
        XCTAssertEqual(Array(shutter.suffix(6)), [1, 2, 4, 8, 15, 30])
        XCTAssertEqual(fullStops(.iso), [25, 50, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600])
        XCTAssertEqual(fullStops(.aperture), [1, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22, 32])
        // 모두 오름차순이고 이웃 값은 대략 1/3스톱 간격(관례 숫자라 ±0.5칸까지)
        for scale in [StopScale.shutter, .iso, .aperture] {
            for i in 1..<scale.values.count {
                let thirds = log(scale.values[i] / scale.values[i - 1]) / log(scale.ratioPerStop) * 3
                XCTAssertEqual(thirds, 1, accuracy: 0.5, "\(scale.values[i])")   // 1/13·13초처럼 관례 숫자는 간격이 고르지 않다
            }
        }
    }

    /// 표준값을 고르면 바늘이 정확히 눈금 위(위치 = 인덱스/3)에 선다. 예전에는 1/30이 1/32 눈금에서 0.1스톱 어긋났다.
    func testStandardValuesSitExactlyOnTicks() {
        let s = StopScale.shutter
        let i30 = s.values.firstIndex { abs($0 - 1.0 / 30) < 1e-12 }!
        XCTAssertEqual(s.position(of: 1.0 / 30), StopScale.position(ofIndex: i30), accuracy: 1e-12)
        XCTAssertEqual(s.position(of: 1.0 / 30) * 3, (s.position(of: 1.0 / 30) * 3).rounded(), accuracy: 1e-9)
        XCTAssertEqual(StopScale.iso.position(of: 125), 7.0 / 3, accuracy: 1e-12)
        XCTAssertEqual(StopScale.aperture.position(of: 2.8), 3, accuracy: 1e-12)
        // 사이 값은 보간, 범위 밖은 1스톱 = 1
        let p = StopScale.iso.position(of: 112)
        XCTAssertTrue(p > 2 && p < 7.0 / 3)
        XCTAssertEqual(StopScale.iso.position(of: 12.5), -1, accuracy: 1e-12)
    }

    func testDeviceStopsRespectRangeWithSmallTolerance() throws {
        let shutters = try XCTUnwrap(ExposureDial.shutterStops(caps))
        XCTAssertEqual(shutters.stops.first!.value, 1.0 / 16000, accuracy: 1e-15)
        XCTAssertEqual(shutters.stops.last!.value, 1)
        let isos = try XCTUnwrap(ExposureDial.isoStops(caps))
        XCTAssertEqual(isos.stops.first!.value, 32)
        XCTAssertEqual(isos.stops.last!.value, 3200)   // 기기 최대 3072와 1/6스톱 안
        XCTAssertEqual(ExposureDial.deviceISO(3200, caps: caps), 3072)
        XCTAssertEqual(ExposureDial.deviceShutter(1.0 / 20000, caps: caps), caps.minDuration)
        var broken = caps; broken.minDuration = .nan
        XCTAssertNil(ExposureDial.shutterStops(broken))
    }

    func testSnappingAndStepping() throws {
        let isos = try XCTUnwrap(ExposureDial.isoStops(caps))
        // 손가락이 어디에 멈춰도 가장 가까운 칸 값만 나온다
        XCTAssertEqual(isos.nearest(toPosition: StopScale.iso.position(of: 101))?.value, 100)
        XCTAssertEqual(isos.nearest(toPosition: 2.2)?.value, 125)
        XCTAssertEqual(isos.nearest(toPosition: 99)?.value, 3200)
        XCTAssertEqual(isos.nearest(toPosition: .nan)?.value, 32)
        // 한 칸 = 1/3스톱
        XCTAssertEqual(isos.step(from: 100, by: 1, scale: .iso), 125)
        XCTAssertEqual(isos.step(from: 100, by: -1, scale: .iso), 80)
        XCTAssertEqual(isos.step(from: 3200, by: 1, scale: .iso), 3200)
        // 자동 노출이 고른 사이 값에서는 그 방향의 가장 가까운 칸으로
        XCTAssertEqual(isos.step(from: 101, by: 1, scale: .iso), 125)
        XCTAssertEqual(isos.step(from: 101, by: -1, scale: .iso), 100)
        let shutters = try XCTUnwrap(ExposureDial.shutterStops(caps))
        XCTAssertEqual(shutters.step(from: 1.0 / 30, by: 1, scale: .shutter)!, 1.0 / 25, accuracy: 1e-12)
        XCTAssertEqual(shutters.step(from: 1.0 / 4, by: 1, scale: .shutter)!, 0.3, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.nearestShutter(1.0 / 47, caps: caps), 1.0 / 50, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.nearestISO(101, caps: caps), 100)
    }

    /// 표준 눈금에 없는 렌즈 최대 개방(f/1.7)은 자기 위치에 추가 칸으로 들어간다.
    func testApertureStopsIncludeNonStandardMaximum() throws {
        let a = try XCTUnwrap(ExposureDial.apertureStops(maxF: 1.7, minF: 16))
        XCTAssertEqual(a.stops.first!.value, 1.7)
        XCTAssertTrue(a.stops.first!.isExtra)
        XCTAssertEqual(a.stops[1].value, 1.8)
        XCTAssertEqual(a.stops.last!.value, 16)
        XCTAssertFalse(a.stops.contains { $0.value == 1.6 })
        XCTAssertEqual(a.nearest(toPosition: 0)?.value, 1.7)
        let fixed = try XCTUnwrap(ExposureDial.apertureStops(maxF: 10, minF: 10))
        XCTAssertEqual(fixed.stops.map(\.value), [10])
        let std = try XCTUnwrap(ExposureDial.apertureStops(maxF: 1.4, minF: 16))
        XCTAssertFalse(std.stops.contains { $0.isExtra })
        XCTAssertEqual(std.stops.count, 22)   // 1.4 … 16, 1/3스톱마다
    }

    func testEVStopsAreThirds() throws {
        let ev = try XCTUnwrap(ExposureDial.evStops(lo: -3, hi: 3))
        XCTAssertEqual(ev.stops.count, 19)
        XCTAssertEqual(ev.nearest(toPosition: 0.4)!.value, 1.0 / 3, accuracy: 1e-12)
        XCTAssertNil(ExposureDial.evStops(lo: 1, hi: 0))
    }
}
