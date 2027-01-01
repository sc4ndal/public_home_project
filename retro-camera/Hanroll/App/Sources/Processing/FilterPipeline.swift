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

/// 가상 조리개 심도 입력: 피사체 마스크와 흐림 반지름.
struct DepthLayer {
    /// 이미지와 같은 좌표·크기의 불투명 회색 마스크(피사체 = 1)
    var mask: CIImage
    /// 초점이 벗어난 피사체 흐림 반지름(px)
    var subjectRadiusPx: Double
    /// 배경 흐림 반지름(px)
    var backgroundRadiusPx: Double

    var isVisible: Bool { subjectRadiusPx >= 0.5 || backgroundRadiusPx >= 0.5 }
}

/// 바디 → 렌즈 → 필름 순서로 FilterRecipe를 Core Image 그래프로 적용한다.
/// 입력 이미지는 원점이 (0,0)이고 이미 방향 정규화·비율 크롭된 상태여야 한다.
/// 렌즈 단계: 심도 → 렌즈 필터(스타) → 글로 → 주변부 소프트 → 색수차 → 주변 감광.
enum FilterPipeline {
    enum Quality {
        /// 결과 사진: 모든 효과를 풀 품질로
        case full
        /// 라이브 프리뷰: 같은 레시피, 프레임 유지를 위해 일부 효과를 줄일 수 있음.
        /// depthScale: 심도 흐림을 이 배율로 줄인 해상도에서 계산(흐린 배경은 작게 만들어 키워도 같다).
        case preview(reduced: Bool, depthScale: CGFloat = 1)
    }

    /// light: 렌즈를 지난 뒤 필름에 더해지는 빛(날짜 각인 LED 등, 선형 RGB). 필름 단계의 번짐·입자를 같이 받는다.
    static func apply(_ input: CIImage, recipe r: FilterRecipe, depth: DepthLayer? = nil, quality: Quality = .full,
                      light: CIImage? = nil) -> CIImage {
        let ext = input.extent
        guard ext.width > 0, ext.height > 0, ext.width.isFinite, ext.height.isFinite else { return input }
        var reduced = false
        var preview = false
        var depthScale: CGFloat = 1
        if case .preview(let flag, let scale) = quality { reduced = flag; preview = true; depthScale = scale }

        var img = applyBody(input, r)
        img = applyLens(img, r, depth: depth, extent: ext, reduced: reduced, preview: preview, depthScale: depthScale)
        if let light {
            img = light.cropped(to: ext).applyingFilter("CIAdditionCompositing", parameters: [kCIInputBackgroundImageKey: img])
                .settingAlphaOne(in: ext)
        }
        img = applyFilm(img, r, extent: ext, reduced: reduced, preview: preview)
        return img.cropped(to: ext)
    }

    // MARK: 바디

    static func applyBody(_ input: CIImage, _ r: FilterRecipe) -> CIImage {
        var img = input
        // 흑백 색 필터: 렌즈 앞 유리라 가장 먼저. 선형 RGB를 필터 투과율로 가중한 흑백으로 바꾼다.
        if let w = r.monoWeights, w.count == 3 {
            let row = CIVector(x: w[0], y: w[1], z: w[2], w: 0)
            img = img.applyingFilter("CIColorMatrix", parameters: [
                "inputRVector": row, "inputGVector": row, "inputBVector": row,
                "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1), "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 0),
            ])
        }
        if abs(r.exposureEV) > 0.001 {
            img = img.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: r.exposureEV])
        }
        let cast = r.illuminantCastMired
        if abs(r.temperatureShift) > 0.5 || abs(r.tint) > 0.01 || abs(cast) > 0.5 {
            // 중립점을 기준보다 높은 색온도로 두면 결과가 따뜻해진다(양수 = 따뜻하게).
            // 장면 광원 색(mired)은 중립점을 그만큼 옮겨 더한다.
            let baseMired = 1e6 / (6500 + r.temperatureShift)
            let neutralK = 1e6 / max(baseMired - cast, 20)
            img = img.applyingFilter("CITemperatureAndTint", parameters: [
                "inputNeutral": CIVector(x: neutralK, y: r.tint),
                "inputTargetNeutral": CIVector(x: 6500, y: 0),
            ])
        }
        if abs(r.bodySaturation - 1) > 0.001 {
            img = img.applyingFilter("CIColorControls", parameters: [
                kCIInputSaturationKey: r.bodySaturation, kCIInputContrastKey: 1, kCIInputBrightnessKey: 0,
            ])
        }
        // 대비·하이라이트 롤오프는 여기서 하지 않는다. Core Image 커널은 선형 광량에서 돌아서
        // CIColorControls 대비가 화면 밝기 0.74를 축으로 늘어나 중간톤·암부를 크게 어둡게 만들었다.
        // 필름 단계의 sRGB LUT에서 18% 회색을 축으로 적용한다(FilmTone).
        return img
    }

    // MARK: 렌즈

    static func applyLens(_ input: CIImage, _ r: FilterRecipe, depth: DepthLayer?, extent ext: CGRect,
                          reduced: Bool, preview: Bool, depthScale: CGFloat = 1) -> CIImage {
        var img = input
        let center = CIVector(x: ext.midX, y: ext.midY)
        let halfDiagonal = hypot(ext.width, ext.height) / 2

        // 1) 심도: 피사체를 분리해 얇은 렌즈 공식 크기만큼 흐린다. 프리뷰가 느려져도 끄지 않는다(가상 f의 주된 효과).
        if let depth, depth.isVisible {
            img = applyDepth(img, depth, extent: ext, workScale: depthScale)
        }

        // 2) 스타 필터: 렌즈 앞 격자가 점광원을 빛줄기로 퍼뜨린다.
        if !r.starLineAngles.isEmpty {
            let short = min(ext.width, ext.height)
            let scale: CGFloat = preview ? (reduced ? 0.35 : 0.5) : min(1, 1600 / short)
            img = applyStar(img, r, extent: ext, workScale: scale, steps: preview ? 3 : 4)
        }

        // 3) 글로: 개방 구면수차로 빛 일부가 번진 상으로 간다(선형 광량 혼합).
        if r.glowAmount > 0.001, r.glowRadiusPx >= 0.5, !reduced {
            let halo = img.clampedToExtent()
                .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: r.glowRadiusPx])
                .cropped(to: ext)
            img = img.applyingFilter("CIDissolveTransition", parameters: [
                "inputTargetImage": halo, "inputTime": r.glowAmount,
            ]).cropped(to: ext)
        }

        // 4) 주변부 소프트: 가운데는 그대로, 모서리로 갈수록 흐리게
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

        // 5) 색수차: 빨강은 살짝 확대, 파랑은 살짝 축소해 가장자리에서 채널이 어긋나게 한다.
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

        // 6) 주변 감광: 선형 광량에 2^(−EV × r²)를 곱한다(r: 가운데 0, 모서리 1).
        if r.vignetteEV > 0.005, let gain = vignetteGain(ev: r.vignetteEV, extent: ext) {
            img = gain.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: img]).cropped(to: ext)
        }
        return img
    }

    /// 주변 감광 배율 지도(불투명 회색). 선형 거리 t를 만든 뒤 2^(−EV·t²)에 맞춘 3차 다항식으로 바꾼다.
    static func vignetteGain(ev: Double, extent ext: CGRect) -> CIImage? {
        guard let ramp = CIFilter(name: "CIRadialGradient", parameters: [
            "inputCenter": CIVector(x: ext.midX, y: ext.midY),
            "inputRadius0": 0,
            "inputRadius1": hypot(ext.width, ext.height) / 2,
            "inputColor0": CIColor(red: 0, green: 0, blue: 0, alpha: 1),
            "inputColor1": CIColor(red: 1, green: 1, blue: 1, alpha: 1),
        ])?.outputImage?.cropped(to: ext) else { return nil }
        let c = VignetteFit.coefficients(ev: ev)
        let v = CIVector(x: c[0], y: c[1], z: c[2], w: c[3])
        return ramp.applyingFilter("CIColorPolynomial", parameters: [
            "inputRedCoefficients": v, "inputGreenCoefficients": v, "inputBlueCoefficients": v,
            "inputAlphaCoefficients": CIVector(x: 1, y: 0, z: 0, w: 0),
        ])
    }

    // MARK: 심도

    /// 불투명 회색 마스크 정리: 채널 하나짜리 버퍼도 (v, v, v, 1)이 되게 한다.
    static func grayMask(_ image: CIImage) -> CIImage {
        let red = CIVector(x: 1, y: 0, z: 0, w: 0)
        return image.applyingFilter("CIColorMatrix", parameters: [
            "inputRVector": red, "inputGVector": red, "inputBVector": red,
            "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
            "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 1),
        ])
    }

    /// 렌즈 흐림(원형). 반지름이 크면 줄인 해상도에서 흐린 뒤 키운다(흐린 상은 부드러워 차이가 거의 없다).
    static func lensBlur(_ image: CIImage, radius: Double, extent ext: CGRect) -> CIImage {
        guard radius >= 0.5 else { return image }
        let maxRadius = 12.0
        let scale = radius > maxRadius ? maxRadius / radius : 1
        var img = image.cropped(to: ext)
        if scale < 1 {
            img = img.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: scale, kCIInputAspectRatioKey: 1])
        }
        img = img.clampedToExtent().applyingFilter("CIDiscBlur", parameters: [kCIInputRadiusKey: radius * scale])
        if scale < 1 {
            img = img.transformed(by: CGAffineTransform(scaleX: 1 / scale, y: 1 / scale))
        }
        return img.cropped(to: ext)
    }

    /// 구멍(마스크 = 1) 자리를 빼고 흐린 뒤 가중치로 나눠, 구멍 자리를 주변 값으로 채운 흐린 상을 만든다.
    /// 피사체 색이 배경 흐림에 번지지 않게 한다(정규화 합성곱). 모든 이미지는 불투명.
    static func holeFilledBlur(_ image: CIImage, hole mask: CIImage, radius: Double, extent ext: CGRect) -> CIImage {
        let keep = mask.applyingFilter("CIColorInvert")
        let weighted = keep.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: image])
        let num = lensBlur(weighted, radius: radius, extent: ext)
        let den = lensBlur(keep, radius: radius, extent: ext)
            .applyingFilter("CIColorClamp", parameters: [
                "inputMinComponents": CIVector(x: 0.02, y: 0.02, z: 0.02, w: 1),
                "inputMaxComponents": CIVector(x: 1, y: 1, z: 1, w: 1),
            ])
        // CIDivideBlendMode: 배경 ÷ 입력
        return den.applyingFilter("CIDivideBlendMode", parameters: [kCIInputBackgroundImageKey: num])
            .settingAlphaOne(in: ext)
            .cropped(to: ext)
    }

    /// workScale < 1이면 흐린 상을 줄인 해상도에서 만들어 키운다(프리뷰). 선명한 피사체와 마스크 경계는 원래 해상도.
    static func applyDepth(_ input: CIImage, _ d: DepthLayer, extent ext: CGRect, workScale: CGFloat = 1) -> CIImage {
        let mask = d.mask.cropped(to: ext)
        let s = min(max(workScale, 0.05), 1)
        func down(_ img: CIImage) -> CIImage {
            guard s < 1 else { return img.cropped(to: ext) }
            return img.cropped(to: ext)
                .transformed(by: CGAffineTransform(translationX: -ext.minX, y: -ext.minY))
                .applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: s, kCIInputAspectRatioKey: 1])
        }
        func up(_ img: CIImage) -> CIImage {
            guard s < 1 else { return img }
            return img.clampedToExtent()
                .transformed(by: CGAffineTransform(scaleX: 1 / s, y: 1 / s)
                    .concatenating(CGAffineTransform(translationX: ext.minX, y: ext.minY)))
                .cropped(to: ext)
        }
        let small = down(input), smallMask = down(mask)
        let sext = s < 1 ? CGRect(x: 0, y: 0, width: floor(ext.width * s), height: floor(ext.height * s)) : ext
        let rb = d.backgroundRadiusPx * Double(s), rs = d.subjectRadiusPx * Double(s)
        var background = rb >= 0.5 ? up(holeFilledBlur(small, hole: smallMask, radius: rb, extent: sext)) : input
        guard rs >= 0.5 else {
            // 선명한 피사체를 흐린 배경 위에
            return input.applyingFilter("CIBlendWithMask", parameters: [
                kCIInputBackgroundImageKey: background, kCIInputMaskImageKey: mask,
            ]).cropped(to: ext)
        }
        // 초점이 피사체 뒤에 있으면 피사체도 흐린다: 피사체 자리를 배경으로 채운 뒤 흐린 피사체를 얹는다.
        let fill = rb >= rs ? background : up(holeFilledBlur(small, hole: smallMask, radius: rs, extent: sext))
        background = fill.applyingFilter("CIBlendWithMask", parameters: [
            kCIInputBackgroundImageKey: background, kCIInputMaskImageKey: mask,
        ])
        let subject = small.applyingFilter("CIBlendWithMask", parameters: [
            kCIInputBackgroundImageKey: CIImage(color: .clear).cropped(to: sext), kCIInputMaskImageKey: smallMask,
        ])
        return up(lensBlur(subject, radius: rs, extent: sext)).composited(over: background).cropped(to: ext)
    }

    // MARK: 스타 필터

    /// 밝은 점광원에서 빛줄기를 만든다. workScale로 줄인 해상도에서 만들어 원래 크기로 늘린다.
    static func applyStar(_ input: CIImage, _ r: FilterRecipe, extent ext: CGRect, workScale: CGFloat, steps: Int) -> CIImage {
        let s = min(max(workScale, 0.1), 1)
        var src = input.cropped(to: ext)
        if s < 1 {
            src = src.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: s, kCIInputAspectRatioKey: 1])
        }
        let wext = src.extent
        let short = min(wext.width, wext.height)
        let length = r.starLengthPx * Double(s)
        guard short > 8, length >= 2 else { return input }

        func opaque(_ m: [Double], bias: Double) -> [String: Any] {
            [
                "inputRVector": CIVector(x: m[0], y: 0, z: 0, w: 0),
                "inputGVector": CIVector(x: 0, y: m[1], z: 0, w: 0),
                "inputBVector": CIVector(x: 0, y: 0, z: m[2], w: 0),
                "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
                "inputBiasVector": CIVector(x: bias, y: bias, z: bias, w: 1),
            ]
        }
        func multiply(_ a: CIImage, _ b: CIImage) -> CIImage {
            a.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: b]).cropped(to: wext)
        }
        // 1) 광원 심: 세 채널이 모두 거의 포화된 곳만(가장 낮은 채널이 선형 0.88 = 화면 밝기 0.95 → 0, 1 → 1).
        //    채널별로 보면 진한 색(빨간 간판·노란 꽃처럼 한 채널만 1)이 모두 광원으로 잡혀 빛줄기가 너무 많아진다.
        let core = src.applyingFilter("CIMinimumComponent")
            .applyingFilter("CIColorMatrix", parameters: opaque([1 / 0.12, 1 / 0.12, 1 / 0.12], bias: -0.88 / 0.12))
            .applyingFilter("CIColorClamp")
        // 2) 점광원만: 가까운 주변이 밝으면(하늘·흰 벽처럼 넓게 밝음), 먼 주변에 하이라이트가 많으면
        //    (물 반짝임·반사처럼 촘촘함) 누른다. core × (1 − 2 × 가까운 평균) × (1 − 10 × 먼 평균)
        func isolation(radius: Double, strength k: Double) -> CIImage {
            core.clampedToExtent()
                .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: radius])
                .cropped(to: wext)
                .applyingFilter("CIColorMatrix", parameters: opaque([-k, -k, -k], bias: 1))
                .applyingFilter("CIColorClamp")
        }
        let isolated = multiply(isolation(radius: 0.015 * short, strength: 2),
                                isolation(radius: 0.06 * short, strength: 10))
        // 3) 빛줄기 색: 광원 둘레의 색을 가장 밝은 채널이 1이 되게 맞춘다(흰 심의 빨간 신호등 → 빨간 줄기).
        let halo = src.clampedToExtent()
            .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: max(1, 0.006 * short)])
            .cropped(to: wext)
        let brightest = halo.applyingFilter("CIMaximumComponent")
            .applyingFilter("CIColorClamp", parameters: [
                "inputMinComponents": CIVector(x: 0.02, y: 0.02, z: 0.02, w: 1),
                "inputMaxComponents": CIVector(x: 1, y: 1, z: 1, w: 1),
            ])
        // CIDivideBlendMode: 배경 ÷ 입력
        let tint = brightest.applyingFilter("CIDivideBlendMode", parameters: [kCIInputBackgroundImageKey: halo])
            .applyingFilter("CIColorClamp")
            .settingAlphaOne(in: wext)
        let peaks = multiply(multiply(core, isolated), tint).clampedToExtent()

        // 3) 방향마다 길이 L, L/2, L/4 … 를 겹쳐 끝으로 갈수록 가늘어지는 빛줄기. 세기는 광원 크기(짧은 변 비율)에 비례.
        let gain = 120.0
        let weights: [Double] = steps >= 4 ? [0.35, 0.3, 0.2, 0.15] : [0.4, 0.35, 0.25]
        var streaks: CIImage?
        for angle in r.starLineAngles {
            let theta = angle * .pi / 180
            for (i, w) in weights.enumerated() {
                let l = length / pow(2, Double(i))
                guard l >= 1 else { continue }
                let k = gain * w * 2 * l / Double(short)
                let line = peaks.applyingFilter("CIMotionBlur", parameters: [kCIInputRadiusKey: l, kCIInputAngleKey: theta])
                    .cropped(to: wext)
                    .applyingFilter("CIColorMatrix", parameters: opaque([k, k, k], bias: 0))
                streaks = streaks.map {
                    line.applyingFilter("CIAdditionCompositing", parameters: [kCIInputBackgroundImageKey: $0]).settingAlphaOne(in: wext)
                } ?? line
            }
        }
        guard var light = streaks?.applyingFilter("CIColorClamp") else { return input }
        if s < 1 {
            light = light.clampedToExtent().transformed(by: CGAffineTransform(scaleX: 1 / s, y: 1 / s))
        }
        light = light.cropped(to: ext)
        return light.applyingFilter("CIScreenBlendMode", parameters: [kCIInputBackgroundImageKey: input]).cropped(to: ext)
    }

    // MARK: 필름

    private static let cubeCache = NSCache<NSString, NSData>()

    static func cubeData(for r: FilterRecipe) -> Data {
        let key = "\(r.contrast)-\(r.highlightRolloff)-\(r.curves.hashValue)-\(r.filmSaturation)-\(r.shadowTint)-\(r.highlightTint)" as NSString
        if let cached = cubeCache.object(forKey: key) { return cached as Data }
        let floats = ColorCubeBuilder.build(contrast: r.contrast, highlightRolloff: r.highlightRolloff,
                                            curves: r.curves, saturation: r.filmSaturation,
                                            shadowTint: r.shadowTint, highlightTint: r.highlightTint)
        let data = floats.withUnsafeBufferPointer { Data(buffer: $0) }
        cubeCache.setObject(data as NSData, forKey: key)
        return data
    }

    static func applyFilm(_ input: CIImage, _ r: FilterRecipe, extent ext: CGRect, reduced: Bool, preview: Bool) -> CIImage {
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

        // 그레인: 난수 평면을 그레인 크기만큼 확대해 소프트 라이트로 합성
        if r.grainAmount > 0.001, let noise = grainNoise(r, extent: ext, preview: preview) {
            let a = r.grainAmount
            let c = r.grainChroma
            let grain = noise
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

    /// 그레인 크기로 늘린 난수 평면(ext를 덮는다).
    /// - 프리뷰: `CIRandomGenerator`를 시드에서 정한 위치부터. 가볍지만 512칸마다 같은 무늬가 되풀이된다.
    /// - 결과 사진: 시드에서 만든 난수(`GrainNoise`)로 사진 전체를 덮어 되풀이되지 않게 한다.
    private static func grainNoise(_ r: FilterRecipe, extent ext: CGRect, preview: Bool) -> CIImage? {
        let size = CGFloat(max(1, r.grainSizePx))
        let scale = CGAffineTransform(scaleX: size, y: size)
        if preview {
            return CIFilter(name: "CIRandomGenerator")?.outputImage?
                .transformed(by: CGAffineTransform(translationX: -CGFloat(r.grainOffset.x), y: -CGFloat(r.grainOffset.y))
                    .concatenating(scale))
        }
        let w = GrainNoise.cells(covering: Double(ext.width), grainSize: Double(size))
        let h = GrainNoise.cells(covering: Double(ext.height), grainSize: Double(size))
        guard w > 0, h > 0 else { return nil }
        // 색이 아니라 수치이므로 색공간을 지정하지 않는다(CIRandomGenerator와 같이 값 그대로 쓴다).
        return CIImage(bitmapData: GrainNoise.rgba(width: w, height: h, seed: r.grainSeed), bytesPerRow: w * 4,
                       size: CGSize(width: w, height: h), format: .RGBA8, colorSpace: nil)
            .transformed(by: CGAffineTransform(translationX: -1, y: -1).concatenating(scale)
                .concatenating(CGAffineTransform(translationX: ext.minX, y: ext.minY)))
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

/// 주변 감광 곡선 2^(−EV·t²)(t: 0–1)을 3차 다항식으로 맞춘다(CIColorPolynomial용). 최소제곱.
enum VignetteFit {
    static func coefficients(ev: Double) -> [Double] {
        let n = 33
        var ata = [[Double]](repeating: [Double](repeating: 0, count: 4), count: 4)
        var atb = [Double](repeating: 0, count: 4)
        for i in 0..<n {
            let t = Double(i) / Double(n - 1)
            let y = pow(2, -ev * t * t)
            let row = [1, t, t * t, t * t * t]
            for a in 0..<4 {
                atb[a] += row[a] * y
                for b in 0..<4 { ata[a][b] += row[a] * row[b] }
            }
        }
        // 가우스 소거
        var m = ata
        var v = atb
        for col in 0..<4 {
            let pivot = (col..<4).max { abs(m[$0][col]) < abs(m[$1][col]) } ?? col
            m.swapAt(col, pivot)
            v.swapAt(col, pivot)
            let p = m[col][col]
            guard abs(p) > 1e-12 else { return [1, 0, 0, 0] }
            for r in 0..<4 where r != col {
                let f = m[r][col] / p
                for c in col..<4 { m[r][c] -= f * m[col][c] }
                v[r] -= f * v[col]
            }
        }
        return (0..<4).map { v[$0] / m[$0][$0] }
    }

    static func evaluate(_ c: [Double], _ t: Double) -> Double {
        c[0] + c[1] * t + c[2] * t * t + c[3] * t * t * t
    }
}
