import XCTest
@testable import HanrollCore

final class FilterRecipeTests: XCTestCase {
    let c = Fixtures.catalog
    var films: [FilmPreset] { c.looks.map(\.film) }

    func testSameInputsAndSeedAreDeterministic() {
        for film in films {
            let a = FilterRecipe.compose(body: c.looks[1].body, lens: c.lenses[2], film: film, virtualAperture: 2.8, renderEV: 0.3, shortSidePx: 3024, seed: 123)
            let b = FilterRecipe.compose(body: c.looks[1].body, lens: c.lenses[2], film: film, virtualAperture: 2.8, renderEV: 0.3, shortSidePx: 3024, seed: 123)
            XCTAssertEqual(a, b)
        }
    }

    func testSeedChangesOnlyGrain() {
        let a = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: 4, renderEV: 0, shortSidePx: 2000, seed: 1)
        var b = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: 4, renderEV: 0, shortSidePx: 2000, seed: 2)
        XCTAssertNotEqual(a.grainOffset, b.grainOffset)
        XCTAssertEqual([a.grainSeed, b.grainSeed], [1, 2])
        b.grainOffset = a.grainOffset
        b.grainSeed = a.grainSeed
        XCTAssertEqual(a, b)
    }

    func testStoredSeedReproducesRecipeAfterJSONRoundTrip() throws {
        let snap = Fixtures.snapshot(seed: (1 << 53) - 7)
        let data = try JSONEncoder().encode(snap)
        let back = try JSONDecoder().decode(CaptureSnapshot.self, from: data)
        XCTAssertEqual(back, snap)
        XCTAssertEqual(FilterRecipe.compose(snapshot: back, shortSidePx: 4000), FilterRecipe.compose(snapshot: snap, shortSidePx: 4000))
    }

    func testRelativeSizesIndependentOfResolution() {
        let film = c.look("film_natural800")!.film
        let lens = c.lens("lens_j85")!
        let preview = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: film, virtualAperture: 2, renderEV: 0, shortSidePx: 1500, seed: 9, lensFilter: .star6)
        let full = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: film, virtualAperture: 2, renderEV: 0, shortSidePx: 3024, seed: 9, lensFilter: .star6)
        XCTAssertEqual(preview.relativeEdgeBlur, full.relativeEdgeBlur, accuracy: 1e-12)
        XCTAssertEqual(preview.relativeGrainSize, full.relativeGrainSize, accuracy: 1e-12) // 1px 하한에 걸리지 않는 필름
        XCTAssertEqual(preview.relativeStarLength, full.relativeStarLength, accuracy: 1e-12)
        XCTAssertEqual(preview.glowRadiusPx / 1500, full.glowRadiusPx / 3024, accuracy: 1e-12)
        XCTAssertEqual(preview.grainAmount, full.grainAmount)
        XCTAssertEqual(preview.vignetteEV, full.vignetteEV)
        XCTAssertEqual(preview.glowAmount, full.glowAmount)
    }

    func testPreviewGrainFloorIsWithinDocumentedTolerance() {
        // Presets.md 4절: 1px 하한 때문에 프리뷰(1000px)/결과(4000px) 상대 그레인 비율은 2.5배 이하.
        var worst = 0.0
        for film in films {
            let preview = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: film, virtualAperture: 2.8, renderEV: 0, shortSidePx: 1000, seed: 1)
            let full = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: film, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
            let ratio = preview.relativeGrainSize / full.relativeGrainSize
            worst = max(worst, ratio)
            XCTAssertLessThanOrEqual(ratio, 2.5, film.id)
            if preview.grainSizePx > 1 { XCTAssertEqual(ratio, 1, accuracy: 1e-9, film.id) }
        }
        XCTAssertEqual(worst, 1.96, accuracy: 0.02) // 문서에 적은 최대값(선명 100)
    }

    /// 입자는 필름 데이터에서 온 값을 그대로 쓴다(필름 감도로 다시 키우지 않음).
    func testGrainComesFromFilmDataNotFromBoxSpeed() {
        var low = c.look("film_bw400")!.film; low.iso = 100
        var high = low; high.iso = 1600
        let a = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: low, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
        let b = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: high, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
        XCTAssertEqual(a, b)
        XCTAssertEqual(a.grainAmount, low.grainIntensity)
        XCTAssertEqual(a.filmSaturation, low.saturation)
        // 거친 필름(Tri-X)은 고운 필름(Ektar)보다 입자가 크고 세다
        let fine = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: c.look("film_vivid100")!.film, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
        XCTAssertGreaterThan(a.grainAmount, fine.grainAmount)
        XCTAssertGreaterThan(a.grainSizePx, fine.grainSizePx)
    }

    func testStoppingDownReducesVignetteGlowAndEdgeSoftness() {
        let lens = c.lens("lens_fd50")!
        let open = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: films[0], virtualAperture: 1.4, renderEV: 0, shortSidePx: 3000, seed: 1)
        let f28 = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: films[0], virtualAperture: 2.8, renderEV: 0, shortSidePx: 3000, seed: 1)
        let closed = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: films[0], virtualAperture: 11, renderEV: 0, shortSidePx: 3000, seed: 1)
        XCTAssertEqual(open.vignetteEV, 1.5, accuracy: 1e-9)
        XCTAssertEqual(f28.vignetteEV, 0.25, accuracy: 1e-9)
        XCTAssertGreaterThan(open.glowAmount, 0)
        XCTAssertEqual(f28.glowAmount, 0, accuracy: 1e-12)   // 2스톱 조이면 글로가 사라진다
        XCTAssertGreaterThan(open.edgeBlurRadiusPx, f28.edgeBlurRadiusPx)
        XCTAssertGreaterThan(f28.edgeBlurRadiusPx, closed.edgeBlurRadiusPx)
        XCTAssertEqual(open.chromaticAberrationPx, closed.chromaticAberrationPx)   // 배율 색수차는 조리개와 무관
    }

    func testStarFilterLinesInRecipe() {
        func lines(_ f: LensFilter) -> [Double] {
            FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: 2.8, renderEV: 0, shortSidePx: 2000, seed: 1, lensFilter: f).starLineAngles
        }
        XCTAssertEqual(lines(.none), [])
        XCTAssertEqual(lines(.star4), [45, 135])
        XCTAssertEqual(lines(.star6), [90, 150, 30])
        XCTAssertEqual(lines(.star8), [0, 45, 90, 135])
    }

    /// 주광 필름 + 텅스텐 조명이면 따뜻하게, 텅스텐 필름 + 낮이면 차갑게, 흑백은 그대로.
    func testIlluminantCastFollowsFilmBalance() {
        func cast(_ id: String, _ scene: Double?) -> Double {
            FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: c.look(id)!.film, virtualAperture: 2.8, renderEV: 0, shortSidePx: 2000, seed: 1, sceneKelvin: scene).illuminantCastMired
        }
        XCTAssertGreaterThan(cast("film_natural400", 3000), 40)
        XCTAssertLessThan(cast("film_tungsten800", 5500), -40)
        XCTAssertEqual(cast("film_natural400", 5500), 0, accuracy: 1e-9)
        XCTAssertEqual(cast("film_bw400", 3000), 0)
        XCTAssertEqual(cast("film_natural400", nil), 0)
        XCTAssertGreaterThan(cast("film_slide50", 3000), cast("film_natural400", 3000))   // 슬라이드는 덜 보정된다
        XCTAssertEqual(cast("film_slide50", 2000), 100)   // 상한
    }

    func testInvalidNumbersAreSanitized() {
        let r = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: .nan, renderEV: .infinity, shortSidePx: -5, seed: 0)
        XCTAssertTrue(r.exposureEV.isFinite)
        XCTAssertTrue(r.edgeBlurRadiusPx.isFinite)
        XCTAssertTrue(r.vignetteEV.isFinite)
        XCTAssertTrue(r.glowAmount.isFinite)
        XCTAssertGreaterThanOrEqual(r.grainSizePx, 1)
    }

    func testToneCurveIsMonotoneAndHitsEndpoints() {
        for film in films {
            for pts in [film.curves.r, film.curves.g, film.curves.b] {
                let curve = ToneCurve(points: pts)!
                var prev = -1.0
                for i in 0...200 {
                    let y = curve.value(at: Double(i) / 200)
                    XCTAssertGreaterThanOrEqual(y, prev - 1e-12, film.id)
                    prev = y
                }
                XCTAssertEqual(curve.value(at: 0), pts.first![1], accuracy: 1e-9)
                XCTAssertEqual(curve.value(at: 1), pts.last![1], accuracy: 1e-9)
            }
        }
    }

    func testIdentityCubeIsIdentity() {
        let cube = ColorCubeBuilder.build(curves: .identity, saturation: 1, shadowTint: [0, 0, 0], highlightTint: [0, 0, 0], dimension: 4)
        XCTAssertEqual(cube.count, 4 * 4 * 4 * 4)
        // (r=1, g=2, b=3) 위치: index = r + g*n + b*n*n
        let n = 4, r = 1, g = 2, b = 3
        let i = (r + g * n + b * n * n) * 4
        XCTAssertEqual(Double(cube[i]), 1.0 / 3, accuracy: 1e-6)
        XCTAssertEqual(Double(cube[i + 1]), 2.0 / 3, accuracy: 1e-6)
        XCTAssertEqual(Double(cube[i + 2]), 1.0, accuracy: 1e-6)
        XCTAssertEqual(cube[i + 3], 1)
    }

    func testMonochromeFilmCubeHasEqualChannels() {
        let film = c.look("film_bw400")!.film
        let cube = ColorCubeBuilder.build(curves: film.curves, saturation: film.saturation, shadowTint: film.shadowTint, highlightTint: film.highlightTint, dimension: 8)
        for i in stride(from: 0, to: cube.count, by: 4) {
            XCTAssertEqual(cube[i], cube[i + 1], accuracy: 1e-6)
            XCTAssertEqual(cube[i + 1], cube[i + 2], accuracy: 1e-6)
        }
    }

    func testCubeIsDeterministicAndClamped() {
        let f = films[3]
        let a = ColorCubeBuilder.build(curves: f.curves, saturation: 1.6, shadowTint: f.shadowTint, highlightTint: f.highlightTint)
        let b = ColorCubeBuilder.build(curves: f.curves, saturation: 1.6, shadowTint: f.shadowTint, highlightTint: f.highlightTint)
        XCTAssertEqual(a, b)
        XCTAssertTrue(a.allSatisfy { $0 >= 0 && $0 <= 1 })
    }
}
