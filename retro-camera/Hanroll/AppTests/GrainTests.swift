import CoreImage
import HanrollCore
import XCTest
@testable import Hanroll

/// 입자 무늬를 실제 Core Image로 그려서 잰다.
final class GrainTests: XCTestCase {
    private let linear = CGColorSpace(name: CGColorSpace.linearSRGB)!

    /// 입자만 남긴 레시피(가장 거친 필름)
    private func grainOnly(short: Double, seed: UInt64, grainSize: Double) throws -> FilterRecipe {
        let catalog = try Catalog.bundled()
        let look = catalog.looks.max { $0.film.grainIntensity < $1.film.grainIntensity }!
        var r = FilterRecipe.compose(body: look.body, lens: catalog.lenses[0], film: look.film, virtualAperture: 4,
                                     renderEV: 0, shortSidePx: short, seed: seed)
        r.edgeBlurRadiusPx = 0
        r.chromaticAberrationPx = 0
        r.vignetteEV = 0
        r.glowAmount = 0
        r.starLineAngles = []
        r.halationStrength = 0
        r.grainSizePx = grainSize
        return r
    }

    /// 회색 면에 입자를 얹어 초록 채널(선형)을 읽는다.
    private func render(_ r: FilterRecipe, size: Int, quality: FilterPipeline.Quality) -> [Float] {
        let ext = CGRect(x: 0, y: 0, width: size, height: size)
        let gray = CIImage(color: CIColor(red: 0.18, green: 0.18, blue: 0.18, alpha: 1, colorSpace: linear)!).cropped(to: ext)
        var px = [Float](repeating: 0, count: size * size * 4)
        px.withUnsafeMutableBytes { ptr in
            SharedCI.context.render(FilterPipeline.apply(gray, recipe: r, quality: quality), toBitmap: ptr.baseAddress!,
                                    rowBytes: size * 16, bounds: ext, format: .RGBAf, colorSpace: linear)
        }
        return stride(from: 1, to: px.count, by: 4).map { px[$0] }
    }

    private func stats(_ v: [Float]) -> (mean: Double, sd: Double) {
        let mean = v.reduce(0.0) { $0 + Double($1) } / Double(v.count)
        let variance = v.reduce(0.0) { $0 + (Double($1) - mean) * (Double($1) - mean) } / Double(v.count)
        return (mean, variance.squareRoot())
    }

    /// (dx, dy)만큼 떨어진 입자끼리의 상관. 되풀이되면 1, 무관하면 0.
    private func correlation(_ v: [Float], size: Int, dx: Int, dy: Int) -> Double {
        let (mean, sd) = stats(v)
        var sum = 0.0, n = 0.0
        for y in 0..<(size - dy) {
            for x in 0..<(size - dx) {
                sum += (Double(v[y * size + x]) - mean) * (Double(v[(y + dy) * size + x + dx]) - mean)
                n += 1
            }
        }
        return sum / n / (sd * sd)
    }

    func testResultGrainDoesNotRepeatWithinPhoto() throws {
        let size = 700
        let r = try grainOnly(short: Double(size), seed: 11, grainSize: 1)
        // 검사 방법 확인: CIRandomGenerator를 쓰는 프리뷰 방식은 512칸 간격에서 되풀이된다.
        let old = correlation(render(r, size: size, quality: .preview(reduced: false)), size: size, dx: 512, dy: 0)
        XCTAssertGreaterThan(old, 0.9, "CIRandomGenerator의 되풀이를 잡아내야 한다")
        let full = render(r, size: size, quality: .full)
        XCTAssertGreaterThan(stats(full).sd, 0.005, "입자가 실제로 들어갔다")
        for (dx, dy) in [(512, 0), (0, 512), (512, 512), (256, 0), (0, 256)] {
            XCTAssertEqual(correlation(full, size: size, dx: dx, dy: dy), 0, accuracy: 0.03, "간격 (\(dx), \(dy))")
        }
    }

    /// 무늬를 만드는 방법만 바뀌고 밝기·세기·입자 크기는 그대로다.
    func testResultGrainLooksLikePreviewGrain() throws {
        for grainSize in [1.0, 1.6, 3.2] {
            let r = try grainOnly(short: 400, seed: 3, grainSize: grainSize)
            let a = render(r, size: 400, quality: .preview(reduced: false)), b = render(r, size: 400, quality: .full)
            let sa = stats(a), sb = stats(b)
            let ca = correlation(a, size: 400, dx: 1, dy: 0), cb = correlation(b, size: 400, dx: 1, dy: 0)
            print(String(format: "grain %.1fpx: mean %.4f/%.4f sd %.4f/%.4f neighbour %.3f/%.3f", grainSize,
                         sa.mean, sb.mean, sa.sd, sb.sd, ca, cb))
            XCTAssertEqual(sb.mean / sa.mean, 1, accuracy: 0.02, "밝기")
            XCTAssertEqual(sb.sd / sa.sd, 1, accuracy: 0.05, "세기")
            XCTAssertEqual(cb, ca, accuracy: 0.05, "입자 크기")
        }
    }

    /// 입자가 사진 가장자리까지 빠짐없이 덮인다.
    func testResultGrainReachesEveryEdge() throws {
        let size = 301
        let v = render(try grainOnly(short: 301, seed: 5, grainSize: 2.7), size: size, quality: .full)
        let whole = stats(v).sd
        let edges: [[Float]] = [
            Array(v[0..<size]), Array(v[(size * (size - 1))...]),
            (0..<size).map { v[$0 * size] }, (0..<size).map { v[$0 * size + size - 1] },
        ]
        for e in edges { XCTAssertEqual(stats(e).sd / whole, 1, accuracy: 0.3) }
    }
}
