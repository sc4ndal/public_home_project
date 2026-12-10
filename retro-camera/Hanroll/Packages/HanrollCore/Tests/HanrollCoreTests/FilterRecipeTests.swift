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

    func testSeedChangesOnlyGrainOffset() {
        let a = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: 4, renderEV: 0, shortSidePx: 2000, seed: 1)
        var b = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: 4, renderEV: 0, shortSidePx: 2000, seed: 2)
        XCTAssertNotEqual(a.grainOffset, b.grainOffset)
        b.grainOffset = a.grainOffset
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
        let film = c.look("film_yagyeong")!.film
        let preview = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[3], film: film, virtualAperture: 1.8, renderEV: 0, shortSidePx: 1080, seed: 9)
        let full = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[3], film: film, virtualAperture: 1.8, renderEV: 0, shortSidePx: 3024, seed: 9)
        XCTAssertEqual(preview.relativeEdgeBlur, full.relativeEdgeBlur, accuracy: 1e-12)
        XCTAssertEqual(preview.relativeGrainSize, full.relativeGrainSize, accuracy: 1e-12) // 1px 하한에 걸리지 않는 필름
        XCTAssertEqual(preview.grainAmount, full.grainAmount)
        XCTAssertEqual(preview.vignetteIntensity, full.vignetteIntensity)
    }

    func testPreviewGrainFloorIsWithinDocumentedTolerance() {
        // Presets.md 4절: 1px 하한 때문에 프리뷰(1000px)/결과(4000px) 상대 그레인 비율은 5배 이하.
        var worst = 0.0
        for film in films {
            let preview = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: film, virtualAperture: 2.8, renderEV: 0, shortSidePx: 1000, seed: 1)
            let full = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: film, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
            let ratio = preview.relativeGrainSize / full.relativeGrainSize
            worst = max(worst, ratio)
            XCTAssertLessThanOrEqual(ratio, 5.0, film.id)
            if preview.grainSizePx > 1 { XCTAssertEqual(ratio, 1, accuracy: 1e-9, film.id) }
        }
        XCTAssertEqual(worst, 4.0, accuracy: 0.05) // 문서에 적은 최대값(겨울 50)
    }

    func testHigherFilmISOMeansCoarserStrongerGrainAndLessSaturation() {
        var low = films[0]; low.iso = 100
        var high = low; high.iso = 1600
        let a = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: low, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
        let b = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: high, virtualAperture: 2.8, renderEV: 0, shortSidePx: 4000, seed: 1)
        XCTAssertGreaterThan(b.grainSizePx, a.grainSizePx)
        XCTAssertGreaterThan(b.grainAmount, a.grainAmount)
        XCTAssertLessThan(b.filmSaturation, a.filmSaturation)
    }

    func testWiderVirtualApertureMeansMoreBlurAndVignette() {
        let lens = c.lens("lens_n50")!
        let open = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: films[0], virtualAperture: 1.4, renderEV: 0, shortSidePx: 3000, seed: 1)
        let closed = FilterRecipe.compose(body: c.looks[0].body, lens: lens, film: films[0], virtualAperture: 11, renderEV: 0, shortSidePx: 3000, seed: 1)
        XCTAssertGreaterThan(open.edgeBlurRadiusPx, closed.edgeBlurRadiusPx)
        XCTAssertGreaterThan(open.vignetteIntensity, closed.vignetteIntensity)
    }

    func testInvalidNumbersAreSanitized() {
        let r = FilterRecipe.compose(body: c.looks[0].body, lens: c.lenses[0], film: films[0], virtualAperture: .nan, renderEV: .infinity, shortSidePx: -5, seed: 0)
        XCTAssertTrue(r.exposureEV.isFinite)
        XCTAssertTrue(r.edgeBlurRadiusPx.isFinite)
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
        let film = c.look("film_eunbit")!.film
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
