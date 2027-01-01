import XCTest
@testable import HanrollCore

final class PhotoFileFormatTests: XCTestCase {
    private func iso(_ major: String, _ compatible: [String]) -> Data {
        var d = Data([0, 0, 0, UInt8(16 + compatible.count * 4)])
        d.append(Data("ftyp\(major)".utf8))
        d.append(Data([0, 0, 0, 0]))
        compatible.forEach { d.append(Data($0.utf8)) }
        d.append(Data(repeating: 0, count: 80))
        return d
    }

    private let jpeg = Data([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]) + Data(repeating: 1, count: 40)

    func testDetectReadsContentNotName() {
        XCTAssertEqual(PhotoFileFormat.detect(jpeg), .jpeg)
        XCTAssertEqual(PhotoFileFormat.detect(iso("heic", ["mif1", "heic"])), .heic)
        XCTAssertEqual(PhotoFileFormat.detect(iso("mif1", ["mif1", "heic"])), .heic)
        XCTAssertEqual(PhotoFileFormat.detect(iso("heix", [])), .heic)
        XCTAssertNil(PhotoFileFormat.detect(iso("avif", ["mif1", "avif"])))
        XCTAssertNil(PhotoFileFormat.detect(iso("qt  ", [])))
        XCTAssertNil(PhotoFileFormat.detect(Data()))
        XCTAssertNil(PhotoFileFormat.detect(Data("ftypheic".utf8)))
        XCTAssertNil(PhotoFileFormat.detect(Data([0x89, 0x50, 0x4E, 0x47]) + Data(repeating: 0, count: 40)))
    }

    func testBrandOutsideTheBoxIsIgnored() {
        var d = iso("mif1", ["mif1"])
        d.replaceSubrange(20..<24, with: Data("heic".utf8))   // 상자 길이(20바이트) 밖
        XCTAssertNil(PhotoFileFormat.detect(d))
    }

    func testPrefersHEICThenFallsBackToJPEG() throws {
        let heic = iso("heic", ["mif1"])
        var asked: [PhotoFileFormat] = []
        let both = PhotoFileFormat.firstUsable { asked.append($0); return $0 == .heic ? heic : self.jpeg }
        XCTAssertEqual(both?.format, .heic)
        XCTAssertEqual(asked, [.heic], "HEIC가 되면 JPEG는 만들지 않는다")

        let fallback = PhotoFileFormat.firstUsable { $0 == .heic ? nil : self.jpeg }
        XCTAssertEqual(fallback?.format, .jpeg)
        XCTAssertEqual(fallback?.data, jpeg)
        XCTAssertNil(PhotoFileFormat.firstUsable { _ in nil })
    }

    func testWrongContentIsNotAccepted() {
        // HEIC를 달라고 했는데 JPEG가 나오면 .heic 확장자로 저장하지 않고 JPEG로 넘어간다.
        let out = PhotoFileFormat.firstUsable { _ in self.jpeg }
        XCTAssertEqual(out?.format, .jpeg)
    }

    func testDetectFromFile() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).heic")
        defer { try? FileManager.default.removeItem(at: url) }
        XCTAssertNil(PhotoFileFormat.detect(fileAt: url), "없는 파일")
        try jpeg.write(to: url)
        XCTAssertEqual(PhotoFileFormat.detect(fileAt: url), .jpeg, "확장자가 .heic여도 내용이 JPEG면 JPEG")
    }

    func testNames() {
        XCTAssertEqual(PhotoFileFormat.heic.fileExtension, "heic")
        XCTAssertEqual(PhotoFileFormat.jpeg.fileExtension, "jpg")
        XCTAssertEqual(PhotoFileFormat.preference, [.heic, .jpeg])
    }
}

final class WhiteBalancePolicyTests: XCTestCase {
    func testOnlyTrustsRunningAuto() {
        XCTAssertEqual(WhiteBalancePolicy.sceneKelvin(autoRunning: true, measured: 3200), 3200)
        XCTAssertNil(WhiteBalancePolicy.sceneKelvin(autoRunning: false, measured: 3200))
        for bad in [Double.nan, .infinity, 0, 500, 30000] {
            XCTAssertNil(WhiteBalancePolicy.sceneKelvin(autoRunning: true, measured: bad), "\(bad)")
        }
    }

    func testUnknownLightLeavesFilmNeutral() {
        XCTAssertEqual(FilmData.castMired(sceneKelvin: nil, balanceKelvin: 5500, strength: 0.85), 0)
    }
}
