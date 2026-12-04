import XCTest
@testable import HanrollCore

final class CatalogTests: XCTestCase {
    func testBundledCatalogCountsAndValidity() throws {
        let c = try Catalog.bundled()
        XCTAssertEqual(c.bodies.count, 3)
        XCTAssertEqual(c.lenses.count, 4)
        XCTAssertEqual(c.films.count, 8)
        XCTAssertEqual(c.validate(), [])
    }

    func testValidationCatchesOutOfRangeAndDuplicates() throws {
        var c = try Catalog.bundled()
        c.films[0].iso = 3200
        c.lenses[1].id = c.lenses[0].id
        c.films[1].curves.r = [[0, 0], [0.5, 0.4], [0.4, 0.6], [1, 1]]
        c.bodies[0].contrast = .nan
        let fields = Set(c.validate().map { $0.field })
        XCTAssertTrue(fields.contains("iso"))
        XCTAssertTrue(fields.contains("id"))
        XCTAssertTrue(fields.contains("curves.r"))
        XCTAssertTrue(fields.contains("contrast"))
    }

    func testBannedReferenceNamesAreNotUsed() throws {
        let c = try Catalog.bundled()
        let names = (c.bodies.map(\.name) + c.lenses.map(\.name) + c.films.map(\.name)).joined(separator: " ")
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
        let rows = text.split(separator: "\n").map(String.init).filter { $0.hasPrefix("| body_") || $0.hasPrefix("| lens_") || $0.hasPrefix("| film_") }
        let c = try Catalog.bundled()
        XCTAssertEqual(rows.count, c.bodies.count + c.lenses.count + c.films.count)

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
            if let b = c.body(id) {
                XCTAssertEqual(k[1], b.name)
                XCTAssertEqual(k[2], b.summary)
                XCTAssertEqual([num(k[3]), num(k[4]), num(k[5]), num(k[6]), num(k[7]), num(k[8])],
                               [b.temperatureShift, b.tint, b.contrast, b.saturation, b.highlightRolloff, b.exposureOffset], id)
            } else if let l = c.lens(id) {
                XCTAssertEqual(k[1], l.name)
                XCTAssertEqual(k[2], l.summary)
                XCTAssertEqual([num(k[3]), num(k[4]), num(k[5]), num(k[6]), num(k[7]), num(k[8]), num(k[9])],
                               [l.focalLength, l.maxAperture, l.vignetteIntensity, l.vignetteRadius, l.edgeSoftness, l.chromaticAberration, l.apertureBlur], id)
            } else if let f = c.film(id) {
                XCTAssertEqual(k[1], f.name)
                XCTAssertEqual(k[2], f.summary)
                XCTAssertEqual([num(k[3]), num(k[4]), num(k[5]), num(k[6]), num(k[7]), num(k[8])],
                               [f.iso, f.saturation, f.grainSize, f.grainIntensity, f.grainChroma, f.halation], id)
                XCTAssertEqual(vec(k[9]), f.shadowTint, id)
                XCTAssertEqual(vec(k[10]), f.highlightTint, id)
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
