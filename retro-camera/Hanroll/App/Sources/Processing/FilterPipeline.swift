import CoreImage
import Foundation
import HanrollCore
import Metal

/// 앱 전체에서 하나만 쓰는 Metal 기반 CIContext.
enum SharedCI {
    static let metalDevice: MTLDevice? = MTLCreateSystemDefaultDevice()
    static let context: CIContext = {
        let options: [CIContextOption: Any] = [.cacheIntermediates: false, .name: "hanroll"]
        if let device = metalDevice {
            return CIContext(mtlDevice: device, options: options)
        }
        return CIContext(options: options)
    }()
}

/// 바디 → 렌즈 → 필름 순서로 FilterRecipe를 Core Image 그래프로 적용한다.
/// 입력 이미지는 원점이 (0,0)이고 이미 방향 정규화·비율 크롭된 상태여야 한다.
enum FilterPipeline {
    enum Quality {
        /// 결과 사진: 모든 효과를 풀 품질로
        case full
        /// 라이브 프리뷰: 같은 레시피, 프레임 유지를 위해 일부 효과를 줄일 수 있음
        case preview(reduced: Bool)
    }

    static func apply(_ input: CIImage, recipe r: FilterRecipe, quality: Quality = .full) -> CIImage {
        let ext = input.extent
        guard ext.width > 0, ext.height > 0, ext.width.isFinite, ext.height.isFinite else { return input }
        var reduced = false
        if case .preview(let flag) = quality { reduced = flag }

        var img = applyBody(input, r)
        img = applyLens(img, r, extent: ext, reduced: reduced)
        img = applyFilm(img, r, extent: ext, reduced: reduced)
        return img.cropped(to: ext)
    }

    // MARK: 바디

    static func applyBody(_ input: CIImage, _ r: FilterRecipe) -> CIImage {
        var img = input
        if abs(r.exposureEV) > 0.001 {
            img = img.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: r.exposureEV])
        }
        if abs(r.temperatureShift) > 0.5 || abs(r.tint) > 0.01 {
            // 중립점을 기준보다 높은 색온도로 두면 결과가 따뜻해진다(양수 = 따뜻하게).
            img = img.applyingFilter("CITemperatureAndTint", parameters: [
                "inputNeutral": CIVector(x: 6500 + r.temperatureShift, y: r.tint),
                "inputTargetNeutral": CIVector(x: 6500, y: 0),
            ])
        }
        img = img.applyingFilter("CIColorControls", parameters: [
            kCIInputSaturationKey: r.bodySaturation,
            kCIInputContrastKey: r.contrast,
            kCIInputBrightnessKey: 0,
        ])
        if r.highlightRolloff > 0.001 {
            let k = r.highlightRolloff
            img = img.applyingFilter("CIToneCurve", parameters: [
                "inputPoint0": CIVector(x: 0, y: 0),
                "inputPoint1": CIVector(x: 0.25, y: 0.25),
                "inputPoint2": CIVector(x: 0.5, y: 0.5),
                "inputPoint3": CIVector(x: 0.75, y: 0.75 - 0.06 * k),
                "inputPoint4": CIVector(x: 1, y: 1 - 0.12 * k),
            ])
        }
        return img
    }

    // MARK: 렌즈

    static func applyLens(_ input: CIImage, _ r: FilterRecipe, extent ext: CGRect, reduced: Bool) -> CIImage {
        var img = input
        let center = CIVector(x: ext.midX, y: ext.midY)
        let halfDiagonal = hypot(ext.width, ext.height) / 2

        // 주변부 소프트 + 가상 f 연동 블러 (실제 심도 없이 근사)
        if r.edgeBlurRadiusPx >= 0.5, !reduced {
            let mask = CIFilter(name: "CIRadialGradient", parameters: [
                "inputCenter": center,
                "inputRadius0": halfDiagonal * 0.35,
                "inputRadius1": halfDiagonal,
                "inputColor0": CIColor.black,
                "inputColor1": CIColor.white,
            ])?.outputImage?.cropped(to: ext)
            if let mask {
                img = img.clampedToExtent()
                    .applyingFilter("CIMaskedVariableBlur", parameters: ["inputMask": mask, kCIInputRadiusKey: r.edgeBlurRadiusPx])
                    .cropped(to: ext)
            }
        }

        // 색수차: 빨강은 살짝 확대, 파랑은 살짝 축소해 가장자리에서 채널이 어긋나게 한다.
        if r.chromaticAberrationPx >= 0.5 {
            let k = r.chromaticAberrationPx / (min(ext.width, ext.height) / 2)
            func channel(_ rv: CIVector, _ gv: CIVector, _ bv: CIVector) -> CIImage {
                img.applyingFilter("CIColorMatrix", parameters: [
                    "inputRVector": rv, "inputGVector": gv, "inputBVector": bv,
                    "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
                    "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                ])
            }
            let zero = CIVector(x: 0, y: 0, z: 0, w: 0)
            let red = channel(CIVector(x: 1, y: 0, z: 0, w: 0), zero, zero)
            let green = channel(zero, CIVector(x: 0, y: 1, z: 0, w: 0), zero)
            let blue = channel(zero, zero, CIVector(x: 0, y: 0, z: 1, w: 0))
            func scaled(_ image: CIImage, _ s: CGFloat) -> CIImage {
                image.clampedToExtent().transformed(by: CGAffineTransform(translationX: -ext.midX, y: -ext.midY)
                    .concatenating(CGAffineTransform(scaleX: s, y: s))
                    .concatenating(CGAffineTransform(translationX: ext.midX, y: ext.midY)))
                    .cropped(to: ext)
            }
            // 각 이미지는 한 채널만 값이 있고 알파는 1이므로 최댓값 합성으로 정확히 합쳐진다.
            img = scaled(red, 1 + k)
                .applyingFilter("CIMaximumCompositing", parameters: [kCIInputBackgroundImageKey: green])
                .applyingFilter("CIMaximumCompositing", parameters: [kCIInputBackgroundImageKey: scaled(blue, 1 - k)])
                .cropped(to: ext)
        }

        if r.vignetteIntensity > 0.001 {
            img = img.applyingFilter("CIVignetteEffect", parameters: [
                kCIInputCenterKey: center,
                kCIInputRadiusKey: r.vignetteRadius * halfDiagonal,
                kCIInputIntensityKey: r.vignetteIntensity,
                "inputFalloff": 0.5,
            ])
        }
        return img
    }

    // MARK: 필름

    private static let cubeCache = NSCache<NSString, NSData>()

    static func cubeData(for r: FilterRecipe) -> Data {
        let key = "\(r.curves.hashValue)-\(r.filmSaturation)-\(r.shadowTint)-\(r.highlightTint)" as NSString
        if let cached = cubeCache.object(forKey: key) { return cached as Data }
        let floats = ColorCubeBuilder.build(curves: r.curves, saturation: r.filmSaturation,
                                            shadowTint: r.shadowTint, highlightTint: r.highlightTint)
        let data = floats.withUnsafeBufferPointer { Data(buffer: $0) }
        cubeCache.setObject(data as NSData, forKey: key)
        return data
    }

    static func applyFilm(_ input: CIImage, _ r: FilterRecipe, extent ext: CGRect, reduced: Bool) -> CIImage {
        var img = input.applyingFilter("CIColorCubeWithColorSpace", parameters: [
            "inputCubeDimension": ColorCubeBuilder.defaultDimension,
            "inputCubeData": cubeData(for: r),
            "inputColorSpace": CGColorSpace(name: CGColorSpace.sRGB)!,
        ])

        // 할레이션: 밝은 부분을 흐리게 번지게 하고 붉게 물들여 스크린 합성
        if r.halationStrength > 0.001, !reduced {
            let s = r.halationStrength
            let glow = img.applyingFilter("CIColorThreshold", parameters: ["inputThreshold": 0.85])
                .clampedToExtent()
                .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: r.halationRadiusPx])
                .cropped(to: ext)
                .applyingFilter("CIColorMatrix", parameters: [
                    "inputRVector": CIVector(x: 0.9 * s, y: 0, z: 0, w: 0),
                    "inputGVector": CIVector(x: 0, y: 0.3 * s, z: 0, w: 0),
                    "inputBVector": CIVector(x: 0, y: 0, z: 0.1 * s, w: 0),
                    "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                    "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 1),
                ])
            img = glow.applyingFilter("CIScreenBlendMode", parameters: [kCIInputBackgroundImageKey: img]).cropped(to: ext)
        }

        // 그레인: 시드에서 정한 위치의 난수 평면을 그레인 크기만큼 확대해 소프트 라이트로 합성
        if r.grainAmount > 0.001, let noise = CIFilter(name: "CIRandomGenerator")?.outputImage {
            let size = CGFloat(max(1, r.grainSizePx))
            let a = r.grainAmount
            let c = r.grainChroma
            let grain = noise
                .transformed(by: CGAffineTransform(translationX: -CGFloat(r.grainOffset.x), y: -CGFloat(r.grainOffset.y))
                    .concatenating(CGAffineTransform(scaleX: size, y: size)))
                .cropped(to: ext)
                .settingAlphaOne(in: ext)
                .applyingFilter("CIColorMatrix", parameters: [
                    // 0.5 중심의 회색 노이즈. c=0이면 세 채널이 같음(흑백 그레인)
                    "inputRVector": CIVector(x: a, y: 0, z: 0, w: 0),
                    "inputGVector": CIVector(x: a * (1 - c), y: a * c, z: 0, w: 0),
                    "inputBVector": CIVector(x: a * (1 - c), y: 0, z: a * c, w: 0),
                    "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                    "inputBiasVector": CIVector(x: 0.5 * (1 - a), y: 0.5 * (1 - a), z: 0.5 * (1 - a), w: 1),
                ])
            img = grain.applyingFilter("CISoftLightBlendMode", parameters: [kCIInputBackgroundImageKey: img]).cropped(to: ext)
        }
        return img
    }

    /// 수동 초점 보조: 경계선을 빨갛게 덧그린다(초점 피킹).
    static func focusPeaking(_ input: CIImage) -> CIImage {
        let ext = input.extent
        let edges = input.applyingFilter("CIEdges", parameters: [kCIInputIntensityKey: 4])
            .applyingFilter("CIColorMatrix", parameters: [
                "inputRVector": CIVector(x: 1, y: 1, z: 1, w: 0),
                "inputGVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                "inputBVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 1),
            ])
        return edges.applyingFilter("CIScreenBlendMode", parameters: [kCIInputBackgroundImageKey: input]).cropped(to: ext)
    }
}
