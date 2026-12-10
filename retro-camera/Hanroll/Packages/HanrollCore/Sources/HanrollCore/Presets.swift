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

/// 렌즈 프리셋: 초점거리(35mm 환산)·가상 최대 조리개·비네팅·주변부 소프트·색수차·가상 f 연동 블러.
public struct LensPreset: Codable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var summary: String
    public var focalLength: Double
    public var maxAperture: Double
    public var vignetteIntensity: Double
    public var vignetteRadius: Double
    public var edgeSoftness: Double
    public var chromaticAberration: Double
    public var apertureBlur: Double
    /// 전용 카메라(없으면 둘 다). 예전에 저장한 사진 기록에는 이 값이 없다.
    public var camera: LensCamera?

    /// 이 렌즈를 지금 카메라(전면이면 true)에서 고를 수 있는지
    public func fits(front: Bool) -> Bool {
        guard let camera else { return true }
        return camera == (front ? .front : .back)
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

    /// 바디 단계 값. 채도는 필름 단계 한 곳에서만 다루므로 1.
    public var body: BodyPreset {
        BodyPreset(id: id, name: name, summary: summary, temperatureShift: temperatureShift, tint: tint,
                   contrast: contrast, saturation: 1, highlightRolloff: highlightRolloff, exposureOffset: exposureOffset)
    }

    public var film: FilmPreset {
        FilmPreset(id: id, name: name, summary: summary, iso: iso, curves: curves, saturation: saturation,
                   grainSize: grainSize, grainIntensity: grainIntensity, grainChroma: grainChroma,
                   halation: halation, shadowTint: shadowTint, highlightTint: highlightTint)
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
    public static let maxAperture: ClosedRange<Double> = 1.2...5.6
    public static let vignetteIntensity: ClosedRange<Double> = 0...1
    public static let vignetteRadius: ClosedRange<Double> = 0.5...1.5
    public static let edgeSoftness: ClosedRange<Double> = 0...1
    public static let chromaticAberration: ClosedRange<Double> = 0...0.004
    public static let apertureBlur: ClosedRange<Double> = 0...1

    public static let filmISO: ClosedRange<Double> = 50...1600
    public static let curvePointCount: ClosedRange<Int> = 2...8
    public static let filmSaturation: ClosedRange<Double> = 0...1.6
    public static let grainSize: ClosedRange<Double> = 0.0003...0.004
    public static let grainIntensity: ClosedRange<Double> = 0...1
    public static let grainChroma: ClosedRange<Double> = 0...1
    public static let halation: ClosedRange<Double> = 0...1
    public static let tintChannel: ClosedRange<Double> = -0.08...0.08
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
            check(l.id, "vignetteIntensity", l.vignetteIntensity, PresetRanges.vignetteIntensity)
            check(l.id, "vignetteRadius", l.vignetteRadius, PresetRanges.vignetteRadius)
            check(l.id, "edgeSoftness", l.edgeSoftness, PresetRanges.edgeSoftness)
            check(l.id, "chromaticAberration", l.chromaticAberration, PresetRanges.chromaticAberration)
            check(l.id, "apertureBlur", l.apertureBlur, PresetRanges.apertureBlur)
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
