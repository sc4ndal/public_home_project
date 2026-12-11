import CoreImage
import HanrollCore
import XCTest
@testable import Hanroll

/// 필름 룩이 사진을 지나치게 어둡게 만들지 않는지 실제 Core Image(선형 작업 공간)로 잰다.
final class FilmBrightnessTests: XCTestCase {
    private let size = 64
    private var ext: CGRect { CGRect(x: 0, y: 0, width: size, height: size) }
    private let linear = CGColorSpace(name: CGColorSpace.linearSRGB)!

    private func flat(_ v: Double) -> CIImage {
        CIImage(color: CIColor(red: v, green: v, blue: v, alpha: 1, colorSpace: linear)!).cropped(to: ext)
    }

    /// 가운데 픽셀의 선형 휘도
    private func luma(_ image: CIImage) -> Double {
        var px = [Float](repeating: 0, count: 4)
        let p = CGRect(x: size / 2, y: size / 2, width: 1, height: 1)
        px.withUnsafeMutableBytes { ptr in
            SharedCI.context.render(image.cropped(to: p), toBitmap: ptr.baseAddress!, rowBytes: 16,
                                    bounds: p, format: .RGBAf, colorSpace: linear)
        }
        return 0.2126 * Double(px[0]) + 0.7152 * Double(px[1]) + 0.0722 * Double(px[2])
    }

    /// 렌즈 효과·그레인·할레이션을 끈 룩 레시피(톤과 색만 남김)
    private func toneOnly(_ look: LookPreset, _ lens: LensPreset) -> FilterRecipe {
        var r = FilterRecipe.compose(body: look.body, lens: lens, film: look.film, virtualAperture: lens.maxAperture,
                                     renderEV: 0, shortSidePx: Double(size), seed: 1)
        r.edgeBlurRadiusPx = 0
        r.chromaticAberrationPx = 0
        r.vignetteEV = 0
        r.glowAmount = 0
        r.starLineAngles = []
        r.halationStrength = 0
        r.grainAmount = 0
        return r
    }

    /// 예전 방식이 왜 어두웠는지: CIColorControls 대비는 선형 광량 0.5를 축으로 늘인다.
    func testCIColorControlsContrastPivotsInLinearLight() {
        let out = luma(flat(0.18).applyingFilter("CIColorControls", parameters: [
            kCIInputContrastKey: 1.3, kCIInputSaturationKey: 1, kCIInputBrightnessKey: 0,
        ]))
        print(String(format: "CIColorControls contrast 1.3: 0.18 -> %.4f (%+.2f EV)", out, log2(max(out, 1e-6) / 0.18)))
        XCTAssertLessThan(out, 0.13, "대비 1.3이면 18% 회색이 선형 0.5 축 기준 0.084 근처로 떨어진다")
    }

    func testEveryLookKeepsMidGrayBrightness() throws {
        let catalog = try Catalog.bundled()
        let lens = catalog.lenses[0]
        for look in catalog.looks {
            let out = luma(FilterPipeline.apply(flat(0.18), recipe: toneOnly(look, lens)))
            let ev = log2(max(out, 1e-6) / 0.18)
            // 코어 계산(같은 LUT 식)과의 차이: 32단 LUT 보간·색 공간 변환 오차만
            let g = FilmTone.midGray
            let f = look.film, b = look.body
            let m = ColorCubeBuilder.map((g, g, g), contrast: b.contrast, highlightRolloff: b.highlightRolloff,
                                         curves: f.curves, saturation: f.saturation,
                                         shadowTint: f.shadowTint, highlightTint: f.highlightTint)
            let expected = log2((0.2126 * FilmTone.srgbDecode(m.0) + 0.7152 * FilmTone.srgbDecode(m.1)
                + 0.0722 * FilmTone.srgbDecode(m.2)) / 0.18) + b.exposureOffset
            print(String(format: "look %@: mid-gray %+.2f EV (expected %+.2f)", look.id, ev, expected))
            XCTAssertEqual(ev, expected, accuracy: 0.12, look.id)
            XCTAssertLessThanOrEqual(abs(ev - b.exposureOffset), 1.0 / 3 + 0.12, look.id)
        }
    }

    func testEveryLookKeepsShadowsAboveBlack() throws {
        let catalog = try Catalog.bundled()
        let lens = catalog.lenses[0]
        for look in catalog.looks {
            let r = toneOnly(look, lens)
            // 선형 2%(화면 밝기 약 0.15)의 어두운 부분
            let dark = luma(FilterPipeline.apply(flat(0.02), recipe: r))
            let darker = luma(FilterPipeline.apply(flat(0.01), recipe: r))
            XCTAssertGreaterThan(dark, 0.004, look.id)
            XCTAssertGreaterThan(dark, darker * 1.2, "\(look.id): 암부 단계가 구별되어야 함")
        }
    }
}
