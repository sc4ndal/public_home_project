import XCTest
@testable import HanrollCore

final class GrainNoiseTests: XCTestCase {
    private func channel(_ data: Data, _ c: Int) -> [Double] {
        stride(from: c, to: data.count, by: 4).map { Double(data[$0]) / 255 - 0.5 }
    }

    /// 두 수열의 상관(평균 0 기준). 서로 무관하면 0, 같으면 1.
    private func correlation(_ a: ArraySlice<Double>, _ b: ArraySlice<Double>) -> Double {
        let ab = zip(a, b).reduce(0) { $0 + $1.0 * $1.1 }
        let aa = a.reduce(0) { $0 + $1 * $1 }, bb = b.reduce(0) { $0 + $1 * $1 }
        return ab / (aa * bb).squareRoot()
    }

    func testSameSeedSameNoise() {
        XCTAssertEqual(GrainNoise.rgba(width: 97, height: 31, seed: 42), GrainNoise.rgba(width: 97, height: 31, seed: 42))
        XCTAssertNotEqual(GrainNoise.rgba(width: 97, height: 31, seed: 42), GrainNoise.rgba(width: 97, height: 31, seed: 43))
    }

    func testSizeAndAlpha() {
        let d = GrainNoise.rgba(width: 7, height: 5, seed: 1)   // 홀수 칸
        XCTAssertEqual(d.count, 7 * 5 * 4)
        XCTAssertTrue(stride(from: 3, to: d.count, by: 4).allSatisfy { d[$0] == 255 })
        XCTAssertEqual(GrainNoise.rgba(width: 0, height: 5, seed: 1).count, 0)
    }

    func testChannelsAreUniformAndIndependent() {
        let d = GrainNoise.rgba(width: 400, height: 300, seed: 9)
        let rgb = (0..<3).map { channel(d, $0) }
        for c in rgb {
            let mean = c.reduce(0, +) / Double(c.count)
            let variance = c.reduce(0) { $0 + $1 * $1 } / Double(c.count)
            XCTAssertEqual(mean, 0, accuracy: 0.004)
            XCTAssertEqual(variance.squareRoot(), 0.2887, accuracy: 0.003, "고른 분포의 표준편차 1/√12")
        }
        for (i, j) in [(0, 1), (1, 2), (0, 2)] { XCTAssertEqual(correlation(rgb[i][...], rgb[j][...]), 0, accuracy: 0.015) }
    }

    /// 가로·세로로 512칸(CIRandomGenerator의 되풀이 간격)을 포함해 어느 간격에서도 같은 무늬가 다시 나오지 않는다.
    func testDoesNotRepeat() {
        let w = 1100, h = 600
        let r = channel(GrainNoise.rgba(width: w, height: h, seed: 5), 0)
        for (dx, dy) in [(1, 0), (0, 1), (256, 0), (512, 0), (1024, 0), (0, 256), (0, 512), (512, 512)] {
            var a: [Double] = [], b: [Double] = []
            for y in stride(from: 0, to: h - dy, by: 7) {
                a += r[(y * w)..<(y * w + w - dx)]
                b += r[((y + dy) * w + dx)..<((y + dy) * w + w)]
            }
            XCTAssertEqual(correlation(a[...], b[...]), 0, accuracy: 0.06, "간격 (\(dx), \(dy))")
        }
    }

    func testCellsCoverPhoto() {
        XCTAssertEqual(GrainNoise.cells(covering: 4000, grainSize: 1.6), 2502)
        XCTAssertEqual(GrainNoise.cells(covering: 100, grainSize: 3), 36)
        for bad in [0, -1, Double.nan, .infinity] {
            XCTAssertEqual(GrainNoise.cells(covering: bad, grainSize: 1), 0)
            XCTAssertEqual(GrainNoise.cells(covering: 10, grainSize: bad), 0)
        }
    }

    /// 가장 고운 필름에서도 난수가 차지하는 메모리는 30MB를 넘지 않는다(사진이 커지면 입자도 커지므로 칸 수는 거의 같다).
    func testMemoryStaysBounded() throws {
        let catalog = try Catalog.bundled()
        for short in [1200.0, 3024, 4284, 6048] {
            for look in catalog.looks {
                for push in [-1, 0, 2] {
                    let r = FilterRecipe.compose(body: look.body, lens: catalog.lenses[0], film: look.film, virtualAperture: 4,
                                                 renderEV: 0, shortSidePx: short, seed: 1, pushPull: push)
                    let bytes = GrainNoise.cells(covering: short * 4 / 3, grainSize: r.grainSizePx)
                        * GrainNoise.cells(covering: short, grainSize: r.grainSizePx) * 4
                    XCTAssertLessThan(bytes, 30_000_000, "\(look.id) \(short) \(push)")
                }
            }
        }
    }
}
