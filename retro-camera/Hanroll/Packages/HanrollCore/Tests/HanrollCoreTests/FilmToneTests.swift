import XCTest
@testable import HanrollCore

/// 필름 룩 밝기: 대비는 18% 회색을 축으로, 중간 회색 밝기는 룩의 노출 보정만큼만 바뀌어야 한다.
final class FilmToneTests: XCTestCase {
    private let gray = FilmTone.midGray

    func testSRGBRoundTripAndMidGray() {
        XCTAssertEqual(FilmTone.midGray, 0.4614, accuracy: 0.001)
        for x in [0.0, 0.002, 0.05, 0.18, 0.5, 1] {
            XCTAssertEqual(FilmTone.srgbDecode(FilmTone.srgbEncode(x)), x, accuracy: 1e-9)
        }
    }

    func testContrastCurveKeepsMidGrayAndEndpoints() {
        for c in [0.7, 0.95, 1.12, 1.3, 1.4] {
            let curve = FilmTone.contrastCurve(c)
            XCTAssertEqual(curve.value(at: gray), gray, accuracy: 1e-9, "c=\(c)")
            XCTAssertEqual(curve.value(at: 0), 0, accuracy: 1e-9)
            XCTAssertEqual(curve.value(at: 1), 1, accuracy: 1e-9)
            // 중간 회색에서 기울기 ≈ c
            let slope = (curve.value(at: gray + 0.01) - curve.value(at: gray - 0.01)) / 0.02
            XCTAssertEqual(slope, c, accuracy: 0.05, "c=\(c)")
            // 단조 증가(암부가 한 값으로 뭉개지지 않음)
            var last = -1.0
            for i in 0...100 {
                let y = curve.value(at: Double(i) / 100)
                XCTAssertGreaterThan(y, last, "c=\(c) x=\(i)")
                last = y
            }
        }
        XCTAssertEqual(FilmTone.contrastCurve(1), .identity)
        XCTAssertEqual(FilmTone.contrastCurve(.nan), .identity)
    }

    func testRolloffKeepsOldLinearIntentInSRGBValues() {
        let k = 0.65
        let curve = FilmTone.rolloffCurve(k)
        // 예전 선형 곡선: 1 → 1 − 0.12k, 0.75 → 0.75 − 0.06k, 0.5 이하는 그대로
        XCTAssertEqual(FilmTone.srgbDecode(curve.value(at: 1)), 1 - 0.12 * k, accuracy: 1e-6)
        XCTAssertEqual(FilmTone.srgbDecode(curve.value(at: FilmTone.srgbEncode(0.75))), 0.75 - 0.06 * k, accuracy: 1e-6)
        XCTAssertEqual(curve.value(at: FilmTone.srgbEncode(0.5)), FilmTone.srgbEncode(0.5), accuracy: 1e-9)
        XCTAssertEqual(curve.value(at: gray), gray, accuracy: 1e-9)
        XCTAssertEqual(FilmTone.rolloffCurve(0), .identity)
    }

    /// 18% 회색 카드가 룩의 톤(대비·롤오프·커브·색)을 지난 뒤 선형 휘도 EV 변화(노출 보정 제외)
    private func midGrayEV(_ look: LookPreset) -> Double {
        let f = look.film, b = look.body
        let out = ColorCubeBuilder.map((gray, gray, gray), contrast: b.contrast, highlightRolloff: b.highlightRolloff,
                                       curves: f.curves, saturation: f.saturation,
                                       shadowTint: f.shadowTint, highlightTint: f.highlightTint)
        let lin = 0.2126 * FilmTone.srgbDecode(out.0) + 0.7152 * FilmTone.srgbDecode(out.1)
            + 0.0722 * FilmTone.srgbDecode(out.2)
        return log2(lin / 0.18)
    }

    func testEveryLookKeepsMidGrayWithinAThirdStop() throws {
        let catalog = try Catalog.bundled()
        XCTAssertFalse(catalog.looks.isEmpty)
        for look in catalog.looks {
            let ev = midGrayEV(look)
            print(String(format: "midgray %@ tone %+.2f EV, exposure %+.2f EV", look.id, ev, look.exposureOffset))
            XCTAssertLessThanOrEqual(abs(ev), 1.0 / 3, "\(look.id): 톤만으로 중간 회색이 \(ev) EV 바뀜")
        }
    }

    func testEveryLookKeepsShadowDetail() throws {
        let catalog = try Catalog.bundled()
        for look in catalog.looks {
            let f = look.film, b = look.body
            func y(_ x: Double) -> Double {
                let o = ColorCubeBuilder.map((x, x, x), contrast: b.contrast, highlightRolloff: b.highlightRolloff,
                                             curves: f.curves, saturation: f.saturation,
                                             shadowTint: f.shadowTint, highlightTint: f.highlightTint)
                return 0.2126 * o.0 + 0.7152 * o.1 + 0.0722 * o.2
            }
            // 화면 밝기 0.15(선형 약 2%)의 어두운 부분도 검정이 되지 않고, 0.1과 0.2가 구별된다.
            XCTAssertGreaterThan(y(0.15), 0.05, look.id)
            XCTAssertGreaterThan(y(0.2) - y(0.1), 0.05, look.id)
        }
    }

    func testCubeMatchesMapAtGridPoints() throws {
        let look = try Catalog.bundled().looks.first { $0.id == "film_slide50" }!
        let f = look.film, b = look.body
        let n = 5
        let cube = ColorCubeBuilder.build(contrast: b.contrast, highlightRolloff: b.highlightRolloff, curves: f.curves,
                                          saturation: f.saturation, shadowTint: f.shadowTint,
                                          highlightTint: f.highlightTint, dimension: n)
        let step = 1.0 / Double(n - 1)
        for (bi, gi, ri) in [(0, 0, 0), (2, 2, 2), (1, 3, 4), (4, 4, 4)] {
            let o = ColorCubeBuilder.map((Double(ri) * step, Double(gi) * step, Double(bi) * step),
                                         contrast: b.contrast, highlightRolloff: b.highlightRolloff, curves: f.curves,
                                         saturation: f.saturation, shadowTint: f.shadowTint, highlightTint: f.highlightTint)
            let i = ((bi * n + gi) * n + ri) * 4
            XCTAssertEqual(Double(cube[i]), o.0, accuracy: 1e-6)
            XCTAssertEqual(Double(cube[i + 1]), o.1, accuracy: 1e-6)
            XCTAssertEqual(Double(cube[i + 2]), o.2, accuracy: 1e-6)
        }
    }
}
