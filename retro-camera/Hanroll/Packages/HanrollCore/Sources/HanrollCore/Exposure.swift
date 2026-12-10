import Foundation

/// 기기(또는 가짜 기기)가 보고하는 노출 관련 지원 범위. 값은 하드웨어에서 읽어 채우며 하드코딩하지 않는다.
public struct ExposureCapabilities: Codable, Equatable {
    public var supportsCustom: Bool
    public var supportsContinuousAuto: Bool
    public var supportsBias: Bool
    public var minISO: Double
    public var maxISO: Double
    /// 초 단위 노출 시간 범위
    public var minDuration: Double
    public var maxDuration: Double
    public var minBias: Double
    public var maxBias: Double
    /// 물리 카메라의 고정 조리개(f). 알 수 없으면 nil.
    public var lensAperture: Double?

    public init(supportsCustom: Bool, supportsContinuousAuto: Bool, supportsBias: Bool,
                minISO: Double, maxISO: Double, minDuration: Double, maxDuration: Double,
                minBias: Double, maxBias: Double, lensAperture: Double?) {
        self.supportsCustom = supportsCustom
        self.supportsContinuousAuto = supportsContinuousAuto
        self.supportsBias = supportsBias
        self.minISO = minISO
        self.maxISO = maxISO
        self.minDuration = minDuration
        self.maxDuration = maxDuration
        self.minBias = minBias
        self.maxBias = maxBias
        self.lensAperture = lensAperture
    }

    /// 범위가 뒤집혔거나 유한하지 않으면 해당 기능을 쓸 수 없는 것으로 본다.
    public var isoRangeValid: Bool { minISO.isFinite && maxISO.isFinite && minISO > 0 && minISO <= maxISO }
    public var durationRangeValid: Bool { minDuration.isFinite && maxDuration.isFinite && minDuration > 0 && minDuration <= maxDuration }
    public var biasRangeValid: Bool { minBias.isFinite && maxBias.isFinite && minBias <= maxBias }
    public var customUsable: Bool { supportsCustom && isoRangeValid && durationRangeValid }
}

public enum ExposureMode: String, Codable, CaseIterable {
    case auto
    /// 가상 조리개 우선. 실제 조리개 제어가 아니다.
    case virtualAperturePriority
    case shutterPriority
    case manual
    /// ISO 우선: 센서 ISO를 고정하고 셔터가 측광을 따라간다.
    case isoPriority

    public var label: String {
        switch self {
        case .auto: return "자동"
        case .virtualAperturePriority: return "Av(가상)"
        case .shutterPriority: return "셔터 우선"
        case .manual: return "수동"
        case .isoPriority: return "ISO 우선"
        }
    }

    public var requiresCustom: Bool { self != .auto }

    /// 셔터를 카메라가 정하는지(사용자가 고정하지 않음)
    public var shutterIsAuto: Bool { self == .auto || self == .isoPriority || self == .virtualAperturePriority }
    /// 센서 ISO를 카메라가 정하는지
    public var isoIsAuto: Bool { self == .auto || self == .shutterPriority || self == .virtualAperturePriority }

    /// ISO·셔터를 각각 자동/고정으로 둔 조합에 맞는 모드
    public static func from(shutterAuto: Bool, isoAuto: Bool) -> ExposureMode {
        switch (shutterAuto, isoAuto) {
        case (true, true): return .auto
        case (false, true): return .shutterPriority
        case (true, false): return .isoPriority
        case (false, false): return .manual
        }
    }
}

/// 현재 측광 상태: 기기가 지금 쓰는 노출 시간·ISO와, 측광 목표 대비 오프셋(EV).
public struct MeterReading: Codable, Equatable {
    public var duration: Double
    public var iso: Double
    /// 현재 노출이 측광 목표보다 몇 EV 밝은지(양수 = 밝음). AVCaptureDevice.exposureTargetOffset 과 같은 의미.
    public var targetOffset: Double
    /// 지금 초점 렌즈 위치(0 = 가장 가까이, 1 = 가장 멀리). 심도 계산에 쓴다.
    public var lensPosition: Double?
    /// 자동 화이트밸런스가 추정한 장면 광원 색온도(K). 필름 색온도 재현에 쓴다.
    public var whiteBalanceKelvin: Double?

    public init(duration: Double, iso: Double, targetOffset: Double,
                lensPosition: Double? = nil, whiteBalanceKelvin: Double? = nil) {
        self.duration = duration
        self.iso = iso
        self.targetOffset = targetOffset
        self.lensPosition = lensPosition
        self.whiteBalanceKelvin = whiteBalanceKelvin
    }

    /// 측광 목표 노출량(초×ISO). 유효하지 않으면 nil.
    public var meteredExposureProduct: Double? {
        guard duration.isFinite, iso.isFinite, targetOffset.isFinite, duration > 0, iso > 0 else { return nil }
        return duration * iso * pow(2, -targetOffset)
    }
}

/// 사용자가 화면에서 고른 값.
public struct ExposureSettings: Codable, Equatable {
    public var mode: ExposureMode
    public var bias: Double
    public var virtualAperture: Double
    public var shutter: Double
    public var iso: Double

    public init(mode: ExposureMode = .auto, bias: Double = 0, virtualAperture: Double = 2.8,
                shutter: Double = 1.0 / 125.0, iso: Double = 200) {
        self.mode = mode
        self.bias = bias
        self.virtualAperture = virtualAperture
        self.shutter = shutter
        self.iso = iso
    }
}

public enum LimitFlag: String, Codable, Hashable, CaseIterable {
    case isoMin, isoMax, shutterMin, shutterMax, biasMin, biasMax
    case invalidInput
    /// 센서 범위로 측광 밝기를 맞추지 못해 렌더링(디지털) 보정을 썼음
    case digitalCompensation
}

/// 하드웨어에 넘길 값.
public enum DeviceExposureCommand: Equatable {
    case auto(bias: Double)
    case custom(duration: Double, iso: Double)
}

/// 노출 계산 결과.
public struct ExposurePlan: Equatable {
    public var mode: ExposureMode
    public var device: DeviceExposureCommand
    /// 센서가 아닌 렌더링 단계에서 적용할 밝기(EV). 가상 조리개(M) 또는 디지털 보정.
    public var renderEV: Double
    public var limits: Set<LimitFlag>
    /// 노출계: 현재 설정이 측광 기준보다 몇 EV 밝은지(-3–3으로 제한, nil = 측광 정보 없음)
    public var meterEV: Double?
    /// 측광 기준 밝기와 설정값 차이 중 렌더링 시뮬레이션 몫
    public var simulatedMeterEV: Double
    public var handheldWarning: Bool
    /// 이 모드에서 EV 조절을 쓸 수 있는지
    public var biasEnabled: Bool
    /// 모드를 Auto로 되돌렸다면 그 이유
    public var fallbackReason: String?
}

public enum ExposureMath {
    public static let fallbackReferenceAperture: Double = 1.8
    public static let meterDisplayRange: ClosedRange<Double> = -3...3
    public static let renderEVRange: ClosedRange<Double> = -4...4

    /// 비유한 값을 대체값으로 바꾼다.
    public static func finite(_ x: Double, or fallback: Double) -> Double { x.isFinite ? x : fallback }

    public struct Clamped: Equatable {
        public var value: Double
        public var hitMin: Bool
        public var hitMax: Bool
        public var wasInvalid: Bool
    }

    /// 범위 제한. 비유한 값은 안전한 쪽(최솟값)으로 고정하고 invalid로 표시한다.
    public static func clamp(_ x: Double, _ range: ClosedRange<Double>) -> Clamped {
        guard x.isFinite else { return Clamped(value: range.lowerBound, hitMin: true, hitMax: false, wasInvalid: true) }
        if x < range.lowerBound { return Clamped(value: range.lowerBound, hitMin: true, hitMax: false, wasInvalid: false) }
        if x > range.upperBound { return Clamped(value: range.upperBound, hitMin: false, hitMax: true, wasInvalid: false) }
        return Clamped(value: x, hitMin: false, hitMax: false, wasInvalid: false)
    }

    /// 기준 조리개: 기기 보고값이 유효하면 사용, 아니면 문서화된 상수.
    public static func referenceAperture(_ caps: ExposureCapabilities) -> Double {
        if let f = caps.lensAperture, f.isFinite, f > 0.5, f < 32 { return f }
        return fallbackReferenceAperture
    }

    /// 가상 f값의 밝기 계수 (기준 f / 선택 f)^2. 잘못된 입력은 1.
    public static func apertureBrightnessFactor(reference: Double, selected: Double) -> Double {
        guard reference.isFinite, selected.isFinite, reference > 0, selected > 0 else { return 1 }
        return pow(reference / selected, 2)
    }

    public static func apertureEV(reference: Double, selected: Double) -> Double {
        log2(apertureBrightnessFactor(reference: reference, selected: selected))
    }

    /// 손떨림 한계: 셔터가 1/(35mm 환산 초점거리)초보다 느리면 경고.
    public static func isBelowHandheldLimit(shutter: Double, focalLength35: Double) -> Bool {
        guard shutter.isFinite, shutter > 0 else { return false }
        let focal = focalLength35.isFinite && focalLength35 > 1 ? focalLength35 : 50
        return shutter > 1.0 / focal
    }

    /// 사용 가능한 모드. custom 미지원이면 Auto만.
    public static func availableModes(_ caps: ExposureCapabilities) -> [ExposureMode] {
        caps.customUsable ? ExposureMode.allCases : [.auto]
    }

    /// 선택한 모드를 기기가 지원하지 않을 때만 Auto로 되돌린다.
    public static func resolveMode(_ selected: ExposureMode, caps: ExposureCapabilities) -> (mode: ExposureMode, fallbackReason: String?) {
        if selected.requiresCustom && !caps.customUsable {
            return (.auto, "이 카메라는 수동 노출을 지원하지 않아 자동 노출로 바꿨어요.")
        }
        return (selected, nil)
    }

    /// 화면 노출값을 실제 기기 값으로 변환한다. 하드웨어 범위를 벗어난 값은 넘기지 않는다.
    public static func plan(settings: ExposureSettings,
                            caps: ExposureCapabilities,
                            meter: MeterReading?,
                            focalLength35: Double) -> ExposurePlan {
        let (mode, fallback) = resolveMode(settings.mode, caps: caps)
        var limits = Set<LimitFlag>()
        let refF = referenceAperture(caps)
        let virtualF = finite(settings.virtualAperture, or: refF) > 0 ? finite(settings.virtualAperture, or: refF) : refF
        if !settings.virtualAperture.isFinite || settings.virtualAperture <= 0 { limits.insert(.invalidInput) }

        let biasRange = caps.biasRangeValid ? caps.minBias...caps.maxBias : 0...0
        let isoRange = caps.isoRangeValid ? caps.minISO...caps.maxISO : 1...1
        let durRange = caps.durationRangeValid ? caps.minDuration...caps.maxDuration : 1...1

        func clampBias(_ b: Double) -> Double {
            guard caps.supportsBias, caps.biasRangeValid else {
                if b != 0 { limits.insert(.invalidInput) }
                return 0
            }
            let c = clamp(b, biasRange)
            if c.wasInvalid { limits.insert(.invalidInput) }
            if c.hitMin { limits.insert(.biasMin) }
            if c.hitMax { limits.insert(.biasMax) }
            return c.value
        }
        func clampISO(_ i: Double) -> Double {
            let c = clamp(i, isoRange)
            if c.wasInvalid { limits.insert(.invalidInput) }
            if c.hitMin { limits.insert(.isoMin) }
            if c.hitMax { limits.insert(.isoMax) }
            return c.value
        }
        func clampDuration(_ d: Double) -> Double {
            let c = clamp(d, durRange)
            if c.wasInvalid { limits.insert(.invalidInput) }
            if c.hitMin { limits.insert(.shutterMin) }
            if c.hitMax { limits.insert(.shutterMax) }
            return c.value
        }

        let metered = meter?.meteredExposureProduct

        switch mode {
        case .auto:
            let bias = clampBias(settings.bias)
            return ExposurePlan(mode: .auto, device: .auto(bias: bias), renderEV: 0, limits: limits,
                                meterEV: meter.map { clampMeter(finite($0.targetOffset, or: 0)) },
                                simulatedMeterEV: 0, handheldWarning: false,
                                biasEnabled: caps.supportsBias && caps.biasRangeValid, fallbackReason: fallback)

        case .shutterPriority:
            let bias = clampBias(settings.bias)
            let t = clampDuration(settings.shutter)
            let iso: Double
            var renderEV = 0.0
            if let e = metered {
                let target = e * pow(2, bias)
                let wanted = target / t
                iso = clampISO(wanted)
                renderEV = log2(target / (t * iso))
            } else {
                iso = clampISO(settings.iso)
            }
            renderEV = finite(renderEV, or: 0)
            if abs(renderEV) > 0.01 { limits.insert(.digitalCompensation) }
            let r = clamp(renderEV, renderEVRange).value
            return ExposurePlan(mode: mode, device: .custom(duration: t, iso: iso), renderEV: r, limits: limits,
                                meterEV: metered.map { clampMeter(log2(t * iso / $0) + r) },
                                simulatedMeterEV: r,
                                handheldWarning: isBelowHandheldLimit(shutter: t, focalLength35: focalLength35),
                                biasEnabled: caps.supportsBias && caps.biasRangeValid, fallbackReason: fallback)

        case .virtualAperturePriority:
            // 구현 가정: 실제 카메라처럼 가상 f를 조이면 셔터를 느리게 하고 ISO로 측광 밝기를 유지한다.
            // 센서 노출량(초×ISO)은 측광 목표에 맞추므로 f값 밝기 계수는 다시 곱하지 않는다.
            let bias = clampBias(settings.bias)
            var t: Double
            var iso: Double
            var renderEV = 0.0
            if let e = metered, let base = meter, base.duration > 0 {
                let target = e * pow(2, bias)
                let slowdown = 1 / apertureBrightnessFactor(reference: refF, selected: virtualF)
                t = clampDuration(base.duration * slowdown)
                iso = clampISO(target / t)
                if limits.contains(.isoMin) || limits.contains(.isoMax) {
                    // ISO가 한계면 셔터로 다시 맞춘다
                    limits.remove(.isoMin); limits.remove(.isoMax)
                    limits.remove(.shutterMin); limits.remove(.shutterMax)
                    t = clampDuration(target / iso)
                    iso = clampISO(target / t)
                }
                renderEV = finite(log2(target / (t * iso)), or: 0)
            } else {
                t = clampDuration(settings.shutter)
                iso = clampISO(settings.iso)
            }
            if abs(renderEV) > 0.01 { limits.insert(.digitalCompensation) }
            let r = clamp(renderEV, renderEVRange).value
            return ExposurePlan(mode: mode, device: .custom(duration: t, iso: iso), renderEV: r, limits: limits,
                                meterEV: metered.map { clampMeter(log2(t * iso / $0) + r) },
                                simulatedMeterEV: r,
                                handheldWarning: isBelowHandheldLimit(shutter: t, focalLength35: focalLength35),
                                biasEnabled: caps.supportsBias && caps.biasRangeValid, fallbackReason: fallback)

        case .isoPriority:
            // ISO 고정, 셔터가 측광(+EV 보정)을 따라간다. 셔터 범위를 넘는 몫은 렌더링(디지털) 보정.
            let bias = clampBias(settings.bias)
            let iso = clampISO(settings.iso)
            let t: Double
            var renderEV = 0.0
            if let e = metered {
                let target = e * pow(2, bias)
                t = clampDuration(target / iso)
                renderEV = log2(target / (t * iso))
            } else {
                t = clampDuration(settings.shutter)
            }
            renderEV = finite(renderEV, or: 0)
            if abs(renderEV) > 0.01 { limits.insert(.digitalCompensation) }
            let r = clamp(renderEV, renderEVRange).value
            return ExposurePlan(mode: mode, device: .custom(duration: t, iso: iso), renderEV: r, limits: limits,
                                meterEV: metered.map { clampMeter(log2(t * iso / $0) + r) },
                                simulatedMeterEV: r,
                                handheldWarning: isBelowHandheldLimit(shutter: t, focalLength35: focalLength35),
                                biasEnabled: caps.supportsBias && caps.biasRangeValid, fallbackReason: fallback)

        case .manual:
            // M: 센서 ISO·셔터를 고정하고 EV 조절은 비활성화. 가상 f 변화는 렌더링 밝기로만 반영.
            let t = clampDuration(settings.shutter)
            let iso = clampISO(settings.iso)
            let r = clamp(apertureEV(reference: refF, selected: virtualF), renderEVRange).value
            return ExposurePlan(mode: mode, device: .custom(duration: t, iso: iso), renderEV: r, limits: limits,
                                meterEV: metered.map { clampMeter(log2(t * iso / $0) + r) },
                                simulatedMeterEV: r,
                                handheldWarning: isBelowHandheldLimit(shutter: t, focalLength35: focalLength35),
                                biasEnabled: false, fallbackReason: fallback)
        }
    }

    static func clampMeter(_ ev: Double) -> Double {
        guard ev.isFinite else { return 0 }
        return min(max(ev, meterDisplayRange.lowerBound), meterDisplayRange.upperBound)
    }

    // MARK: 다이얼 단계값

    public static let fullApertureStops: [Double] = [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16]

    /// 렌즈의 가상 최대 조리개보다 밝은 값은 제외.
    public static func apertureStops(lensMaxAperture: Double) -> [Double] {
        fullApertureStops.filter { $0 >= lensMaxAperture - 0.05 }
    }

    /// 1/8000초부터 30초까지의 표준 셔터 단계 중 기기 범위 안의 값.
    public static func shutterStops(caps: ExposureCapabilities) -> [Double] {
        let denominators: [Double] = [8000, 4000, 2000, 1000, 500, 250, 125, 60, 30, 15, 8, 4, 2]
        let longs: [Double] = [1, 2, 4, 8, 15, 30]
        let all = denominators.map { 1 / $0 } + longs
        guard caps.durationRangeValid else { return [] }
        return all.filter { $0 >= caps.minDuration * 0.999 && $0 <= caps.maxDuration * 1.001 }
    }

    /// 1/3 스톱 ISO 단계 중 기기 범위 안의 값.
    public static func isoStops(caps: ExposureCapabilities) -> [Double] {
        guard caps.isoRangeValid else { return [] }
        var out: [Double] = []
        var k = 0
        while true {
            let v = (25 * pow(2, Double(k) / 3)).rounded()
            if v > caps.maxISO * 1.001 { break }
            if v >= caps.minISO * 0.999 { out.append(v) }
            k += 1
            if k > 60 { break }
        }
        return out
    }

    /// 셔터 표시. 0.3초 미만은 1/N(정수 N), 그 이상은 0.1초 단위(정수 초는 소수점 없이).
    public static func shutterLabel(_ t: Double) -> String {
        guard t.isFinite, t > 0 else { return "–" }
        let q = ExposureDial.quantizedShutter(t)
        if q >= ExposureDial.secondsThreshold - 1e-9 {
            if q >= 1, abs(q - q.rounded()) < 1e-6 { return String(format: "%.0f\"", q) }
            return String(format: "%.1f\"", q)
        }
        return "1/\(Int((1 / q).rounded()))"
    }
}

/// 가로 드래그 다이얼의 값 변환. 셔터·ISO·가상 f·EV 모두 1/3스톱 표준값(`StopScale`)에 맞춰 멈춘다.
public enum ExposureDial {
    /// 이 시간(초)부터는 1/N 대신 0.1초 단위로 표시한다.
    public static let secondsThreshold: Double = 0.3

    /// 화면 표시 단위로 맞춘 셔터 시간. 1/4초와 0.3초 사이는 가까운 쪽으로 맞춘다.
    public static func quantizedShutter(_ t: Double) -> Double {
        guard t.isFinite, t > 0 else { return t }
        let lastFraction = 1 / (1 / secondsThreshold).rounded(.up)   // 1/4
        if t >= (lastFraction + secondsThreshold) / 2 {
            return max(secondsThreshold, (t * 10).rounded() / 10)
        }
        return 1 / max(1 / lastFraction, (1 / t).rounded())
    }

    /// 기기 셔터 범위 안의 1/3스톱 셔터 칸. 범위가 잘못되면 nil.
    public static func shutterStops(_ caps: ExposureCapabilities) -> DialStops? {
        guard caps.durationRangeValid else { return nil }
        return DialStops(scale: .shutter, lo: caps.minDuration, hi: caps.maxDuration, exactEnds: false)
    }

    /// 기기 ISO 범위 안의 1/3스톱 ISO 칸. 범위가 잘못되면 nil.
    public static func isoStops(_ caps: ExposureCapabilities) -> DialStops? {
        guard caps.isoRangeValid else { return nil }
        return DialStops(scale: .iso, lo: caps.minISO, hi: caps.maxISO, exactEnds: false)
    }

    /// 렌즈의 최대 개방(maxF)부터 최소 조리개(minF)까지의 가상 f 칸. 최대 개방이 표준값이 아니면(f/1.7) 그 값도 칸으로 넣는다.
    public static func apertureStops(maxF: Double, minF: Double) -> DialStops? {
        guard maxF.isFinite, minF.isFinite, maxF > 0 else { return nil }
        return DialStops(scale: .aperture, lo: maxF, hi: max(minF, maxF), exactEnds: true)
    }

    /// 노출 보정 칸: lo…hi 안의 1/3 EV. 위치 = EV.
    public static func evStops(lo: Double, hi: Double) -> DialStops? {
        guard lo.isFinite, hi.isFinite, lo <= hi else { return nil }
        let first = Int((lo * 3).rounded(.up)), last = Int((hi * 3).rounded(.down))
        guard first <= last else { return nil }
        return DialStops(stops: (first...last).map { k in
            let v = Double(k) / 3
            return DialStops.Stop(value: v, position: v, isExtra: false)
        })
    }

    /// 표준 셔터 값을 기기 범위 안으로(관례 숫자와 실제 값의 작은 차이를 흡수)
    public static func deviceShutter(_ nominal: Double, caps: ExposureCapabilities) -> Double {
        guard caps.durationRangeValid, nominal.isFinite, nominal > 0 else { return nominal }
        return min(max(nominal, caps.minDuration), caps.maxDuration)
    }

    /// 표준 ISO 값을 기기 범위 안으로
    public static func deviceISO(_ nominal: Double, caps: ExposureCapabilities) -> Double {
        guard caps.isoRangeValid, nominal.isFinite, nominal > 0 else { return nominal }
        return min(max(nominal, caps.minISO), caps.maxISO)
    }

    /// 지금 셔터(자동 노출이 고른 값 등)에 가장 가까운 셔터 칸. 고를 수 있는 칸이 없으면 입력 그대로.
    public static func nearestShutter(_ t: Double, caps: ExposureCapabilities) -> Double {
        guard let stops = shutterStops(caps), let i = stops.index(nearestTo: t, scale: .shutter) else { return t }
        return stops.stops[i].value
    }

    /// 지금 ISO에 가장 가까운 ISO 칸
    public static func nearestISO(_ iso: Double, caps: ExposureCapabilities) -> Double {
        guard let stops = isoStops(caps), let i = stops.index(nearestTo: iso, scale: .iso) else { return iso }
        return stops.stops[i].value
    }
}
