import XCTest
@testable import HanrollCore

final class CatalogTests: XCTestCase {
    func testBundledCatalogCountsAndValidity() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.version, 3)
        XCTAssertEqual(c.lenses.count, 7)
        XCTAssertEqual(c.looks.count, 12)
        XCTAssertEqual(c.validate(), [])
    }

    /// 모든 프리셋은 참고한 실제 렌즈·필름을 밝힌다.
    func testEveryPresetCitesARealReference() throws {
        let c = try Catalog.bundled()
        for l in c.lenses { XCTAssertFalse((l.reference ?? "").isEmpty, l.id) }
        for f in c.looks { XCTAssertFalse((f.reference ?? "").isEmpty, f.id) }
    }

    /// 전면 카메라에서는 전면용·공용 렌즈만, 후면에서는 후면용·공용 렌즈만 고를 수 있다.
    func testLensesAreFilteredByCamera() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.lenses(front: false).map(\.id),
                       ["lens_gr28", "lens_xa35", "lens_ql40", "lens_fd50", "lens_h58", "lens_j85", "lens_fs30"])
        XCTAssertEqual(c.lenses(front: true).map(\.id), ["lens_gr28", "lens_xa35", "lens_fs30"])
        XCTAssertEqual(c.defaultLens(front: false)?.id, "lens_gr28")
        XCTAssertEqual(c.defaultLens(front: true)?.id, "lens_gr28")
        XCTAssertFalse(c.lens("lens_j85")!.fits(front: true))
        XCTAssertTrue(c.lens("lens_xa35")!.fits(front: true))
    }

    /// 실제 렌즈 사양: 조리개 범위와 고정 조리개(일회용)
    func testLensApertureRangesFollowRealLenses() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.lens("lens_fd50")!.maxAperture, 1.4)
        XCTAssertEqual(c.lens("lens_fd50")!.minF, 16)
        XCTAssertEqual(c.lens("lens_xa35")!.minF, 22)
        XCTAssertEqual(c.lens("lens_gr28")!.minF, 16)   // 자료가 없어 기본값
        let disposable = c.lens("lens_fs30")!
        XCTAssertTrue(disposable.fixedAperture)
        XCTAssertEqual(disposable.minF, 10)
        XCTAssertFalse(c.lens("lens_j85")!.fixedAperture)
    }

    /// 감광은 개방에서 가장 크고, 2스톱 조이면 남는 감광만 있다.
    func testVignetteFallsOffWhenStoppedDown() throws {
        let fd = try XCTUnwrap(Catalog.bundled().lens("lens_fd50"))
        XCTAssertEqual(fd.cornerFalloffEV(at: 1.4), 1.5, accuracy: 1e-9)
        XCTAssertEqual(fd.cornerFalloffEV(at: 2.0), 1.5 + (0.25 - 1.5) * fd.stopsDown(2.0) / 2, accuracy: 1e-9)
        XCTAssertEqual(fd.cornerFalloffEV(at: 2.8), 0.25, accuracy: 1e-9)
        XCTAssertEqual(fd.cornerFalloffEV(at: 11), 0.25, accuracy: 1e-9)
        XCTAssertEqual(fd.stopsDown(2.8), 2, accuracy: 1e-9)
    }

    /// 그레인 값은 데이터시트 수치(PGI·RMS)에서 정해진 식으로 나온다.
    func testGrainFollowsPublishedFilmData() throws {
        let c = try Catalog.bundled()
        var withData = 0
        for f in c.looks {
            var expected: Double?
            if let pgi = f.printGrainIndex { expected = FilmData.grainIntensity(printGrainIndex: pgi) }
            if let rms = f.rmsGranularity { expected = FilmData.grainIntensity(rmsGranularity: rms) }
            if let expected {
                withData += 1
                XCTAssertEqual(f.grainIntensity, expected, accuracy: 0.0006, f.id)
            }
            XCTAssertEqual(f.grainSize, FilmData.grainSize(intensity: f.grainIntensity), accuracy: 0.000006, f.id)
        }
        XCTAssertEqual(withData, 11)   // CineStill 800T만 공개 수치가 없다
        // 같은 측정 방식 안에서 수치가 클수록 거칠다
        let tri = c.look("film_bw400")!, tmax = c.look("film_bwfine400")!
        XCTAssertGreaterThan(tri.grainIntensity, tmax.grainIntensity)
        let p160 = c.look("film_natural160")!, p800 = c.look("film_natural800")!
        XCTAssertGreaterThan(p800.grainIntensity, p160.grainIntensity)
    }

    /// 텅스텐 필름은 3200K, 흑백은 광원 색이 남지 않는다.
    func testColorBalanceData() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.look("film_tungsten800")!.balanceKelvin, 3200)
        XCTAssertEqual(c.look("film_natural400")!.balanceKelvin, 5500)
        XCTAssertNil(c.look("film_bw400")!.balanceKelvin)
        XCTAssertEqual(c.look("film_bw400")!.castStrength, 0)
        XCTAssertGreaterThan(c.look("film_slide50")!.castStrength!, c.look("film_natural400")!.castStrength!)
        XCTAssertGreaterThan(c.look("film_tungsten800")!.halation, 0.5)
    }

    /// 0.2.x의 렌즈·룩 id는 모두 지금 카탈로그로 옮겨진다.
    func testLegacyIDsResolve() throws {
        let c = try Catalog.bundled()
        for (old, new) in Catalog.legacyLensIDs {
            XCTAssertEqual(c.resolveLens(old)?.id, new, old)
        }
        for (old, new) in Catalog.legacyLookIDs {
            XCTAssertEqual(c.resolveLook(old)?.id, new, old)
        }
        XCTAssertEqual(Catalog.legacyLookIDs.count, 12)
        XCTAssertNil(c.resolveLens("lens_unknown"))
        XCTAssertEqual(c.resolveLook("film_gold200")?.id, "film_gold200")
    }

    /// 필름 룩은 톤(바디 단계)과 필름 단계로 나뉘고, 채도는 필름 단계에서만 다룬다.
    func testLookSplitsIntoBodyAndFilmStages() throws {
        let look = try XCTUnwrap(Catalog.bundled().look("film_gold200"))
        XCTAssertEqual(look.body.id, look.id)
        XCTAssertEqual(look.film.id, look.id)
        XCTAssertEqual(look.body.name, look.name)
        XCTAssertEqual(look.body.saturation, 1)
        XCTAssertEqual(look.body.temperatureShift, look.temperatureShift)
        XCTAssertEqual(look.body.exposureOffset, look.exposureOffset)
        XCTAssertEqual(look.film.saturation, look.saturation)
        XCTAssertEqual(look.film.curves, look.curves)
        XCTAssertEqual(look.film.iso, look.iso)
        XCTAssertEqual(look.film.reference, look.reference)
        XCTAssertEqual(look.film.balanceKelvin, look.balanceKelvin)
        XCTAssertEqual(look.film.printGrainIndex, look.printGrainIndex)
    }

    /// 예전 앨범 기록의 렌즈(0.2.x)는 camera·감광 EV 값이 없다. 그대로 읽혀야 한다.
    func testOldLensRecordWithoutCameraStillDecodes() throws {
        let json = #"{"id":"lens_p85","name":"인물 85","summary":"s","focalLength":85,"maxAperture":1.8,"vignetteIntensity":0.2,"vignetteRadius":1.1,"edgeSoftness":0.3,"chromaticAberration":0.0008,"apertureBlur":0.8}"#
        let lens = try JSONDecoder().decode(LensPreset.self, from: Data(json.utf8))
        XCTAssertNil(lens.camera)
        XCTAssertNil(lens.vignetteEV)
        XCTAssertEqual(lens.vignetteIntensity, 0.2)
        XCTAssertTrue(lens.fits(front: true))
        XCTAssertEqual(lens.minF, 16)
        XCTAssertGreaterThan(lens.cornerFalloffEV(at: 1.8), 0)
    }

    func testValidationCatchesOutOfRangeAndDuplicates() throws {
        var c = try Catalog.bundled()
        c.looks[0].iso = 3200
        c.lenses[1].id = c.lenses[0].id
        c.looks[1].curves.r = [[0, 0], [0.5, 0.4], [0.4, 0.6], [1, 1]]
        c.looks[0].contrast = .nan
        c.looks[2].temperatureShift = 4000
        c.lenses[2].minAperture = 1.0          // 최대 개방보다 밝음
        c.lenses[3].vignetteEVStopped = 2.5    // 개방보다 큼
        c.looks[3].balanceKelvin = 9000
        let fields = Set(c.validate().map { $0.field })
        XCTAssertTrue(fields.contains("iso"))
        XCTAssertTrue(fields.contains("id"))
        XCTAssertTrue(fields.contains("curves.r"))
        XCTAssertTrue(fields.contains("contrast"))
        XCTAssertTrue(fields.contains("temperatureShift"))
        XCTAssertTrue(fields.contains("minAperture"))
        XCTAssertTrue(fields.contains("vignetteEVStopped"))
        XCTAssertTrue(fields.contains("balanceKelvin"))
    }

    func testValidationRequiresALensForEachCamera() throws {
        var c = try Catalog.bundled()
        c.lenses.removeAll { $0.camera == .front || $0.camera == nil }
        XCTAssertTrue(c.validate().contains { $0.field == "camera" })
    }

    func testBannedReferenceNamesAreNotUsed() throws {
        let c = try Catalog.bundled()
        let names = (c.lenses.map(\.name) + c.looks.map(\.name)).joined(separator: " ")
        for banned in ["Porcelain", "Pro SLR", "70–210", "70-210"] {
            XCTAssertFalse(names.contains(banned), banned)
        }
    }

    /// Presets.md의 표와 JSON 수치가 같은지 확인한다.
    func testPresetsMarkdownMatchesJSON() throws {
        // 테스트 파일 위치: Packages/HanrollCore/Tests/HanrollCoreTests/ → 앱 루트의 Presets.md
        let md = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Presets.md")
        let text = try String(contentsOf: md, encoding: .utf8)
        let rows = text.split(separator: "\n").map(String.init).filter { $0.hasPrefix("| lens_") || $0.hasPrefix("| film_") }
        let c = try Catalog.bundled()
        XCTAssertEqual(rows.count, c.lenses.count + c.looks.count)

        func cells(_ row: String) -> [String] {
            row.split(separator: "|", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        }
        func num(_ s: String) -> Double { Double(s) ?? .nan }
        func vec(_ s: String) -> [Double] {
            s.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).split(separator: ",").map { Double($0.trimmingCharacters(in: .whitespaces)) ?? .nan }
        }

        func opt(_ s: String) -> Double? { s == "–" ? nil : num(s) }

        for row in rows {
            let k = cells(row)
            let id = k[0]
            if let l = c.lens(id) {
                XCTAssertEqual(k.count, 12, id)
                XCTAssertEqual(k[1], l.name)
                XCTAssertEqual(k[2], l.reference)
                XCTAssertEqual([num(k[3]), num(k[4]), num(k[6]), num(k[7]), num(k[8]), num(k[9]), num(k[10])],
                               [l.focalLength, l.maxAperture, l.vignetteEV ?? .nan, l.vignetteEVStopped ?? .nan,
                                l.edgeSoftness, l.chromaticAberration, l.glow ?? .nan], id)
                XCTAssertEqual(opt(k[5]), l.minAperture, id)
                XCTAssertEqual(k[11], l.camera?.rawValue ?? "both", id)
            } else if let f = c.look(id) {
                XCTAssertEqual(k.count, 17, id)
                XCTAssertEqual(k[1], f.name)
                XCTAssertEqual(k[2], f.reference)
                XCTAssertEqual(num(k[3]), f.iso, id)
                let grainData = f.printGrainIndex.map { "PGI \(Int($0))" } ?? f.rmsGranularity.map { "RMS \(Int($0))" } ?? "–"
                XCTAssertEqual(k[4], grainData, id)
                XCTAssertEqual([num(k[5]), num(k[6]), num(k[7])], [f.grainIntensity, f.grainSize, f.grainChroma], id)
                XCTAssertEqual(opt(k[8]), f.balanceKelvin, id)
                XCTAssertEqual(opt(k[9]), f.castStrength, id)
                XCTAssertEqual([num(k[10]), num(k[11]), num(k[12]), num(k[13]), num(k[14]), num(k[15]), num(k[16])],
                               [f.saturation, f.contrast, f.temperatureShift, f.tint, f.highlightRolloff,
                                f.exposureOffset, f.halation], id)
            } else {
                XCTFail("문서에만 있는 id: \(id)")
            }
        }
    }

    func testRangesInMarkdownMatchCode() throws {
        let md = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Presets.md")
        let text = try String(contentsOf: md, encoding: .utf8)
        let expected: [(String, ClosedRange<Double>)] = [
            ("temperatureShift", PresetRanges.temperatureShift), ("tint", PresetRanges.tint),
            ("contrast", PresetRanges.contrast), ("highlightRolloff", PresetRanges.highlightRolloff),
            ("exposureOffset", PresetRanges.exposureOffset), ("focalLength", PresetRanges.focalLength),
            ("maxAperture", PresetRanges.maxAperture), ("minAperture", PresetRanges.minAperture),
            ("vignetteEV", PresetRanges.vignetteEV), ("edgeSoftness", PresetRanges.edgeSoftness),
            ("chromaticAberration", PresetRanges.chromaticAberration), ("glow", PresetRanges.glow),
            ("iso", PresetRanges.filmISO), ("grainSize", PresetRanges.grainSize),
            ("grainIntensity", PresetRanges.grainIntensity), ("grainChroma", PresetRanges.grainChroma),
            ("halation", PresetRanges.halation), ("balanceKelvin", PresetRanges.balanceKelvin),
            ("castStrength", PresetRanges.castStrength), ("printGrainIndex", PresetRanges.printGrainIndex),
            ("rmsGranularity", PresetRanges.rmsGranularity),
        ]
        for (field, range) in expected {
            guard let line = text.split(separator: "\n").first(where: { $0.hasPrefix("| `\(field)` |") }) else {
                XCTFail("문서에 범위 행 없음: \(field)"); continue
            }
            let last = line.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.last!
            let parts = last.components(separatedBy: " – ").map { Double($0.trimmingCharacters(in: .whitespaces)) }
            XCTAssertEqual(parts.count, 2, field)
            XCTAssertEqual(parts.first ?? nil, range.lowerBound, field)
            XCTAssertEqual(parts.last ?? nil, range.upperBound, field)
        }
    }
}
