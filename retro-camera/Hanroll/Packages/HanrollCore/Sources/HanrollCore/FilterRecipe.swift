import Foundation

/// 결정적 난수(SplitMix64). 같은 시드면 항상 같은 수열.
public struct SplitMix64 {
    private var state: UInt64
    public init(seed: UInt64) { state = seed }
    public mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
    /// 0..<1
    public mutating func nextUnit() -> Double { Double(next() >> 11) / Double(1 << 53) }
}

/// 셔터 시점에 고정하는 촬영 설정(불변). 결과 처리와 앨범 메타데이터에 그대로 쓴다.
public struct CaptureSnapshot: Codable, Equatable {
    public var body: BodyPreset
    public var lens: LensPreset
    public var film: FilmPreset
    public var aspect: AspectRatio
    public var mode: ExposureMode
    /// 사진에 실제로 적용된 센서 값(캡처 결과 메타데이터가 있으면 그 값으로 갱신)
    public var sensorISO: Double
    public var shutter: Double
    public var bias: Double
    public var virtualAperture: Double
    public var renderEV: Double
    public var frontCamera: Bool
    public var grainSeed: UInt64
    /// 실제 심도 데이터 없이 근사 블러를 썼는지
    public var approximateBlur: Bool
    public var zoomKind: String
    public var effectiveFocalLength: Double

    public init(body: BodyPreset, lens: LensPreset, film: FilmPreset, aspect: AspectRatio, mode: ExposureMode,
                sensorISO: Double, shutter: Double, bias: Double, virtualAperture: Double, renderEV: Double,
                frontCamera: Bool, grainSeed: UInt64, approximateBlur: Bool = true,
                zoomKind: String, effectiveFocalLength: Double) {
        self.body = body
        self.lens = lens
        self.film = film
        self.aspect = aspect
        self.mode = mode
        self.sensorISO = sensorISO
        self.shutter = shutter
        self.bias = bias
        self.virtualAperture = virtualAperture
        self.renderEV = renderEV
        self.frontCamera = frontCamera
        self.grainSeed = grainSeed
        self.approximateBlur = approximateBlur
        self.zoomKind = zoomKind
        self.effectiveFocalLength = effectiveFocalLength
    }
}

/// 바디·렌즈·필름과 노출 결과를 합성해 실제 픽셀 단위 값으로 만든 필터 레시피.
/// 합성 규칙은 Presets.md 3절과 같다.
public struct FilterRecipe: Equatable {
    // 바디
    public var exposureEV: Double
    public var temperatureShift: Double
    public var tint: Double
    public var contrast: Double
    public var bodySaturation: Double
    public var highlightRolloff: Double
    // 렌즈
    public var edgeBlurRadiusPx: Double
    public var chromaticAberrationPx: Double
    public var vignetteIntensity: Double
    /// 대각선 절반 기준 비율
    public var vignetteRadius: Double
    // 필름
    public var filmSaturation: Double
    public var curves: RGBCurves
    public var shadowTint: [Double]
    public var highlightTint: [Double]
    public var halationStrength: Double
    public var halationRadiusPx: Double
    public var grainSizePx: Double
    public var grainAmount: Double
    public var grainChroma: Double
    public var grainOffset: Point2
    /// 크기 계산 기준이 된 짧은 변(픽셀)
    public var shortSidePx: Double

    public static func compose(body: BodyPreset, lens: LensPreset, film: FilmPreset,
                               virtualAperture: Double, renderEV: Double,
                               shortSidePx: Double, seed: UInt64) -> FilterRecipe {
        let short = shortSidePx.isFinite && shortSidePx > 1 ? shortSidePx : 1
        let isoStops = log2(min(max(film.iso, PresetRanges.filmISO.lowerBound), PresetRanges.filmISO.upperBound) / 400)
        let f = virtualAperture.isFinite && virtualAperture > 0 ? virtualAperture : lens.maxAperture
        let a = clamp(lens.maxAperture / f, 0, 1)

        var rng = SplitMix64(seed: seed)
        // CIRandomGenerator 평면에서 잘라 쓸 위치. 0–4096 범위 정수 오프셋.
        let ox = (rng.nextUnit() * 4096).rounded(.down)
        let oy = (rng.nextUnit() * 4096).rounded(.down)

        return FilterRecipe(
            exposureEV: clamp(body.exposureOffset + (renderEV.isFinite ? renderEV : 0), -4, 4),
            temperatureShift: body.temperatureShift,
            tint: body.tint,
            contrast: body.contrast,
            bodySaturation: clamp(body.saturation, 0, 2),
            highlightRolloff: clamp(body.highlightRolloff, 0, 1),
            edgeBlurRadiusPx: (lens.edgeSoftness * 0.004 + lens.apertureBlur * 0.006 * a) * short,
            chromaticAberrationPx: lens.chromaticAberration * short,
            vignetteIntensity: clamp(lens.vignetteIntensity * (0.4 + 0.6 * a), 0, 1),
            vignetteRadius: lens.vignetteRadius,
            filmSaturation: clamp(film.saturation * (1 - 0.06 * max(0, isoStops)), 0, 2),
            curves: film.curves,
            shadowTint: film.shadowTint,
            highlightTint: film.highlightTint,
            halationStrength: clamp(film.halation, 0, 1),
            halationRadiusPx: 0.01 * short,
            grainSizePx: max(1, film.grainSize * pow(2, 0.35 * isoStops) * short),
            grainAmount: clamp(film.grainIntensity * pow(2, 0.5 * isoStops), 0, 1),
            grainChroma: clamp(film.grainChroma * (1 + 0.15 * max(0, isoStops)), 0, 1),
            grainOffset: Point2(ox, oy),
            shortSidePx: short
        )
    }

    public static func compose(snapshot s: CaptureSnapshot, shortSidePx: Double) -> FilterRecipe {
        compose(body: s.body, lens: s.lens, film: s.film, virtualAperture: s.virtualAperture,
                renderEV: s.renderEV, shortSidePx: shortSidePx, seed: s.grainSeed)
    }

    /// 상대 크기(짧은 변 비율) — 프리뷰와 결과 비교용
    public var relativeGrainSize: Double { grainSizePx / shortSidePx }
    public var relativeEdgeBlur: Double { edgeBlurRadiusPx / shortSidePx }

    private static func clamp(_ x: Double, _ lo: Double, _ hi: Double) -> Double {
        guard x.isFinite else { return lo }
        return min(max(x, lo), hi)
    }
}
