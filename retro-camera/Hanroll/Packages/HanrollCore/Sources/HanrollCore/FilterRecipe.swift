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
/// 0.3.0에서 추가한 값(렌즈 필터·광원 색온도·초점 정보·심도 결과)은 예전 기록에 없으므로 옵셔널이다.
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
    /// 렌즈 앞 필터(스타 등)
    public var lensFilter: LensFilter?
    /// 셔터 시점에 카메라가 잰 장면 광원 색온도(K)
    public var sceneKelvin: Double?
    /// 셔터 시점의 렌즈 초점 위치(0 = 가장 가까이, 1 = 가장 멀리)
    public var lensPosition: Double?
    /// 수동 초점 다이얼을 쓰고 있었는지. 아니면 초점은 피사체에 있다고 본다.
    public var manualFocus: Bool?
    /// 카메라의 최소 초점 거리(mm)
    public var minimumFocusMM: Double?
    /// 결과 처리에서 실제로 적용한 심도 계획(피사체를 찾지 못했으면 nil)
    public var depthOfField: DepthOfField.Plan?
    /// 렌즈 앞 ND 필터
    public var ndFilter: NDFilter?
    /// 장노출로 평균한 프레임 수(한 장으로 찍었으면 nil). 이때 shutter는 프레임을 모은 전체 시간이다.
    public var stackedFrames: Int?
    /// 장노출에서 센서가 프레임마다 쓴 셔터(초)
    public var frameShutter: Double?
    /// 사진에 찍은 날짜 글자(날짜 각인을 켰을 때)
    public var dateStamp: String?
    /// 흑백 색 필터(흑백 필름에서만 적용)
    public var bwFilter: BWFilter?
    /// 증감 현상(스톱, + 푸시 / − 풀)
    public var pushPull: Int?
    /// 두 번 찍어 만든 컷(다중 노출·하프 프레임)
    public var composite: FrameComposite?
    /// 벌브로 누르고 있던 시간(초)
    public var bulbSeconds: Double?
    /// 셀프 타이머(초)
    public var selfTimer: Int?
    /// 수동(custom) 노출로 찍을 때 기기에 보낸 셔터(초)·ISO. 사진에 기록된 값과 비교해 보여 준다.
    public var requestedShutter: Double?
    public var requestedISO: Double?

    public init(body: BodyPreset, lens: LensPreset, film: FilmPreset, aspect: AspectRatio, mode: ExposureMode,
                sensorISO: Double, shutter: Double, bias: Double, virtualAperture: Double, renderEV: Double,
                frontCamera: Bool, grainSeed: UInt64, approximateBlur: Bool = true,
                zoomKind: String, effectiveFocalLength: Double,
                lensFilter: LensFilter? = nil, sceneKelvin: Double? = nil, lensPosition: Double? = nil,
                manualFocus: Bool? = nil, minimumFocusMM: Double? = nil, depthOfField: DepthOfField.Plan? = nil,
                ndFilter: NDFilter? = nil, stackedFrames: Int? = nil, frameShutter: Double? = nil,
                dateStamp: String? = nil, bwFilter: BWFilter? = nil, pushPull: Int? = nil,
                composite: FrameComposite? = nil, bulbSeconds: Double? = nil, selfTimer: Int? = nil,
                requestedShutter: Double? = nil, requestedISO: Double? = nil) {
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
        self.lensFilter = lensFilter
        self.sceneKelvin = sceneKelvin
        self.lensPosition = lensPosition
        self.manualFocus = manualFocus
        self.minimumFocusMM = minimumFocusMM
        self.depthOfField = depthOfField
        self.ndFilter = ndFilter
        self.stackedFrames = stackedFrames
        self.frameShutter = frameShutter
        self.dateStamp = dateStamp
        self.bwFilter = bwFilter
        self.pushPull = pushPull
        self.composite = composite
        self.bulbSeconds = bulbSeconds
        self.selfTimer = selfTimer
        self.requestedShutter = requestedShutter
        self.requestedISO = requestedISO
    }
}

/// 실제 필름 데이터를 효과 값으로 바꾸는 규칙. 카탈로그 생성 스크립트와 테스트가 같은 식을 쓴다.
public enum FilmData {
    /// 코닥 Print Grain Index → 그레인 세기. PGI 25(눈에 보이기 시작하는 값)에서 0.15, 1 오를 때마다 0.011.
    public static func grainIntensity(printGrainIndex pgi: Double) -> Double {
        clamp(0.15 + (pgi - 25) * 0.011, 0.05, 1)
    }

    /// 확산 RMS 입상도 → 그레인 세기. RMS 17(트라이엑스 400)에서 0.5.
    public static func grainIntensity(rmsGranularity rms: Double) -> Double {
        clamp(0.5 * rms / 17, 0.05, 1)
    }

    /// 그레인 세기 → 입자 크기(짧은 변 비율). 거친 필름일수록 입자도 크다.
    public static func grainSize(intensity a: Double) -> Double {
        0.0004 + 0.0004 * (a / 0.5)
    }

    /// 장면 광원과 필름이 맞춰진 광원의 차이로 생기는 색 틀어짐(mired). 양수면 따뜻하게(주광 필름 + 텅스텐 조명).
    /// 폰 카메라는 자동 화이트밸런스로 광원 색을 지우므로, 필름이었다면 남았을 색을 되돌린다.
    public static func castMired(sceneKelvin: Double?, balanceKelvin: Double?, strength: Double?) -> Double {
        guard let scene = sceneKelvin, let balance = balanceKelvin, let s = strength,
              scene.isFinite, balance.isFinite, s.isFinite, balance > 0, s > 0 else { return 0 }
        let k = min(max(scene, 2000), 12000)
        return clamp((1e6 / k - 1e6 / balance) * min(s, 1), -100, 100)
    }

    static func clamp(_ x: Double, _ lo: Double, _ hi: Double) -> Double {
        guard x.isFinite else { return lo }
        return min(max(x, lo), hi)
    }
}

/// 바디·렌즈·필름과 노출 결과를 합성해 실제 픽셀 단위 값으로 만든 필터 레시피.
/// 합성 규칙은 Presets.md 3절과 같다. 심도(배경 흐림)는 피사체 분리 결과가 필요해서 레시피 밖에서 정한다.
public struct FilterRecipe: Equatable {
    // 바디
    public var exposureEV: Double
    public var temperatureShift: Double
    public var tint: Double
    public var contrast: Double
    public var bodySaturation: Double
    public var highlightRolloff: Double
    /// 장면 광원 색이 필름에 남는 몫(mired, 양수 = 따뜻하게)
    public var illuminantCastMired: Double
    // 렌즈
    public var edgeBlurRadiusPx: Double
    public var chromaticAberrationPx: Double
    /// 모서리 감광(EV). 가운데는 0, 대각선 끝에서 이 값.
    public var vignetteEV: Double
    /// 구면수차 글로: 빛의 이 비율이 번진 상으로 간다.
    public var glowAmount: Double
    public var glowRadiusPx: Double
    /// 스타 필터 빛줄기 직선 방향(도). 비어 있으면 필터 없음.
    public var starLineAngles: [Double]
    /// 빛줄기 한쪽 길이(px)
    public var starLengthPx: Double
    /// 흑백 색 필터를 거친 흑백 변환 가중치(선형 R·G·B). nil이면 색 그대로.
    public var monoWeights: [Double]?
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
    /// 프리뷰에서 CIRandomGenerator 무늬를 잘라 쓸 위치
    public var grainOffset: Point2
    /// 결과 사진의 입자 난수 시드(GrainNoise)
    public var grainSeed: UInt64
    /// 크기 계산 기준이 된 짧은 변(픽셀)
    public var shortSidePx: Double

    public static func compose(body: BodyPreset, lens: LensPreset, film: FilmPreset,
                               virtualAperture: Double, renderEV: Double,
                               shortSidePx: Double, seed: UInt64,
                               lensFilter: LensFilter = .none, sceneKelvin: Double? = nil,
                               bwFilter: BWFilter = .none, filterCompensated: Bool = true,
                               pushPull: Int = 0) -> FilterRecipe {
        let short = shortSidePx.isFinite && shortSidePx > 1 ? shortSidePx : 1
        let f = virtualAperture.isFinite && virtualAperture > 0 ? virtualAperture : lens.maxAperture
        let stops = lens.stopsDown(f)
        // 수차(글로)는 조일수록 빠르게 줄어 2스톱이면 사라지고, 주변부 소프트는 3스톱까지 줄어든다.
        let open2 = max(0, 1 - stops / 2)
        let open3 = max(0.2, 1 - stops / 3)

        var rng = SplitMix64(seed: seed)
        // CIRandomGenerator 평면에서 잘라 쓸 위치. 0–4096 범위 정수 오프셋.
        let ox = (rng.nextUnit() * 4096).rounded(.down)
        let oy = (rng.nextUnit() * 4096).rounded(.down)
        // 증감 현상은 흑백·컬러 모두 대비·입자에 반영한다.
        let push = PushPull.clamped(pushPull)
        // 색 필터는 흑백 필름에서만 뜻이 있다(컬러에 끼우면 색이 크게 틀어지므로 앱에서 막는다).
        let mono: [Double]? = film.isMonochrome && bwFilter != .none
            ? bwFilter.monoWeights(compensated: filterCompensated) : nil

        return FilterRecipe(
            exposureEV: clamp(body.exposureOffset + (renderEV.isFinite ? renderEV : 0), -4, 4),
            temperatureShift: body.temperatureShift,
            tint: body.tint,
            contrast: body.contrast * PushPull.contrastScale(push),
            bodySaturation: clamp(body.saturation, 0, 2),
            highlightRolloff: clamp(body.highlightRolloff * PushPull.rolloffScale(push), 0, 1),
            illuminantCastMired: FilmData.castMired(sceneKelvin: sceneKelvin, balanceKelvin: film.balanceKelvin,
                                                    strength: film.castStrength),
            edgeBlurRadiusPx: clamp(lens.edgeSoftness, 0, 1) * 0.004 * open3 * short,
            chromaticAberrationPx: lens.chromaticAberration * short,
            vignetteEV: clamp(lens.cornerFalloffEV(at: f), 0, 3),
            glowAmount: clamp(0.4 * (lens.glow ?? 0) * open2 * open2, 0, 0.4),
            glowRadiusPx: 0.012 * short,
            starLineAngles: lensFilter.lineAnglesDegrees,
            starLengthPx: 0.09 * short,
            monoWeights: mono,
            filmSaturation: clamp(film.saturation, 0, 2),
            curves: film.curves,
            shadowTint: film.shadowTint,
            highlightTint: film.highlightTint,
            halationStrength: clamp(film.halation, 0, 1),
            halationRadiusPx: 0.01 * short,
            grainSizePx: max(1, film.grainSize * PushPull.grainSizeScale(push) * short),
            grainAmount: clamp(film.grainIntensity * PushPull.grainScale(push), 0, 1),
            grainChroma: clamp(film.grainChroma, 0, 1),
            grainOffset: Point2(ox, oy),
            grainSeed: seed,
            shortSidePx: short
        )
    }

    public static func compose(snapshot s: CaptureSnapshot, shortSidePx: Double) -> FilterRecipe {
        compose(body: s.body, lens: s.lens, film: s.film, virtualAperture: s.virtualAperture,
                renderEV: s.renderEV, shortSidePx: shortSidePx, seed: s.grainSeed,
                lensFilter: s.lensFilter ?? .none, sceneKelvin: s.sceneKelvin,
                bwFilter: s.bwFilter ?? .none, filterCompensated: s.mode != .manual,
                pushPull: s.pushPull ?? 0)
    }

    /// 상대 크기(짧은 변 비율) — 프리뷰와 결과 비교용
    public var relativeGrainSize: Double { grainSizePx / shortSidePx }
    public var relativeEdgeBlur: Double { edgeBlurRadiusPx / shortSidePx }
    public var relativeStarLength: Double { starLengthPx / shortSidePx }

    private static func clamp(_ x: Double, _ lo: Double, _ hi: Double) -> Double {
        guard x.isFinite else { return lo }
        return min(max(x, lo), hi)
    }
}
