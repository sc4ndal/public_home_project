import XCTest
@testable import HanrollCore

final class CatalogTests: XCTestCase {
    func testBundledCatalogCountsAndValidity() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.version, 2)
        XCTAssertEqual(c.lenses.count, 5)
        XCTAssertEqual(c.looks.count, 12)
        XCTAssertEqual(c.validate(), [])
    }

    /// 전면 카메라에서는 전면용·공용 렌즈만, 후면에서는 후면용·공용 렌즈만 고를 수 있다.
    func testLensesAreFilteredByCamera() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.lenses(front: false).map(\.id), ["lens_w28", "lens_s35", "lens_n50", "lens_p85"])
        XCTAssertEqual(c.lenses(front: true).map(\.id), ["lens_w28", "lens_s35", "lens_sp32"])
        XCTAssertEqual(c.defaultLens(front: false)?.id, "lens_w28")
        XCTAssertEqual(c.defaultLens(front: true)?.id, "lens_sp32")
        XCTAssertFalse(c.lens("lens_p85")!.fits(front: true))
        XCTAssertTrue(c.lens("lens_w28")!.fits(front: true))
    }

    /// 필름 룩은 톤(바디 단계)과 필름 단계로 나뉘고, 채도는 필름 단계에서만 다룬다.
    func testLookSplitsIntoBodyAndFilmStages() throws {
        let look = try XCTUnwrap(Catalog.bundled().look("film_noeul"))
        XCTAssertEqual(look.body.id, look.id)
        XCTAssertEqual(look.film.id, look.id)
        XCTAssertEqual(look.body.name, look.name)
        XCTAssertEqual(look.body.saturation, 1)
        XCTAssertEqual(look.body.temperatureShift, look.temperatureShift)
        XCTAssertEqual(look.body.exposureOffset, look.exposureOffset)
        XCTAssertEqual(look.film.saturation, look.saturation)
        XCTAssertEqual(look.film.curves, look.curves)
        XCTAssertEqual(look.film.iso, look.iso)
    }

    /// 예전 앨범 기록의 렌즈에는 camera 값이 없다. 그대로 읽혀야 하고 전면·후면 모두로 본다.
    func testOldLensRecordWithoutCameraStillDecodes() throws {
        let json = #"{"id":"lens_p85","name":"인물 85","summary":"s","focalLength":85,"maxAperture":1.8,"vignetteIntensity":0.2,"vignetteRadius":1.1,"edgeSoftness":0.3,"chromaticAberration":0.0008,"apertureBlur":0.8}"#
        let lens = try JSONDecoder().decode(LensPreset.self, from: Data(json.utf8))
        XCTAssertNil(lens.camera)
        XCTAssertTrue(lens.fits(front: true))
    }

    func testValidationCatchesOutOfRangeAndDuplicates() throws {
        var c = try Catalog.bundled()
        c.looks[0].iso = 3200
        c.lenses[1].id = c.lenses[0].id
        c.looks[1].curves.r = [[0, 0], [0.5, 0.4], [0.4, 0.6], [1, 1]]
        c.looks[0].contrast = .nan
        c.looks[2].temperatureShift = 4000
        let fields = Set(c.validate().map { $0.field })
        XCTAssertTrue(fields.contains("iso"))
        XCTAssertTrue(fields.contains("id"))
        XCTAssertTrue(fields.contains("curves.r"))
        XCTAssertTrue(fields.contains("contrast"))
        XCTAssertTrue(fields.contains("temperatureShift"))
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

        for row in rows {
            let k = cells(row)
            let id = k[0]
            if let l = c.lens(id) {
                XCTAssertEqual(k.count, 11, id)
                XCTAssertEqual(k[1], l.name)
                XCTAssertEqual(k[2], l.summary)
                XCTAssertEqual([num(k[3]), num(k[4]), num(k[5]), num(k[6]), num(k[7]), num(k[8]), num(k[9])],
                               [l.focalLength, l.maxAperture, l.vignetteIntensity, l.vignetteRadius, l.edgeSoftness, l.chromaticAberration, l.apertureBlur], id)
                XCTAssertEqual(k[10], l.camera?.rawValue ?? "both", id)
            } else if let f = c.look(id) {
                XCTAssertEqual(k.count, 16, id)
                XCTAssertEqual(k[1], f.name)
                XCTAssertEqual(k[2], f.summary)
                XCTAssertEqual([num(k[3]), num(k[4]), num(k[5]), num(k[6]), num(k[7])],
                               [f.temperatureShift, f.tint, f.contrast, f.highlightRolloff, f.exposureOffset], id)
                XCTAssertEqual([num(k[8]), num(k[9]), num(k[10]), num(k[11]), num(k[12]), num(k[13])],
                               [f.iso, f.saturation, f.grainSize, f.grainIntensity, f.grainChroma, f.halation], id)
                XCTAssertEqual(vec(k[14]), f.shadowTint, id)
                XCTAssertEqual(vec(k[15]), f.highlightTint, id)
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
            ("maxAperture", PresetRanges.maxAperture), ("vignetteIntensity", PresetRanges.vignetteIntensity),
            ("vignetteRadius", PresetRanges.vignetteRadius), ("edgeSoftness", PresetRanges.edgeSoftness),
            ("chromaticAberration", PresetRanges.chromaticAberration), ("apertureBlur", PresetRanges.apertureBlur),
            ("iso", PresetRanges.filmISO), ("grainSize", PresetRanges.grainSize),
            ("grainIntensity", PresetRanges.grainIntensity), ("grainChroma", PresetRanges.grainChroma),
            ("halation", PresetRanges.halation),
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
