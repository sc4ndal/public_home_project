import Foundation

/// 바디 단계 값(색온도·틴트·대비·채도·하이라이트 롤오프·노출 오프셋). 지금은 `LookPreset.body`로 만들고,
/// 예전 사진 기록(바디를 따로 고르던 때)의 스냅샷을 읽기 위해 형태를 유지한다.
public struct BodyPreset: Codable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var summary: String
    public var temperatureShift: Double
    public var tint: Double
    public var contrast: Double
    public var saturation: Double
    public var highlightRolloff: Double
    public var exposureOffset: Double
}

/// 렌즈를 쓸 수 있는 카메라. 값이 없으면 전면·후면 모두.
public enum LensCamera: String, Codable, Hashable {
    case back, front
}

/// 렌즈 프리셋. 초점거리·조리개 범위는 참고한 실제 렌즈의 사양이고, 감광·주변부 소프트·색수차·글로는
/// 리뷰 측정값이나 광학 특성을 바탕으로 정한 값이다(출처는 Presets.md).
public struct LensPreset: Codable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var summary: String
    /// 값을 가져온 실제 렌즈(예: "Canon FD 50mm f/1.4 S.S.C. (1973)")
    public var reference: String?
    /// 35mm 환산 초점거리(mm)
    public var focalLength: Double
    /// 최대 개방 f값
    public var maxAperture: Double
    /// 최소 조리개 f값(가장 조인 값). 없으면 f/16. 고정 조리개면 maxAperture와 같다.
    public var minAperture: Double?
    /// 최대 개방에서 모서리 주변 감광(EV)
    public var vignetteEV: Double?
    /// 2스톱 이상 조였을 때 남는 모서리 감광(EV). 렌즈 설계상 남는 자연 감광.
    public var vignetteEVStopped: Double?
    /// 개방에서 모서리가 무른 정도(0–1). 조이면 줄어든다.
    public var edgeSoftness: Double
    /// 배율 색수차(짧은 변 대비 채널 어긋남)
    public var chromaticAberration: Double
    /// 개방에서 구면수차로 생기는 빛 번짐(글로, 0–1). 조이면 빠르게 줄어든다.
    public var glow: Double?
    /// 전용 카메라(없으면 둘 다). 예전에 저장한 사진 기록에는 이 값이 없다.
    public var camera: LensCamera?
    // 예전(0.2.x) 사진 기록을 읽기 위한 값. 지금 카탈로그에는 없다.
    public var vignetteIntensity: Double?
    public var vignetteRadius: Double?
    public var apertureBlur: Double?

    /// 이 렌즈를 지금 카메라(전면이면 true)에서 고를 수 있는지
    public func fits(front: Bool) -> Bool {
        guard let camera else { return true }
        return camera == (front ? .front : .back)
    }

    /// 가장 조인 f값
    public var minF: Double { max(maxAperture, minAperture ?? 16) }

    /// 조리개가 고정된 렌즈(일회용 카메라 등)
    public var fixedAperture: Bool { minF - maxAperture < 0.01 }

    /// 최대 개방에서 몇 스톱 조였는지(0 이상)
    public func stopsDown(_ f: Double) -> Double {
        guard f.isFinite, f > 0, maxAperture > 0 else { return 0 }
        return max(0, 2 * log2(f / maxAperture))
    }

    /// 지금 f값에서 모서리 감광(EV). 개방에서 2스톱 조일 때까지 직선으로 줄고 그 뒤로는 남는 감광만 있다.
    public func cornerFalloffEV(at f: Double) -> Double {
        let open = vignetteEV ?? (vignetteIntensity ?? 0) * 1.5
        let stopped = min(open, vignetteEVStopped ?? open * 0.3)
        let t = min(1, stopsDown(f) / 2)
        return open + (stopped - open) * t
    }
}

/// 채널별 톤 커브. 각 점은 `[x, y]` (0–1).
public struct RGBCurves: Codable, Hashable {
    public var r: [[Double]]
    public var g: [[Double]]
    public var b: [[Double]]

    public static let identity = RGBCurves(r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]])
}

/// 필름 단계 값: 필름 ISO·톤 커브·채도·그레인·할레이션·암부/하이라이트 색 이동. 지금은 `LookPreset.film`으로 만든다.
public struct FilmPreset: Codable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var summary: String
    public var iso: Double
    public var curves: RGBCurves
    public var saturation: Double
    public var grainSize: Double
    public var grainIntensity: Double
    public var grainChroma: Double
    public var halation: Double
    public var shadowTint: [Double]
    public var highlightTint: [Double]
    /// 값을 가져온 실제 필름
    public var reference: String?
    /// 필름이 맞춰진 광원 색온도(K). 주광용 5500, 텅스텐용 3200. 없으면 광원 색 재현을 하지 않는다.
    public var balanceKelvin: Double?
    /// 장면 광원이 balanceKelvin과 다를 때 색이 틀어지는 정도(0–1). 슬라이드는 크고, 인화 때 보정되는 네거티브는 작고, 흑백은 0.
    public var castStrength: Double?
    /// 코닥 Print Grain Index(4×6 인화 기준, 25 미만은 눈에 거의 안 보임)
    public var printGrainIndex: Double?
    /// 확산 RMS 입상도(×1000)
    public var rmsGranularity: Double?
}

/// 필름 룩: 예전의 바디(색온도·틴트·대비·하이라이트·노출)와 필름(톤 커브·채도·입자·번짐·색 이동)을 하나로 합친 프리셋.
/// 필터 순서는 그대로 톤(바디 단계) → 렌즈 → 필름이며, `body`·`film`으로 나눠 파이프라인에 넘긴다.
public struct LookPreset: Codable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var summary: String
    // 톤(바디 단계)
    public var temperatureShift: Double
    public var tint: Double
    public var contrast: Double
    public var highlightRolloff: Double
    public var exposureOffset: Double
    // 필름 단계
    public var iso: Double
    public var curves: RGBCurves
    public var saturation: Double
    public var grainSize: Double
    public var grainIntensity: Double
    public var grainChroma: Double
    public var halation: Double
    public var shadowTint: [Double]
    public var highlightTint: [Double]
    // 실제 필름 데이터
    public var reference: String?
    public var balanceKelvin: Double?
    public var castStrength: Double?
    public var printGrainIndex: Double?
    public var rmsGranularity: Double?

    /// 바디 단계 값. 채도는 필름 단계 한 곳에서만 다루므로 1.
    public var body: BodyPreset {
        BodyPreset(id: id, name: name, summary: summary, temperatureShift: temperatureShift, tint: tint,
                   contrast: contrast, saturation: 1, highlightRolloff: highlightRolloff, exposureOffset: exposureOffset)
    }

    public var film: FilmPreset {
        FilmPreset(id: id, name: name, summary: summary, iso: iso, curves: curves, saturation: saturation,
                   grainSize: grainSize, grainIntensity: grainIntensity, grainChroma: grainChroma,
                   halation: halation, shadowTint: shadowTint, highlightTint: highlightTint,
                   reference: reference, balanceKelvin: balanceKelvin, castStrength: castStrength,
                   printGrainIndex: printGrainIndex, rmsGranularity: rmsGranularity)
    }
}

public struct Catalog: Codable, Hashable {
    public var version: Int
    public var lenses: [LensPreset]
    public var looks: [LookPreset]

    public func lens(_ id: String) -> LensPreset? { lenses.first { $0.id == id } }
    public func look(_ id: String) -> LookPreset? { looks.first { $0.id == id } }

    /// 지금 카메라에서 고를 수 있는 렌즈(카탈로그 순서)
    public func lenses(front: Bool) -> [LensPreset] { lenses.filter { $0.fits(front: front) } }

    /// 0.2.x까지 쓰던 렌즈 id → 실제 렌즈 데이터로 바꾼 지금 id. 저장된 선택을 옮길 때 쓴다.
    public static let legacyLensIDs: [String: String] = [
        "lens_w28": "lens_gr28", "lens_s35": "lens_xa35", "lens_n50": "lens_fd50",
        "lens_p85": "lens_j85", "lens_sp32": "lens_xa35",
    ]

    /// 0.2.x까지 쓰던 필름 룩 id → 성격이 가장 비슷한 지금 id
    public static let legacyLookIDs: [String: String] = [
        "film_bomnal": "film_natural160", "film_noeul": "film_gold200", "film_sup": "film_natural160",
        "film_baraen": "film_natural400", "film_ilhoe": "film_daily400", "film_bada": "film_natural400",
        "film_dosi": "film_natural160", "film_gyeoul": "film_slide50", "film_pureunbam": "film_tungsten800",
        "film_yagyeong": "film_natural800", "film_eunbit": "film_bwfine400", "film_angae": "film_bw400",
    ]

    /// 저장된 렌즈 id를 지금 카탈로그의 렌즈로 바꾼다(예전 id면 옮긴다).
    public func resolveLens(_ id: String) -> LensPreset? {
        lens(id) ?? Catalog.legacyLensIDs[id].flatMap { lens($0) }
    }

    /// 저장된 필름 룩 id를 지금 카탈로그의 룩으로 바꾼다(예전 id면 옮긴다).
    public func resolveLook(_ id: String) -> LookPreset? {
        look(id) ?? Catalog.legacyLookIDs[id].flatMap { look($0) }
    }

    /// 카메라별 기본 렌즈: 전면은 전면 전용 렌즈(셀카 인물)가 있으면 그것, 그 밖에는 고를 수 있는 첫 렌즈
    public func defaultLens(front: Bool) -> LensPreset? {
        if front, let dedicated = lenses.first(where: { $0.camera == .front }) { return dedicated }
        return lenses(front: front).first
    }
}

/// Presets.md의 허용 범위. 문서와 같은 값을 유지해야 한다.
public enum PresetRanges {
    public static let temperatureShift: ClosedRange<Double> = -1500...1500
    public static let tint: ClosedRange<Double> = -30...30
    public static let contrast: ClosedRange<Double> = 0.7...1.4
    public static let highlightRolloff: ClosedRange<Double> = 0...1
    public static let exposureOffset: ClosedRange<Double> = -1...1

    public static let focalLength: ClosedRange<Double> = 13...200
    public static let maxAperture: ClosedRange<Double> = 1.0...16
    public static let minAperture: ClosedRange<Double> = 1.0...32
    public static let vignetteEV: ClosedRange<Double> = 0...3
    public static let edgeSoftness: ClosedRange<Double> = 0...1
    public static let chromaticAberration: ClosedRange<Double> = 0...0.004
    public static let glow: ClosedRange<Double> = 0...1

    public static let filmISO: ClosedRange<Double> = 50...1600
    public static let curvePointCount: ClosedRange<Int> = 2...8
    public static let filmSaturation: ClosedRange<Double> = 0...1.6
    public static let grainSize: ClosedRange<Double> = 0.0003...0.004
    public static let grainIntensity: ClosedRange<Double> = 0...1
    public static let grainChroma: ClosedRange<Double> = 0...1
    public static let halation: ClosedRange<Double> = 0...1
    public static let tintChannel: ClosedRange<Double> = -0.08...0.08
    public static let balanceKelvin: ClosedRange<Double> = 2500...7500
    public static let castStrength: ClosedRange<Double> = 0...1
    public static let printGrainIndex: ClosedRange<Double> = 20...70
    public static let rmsGranularity: ClosedRange<Double> = 4...30
}

public struct CatalogIssue: Error, CustomStringConvertible, Equatable {
    public let presetID: String
    public let field: String
    public let message: String
    public var description: String { "\(presetID).\(field): \(message)" }
}

public enum CatalogError: Error, Equatable {
    case resourceMissing
    case invalid([CatalogIssue])
}

extension Catalog {
    /// 앱에 포함된 기본 카탈로그를 읽고 검증한다.
    public static func bundled() throws -> Catalog {
        guard let url = Bundle.module.url(forResource: "Catalog", withExtension: "json") else {
            throw CatalogError.resourceMissing
        }
        let catalog = try JSONDecoder().decode(Catalog.self, from: Data(contentsOf: url))
        let issues = catalog.validate()
        if !issues.isEmpty { throw CatalogError.invalid(issues) }
        return catalog
    }

    /// 모든 값이 허용 범위 안에 있는지, id가 겹치지 않는지 검사한다.
    public func validate() -> [CatalogIssue] {
        var issues: [CatalogIssue] = []
        func check(_ id: String, _ field: String, _ value: Double, _ range: ClosedRange<Double>) {
            if !value.isFinite || !range.contains(value) {
                issues.append(CatalogIssue(presetID: id, field: field, message: "\(value) 가 허용 범위 \(range) 밖"))
            }
        }
        var seen = Set<String>()
        func unique(_ id: String) {
            if !seen.insert(id).inserted {
                issues.append(CatalogIssue(presetID: id, field: "id", message: "중복된 id"))
            }
        }
        for l in lenses {
            unique(l.id)
            check(l.id, "focalLength", l.focalLength, PresetRanges.focalLength)
            check(l.id, "maxAperture", l.maxAperture, PresetRanges.maxAperture)
            if let v = l.minAperture {
                check(l.id, "minAperture", v, PresetRanges.minAperture)
                if v < l.maxAperture {
                    issues.append(CatalogIssue(presetID: l.id, field: "minAperture", message: "최대 개방보다 밝음"))
                }
            }
            if let v = l.vignetteEV { check(l.id, "vignetteEV", v, PresetRanges.vignetteEV) }
            if let v = l.vignetteEVStopped {
                check(l.id, "vignetteEVStopped", v, PresetRanges.vignetteEV)
                if let open = l.vignetteEV, v > open {
                    issues.append(CatalogIssue(presetID: l.id, field: "vignetteEVStopped", message: "조였을 때 감광이 개방보다 큼"))
                }
            }
            check(l.id, "edgeSoftness", l.edgeSoftness, PresetRanges.edgeSoftness)
            check(l.id, "chromaticAberration", l.chromaticAberration, PresetRanges.chromaticAberration)
            if let v = l.glow { check(l.id, "glow", v, PresetRanges.glow) }
        }
        for f in looks {
            unique(f.id)
            check(f.id, "temperatureShift", f.temperatureShift, PresetRanges.temperatureShift)
            check(f.id, "tint", f.tint, PresetRanges.tint)
            check(f.id, "contrast", f.contrast, PresetRanges.contrast)
            check(f.id, "highlightRolloff", f.highlightRolloff, PresetRanges.highlightRolloff)
            check(f.id, "exposureOffset", f.exposureOffset, PresetRanges.exposureOffset)
            check(f.id, "iso", f.iso, PresetRanges.filmISO)
            check(f.id, "saturation", f.saturation, PresetRanges.filmSaturation)
            check(f.id, "grainSize", f.grainSize, PresetRanges.grainSize)
            check(f.id, "grainIntensity", f.grainIntensity, PresetRanges.grainIntensity)
            check(f.id, "grainChroma", f.grainChroma, PresetRanges.grainChroma)
            check(f.id, "halation", f.halation, PresetRanges.halation)
            if let v = f.balanceKelvin { check(f.id, "balanceKelvin", v, PresetRanges.balanceKelvin) }
            if let v = f.castStrength { check(f.id, "castStrength", v, PresetRanges.castStrength) }
            if let v = f.printGrainIndex { check(f.id, "printGrainIndex", v, PresetRanges.printGrainIndex) }
            if let v = f.rmsGranularity { check(f.id, "rmsGranularity", v, PresetRanges.rmsGranularity) }
            for (field, tint) in [("shadowTint", f.shadowTint), ("highlightTint", f.highlightTint)] {
                if tint.count != 3 {
                    issues.append(CatalogIssue(presetID: f.id, field: field, message: "값이 3개가 아님"))
                } else {
                    for v in tint { check(f.id, field, v, PresetRanges.tintChannel) }
                }
            }
            for (field, curve) in [("curves.r", f.curves.r), ("curves.g", f.curves.g), ("curves.b", f.curves.b)] {
                if let message = ToneCurve.validationMessage(curve) {
                    issues.append(CatalogIssue(presetID: f.id, field: field, message: message))
                }
            }
        }
        if looks.isEmpty {
            issues.append(CatalogIssue(presetID: "catalog", field: "count", message: "필름 룩이 1개 이상이어야 함"))
        }
        if lenses(front: false).isEmpty || lenses(front: true).isEmpty {
            issues.append(CatalogIssue(presetID: "catalog", field: "camera", message: "전면·후면 카메라 각각 고를 수 있는 렌즈가 1개 이상이어야 함"))
        }
        return issues
    }
}
