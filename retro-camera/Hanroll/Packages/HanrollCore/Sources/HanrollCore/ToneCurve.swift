import Foundation

/// 단조 3차 보간(Fritsch–Carlson) 톤 커브. 점 사이에서 오버슈트가 생기지 않는다.
public struct ToneCurve: Hashable {
    public let xs: [Double]
    public let ys: [Double]
    private let tangents: [Double]

    /// 형식이 잘못되면 nil. 검증 규칙은 `validationMessage`와 같다.
    public init?(points: [[Double]]) {
        guard ToneCurve.validationMessage(points) == nil else { return nil }
        xs = points.map { $0[0] }
        ys = points.map { $0[1] }
        tangents = ToneCurve.monotoneTangents(xs: xs, ys: ys)
    }

    public static let identity = ToneCurve(points: [[0, 0], [1, 1]])!

    /// 커브 점 규칙: 2–8개, 각 점은 [x, y], 첫 x=0, 마지막 x=1, x 엄격 증가, y는 0–1.
    public static func validationMessage(_ points: [[Double]]) -> String? {
        guard PresetRanges.curvePointCount.contains(points.count) else { return "점 개수 \(points.count) 가 2–8 밖" }
        for p in points {
            guard p.count == 2, p[0].isFinite, p[1].isFinite else { return "점 형식 오류" }
            guard (0...1).contains(p[0]), (0...1).contains(p[1]) else { return "점 \(p) 가 0–1 밖" }
        }
        guard points.first![0] == 0, points.last![0] == 1 else { return "첫 x는 0, 마지막 x는 1이어야 함" }
        for i in 1..<points.count where points[i][0] <= points[i - 1][0] {
            return "x가 엄격히 증가하지 않음"
        }
        return nil
    }

    public func value(at x: Double) -> Double {
        let x = x.isFinite ? min(max(x, 0), 1) : 0
        // 구간 찾기
        var i = 0
        while i < xs.count - 2 && x > xs[i + 1] { i += 1 }
        let x0 = xs[i], x1 = xs[i + 1]
        let h = x1 - x0
        let t = (x - x0) / h
        let t2 = t * t, t3 = t2 * t
        let h00 = 2 * t3 - 3 * t2 + 1
        let h10 = t3 - 2 * t2 + t
        let h01 = -2 * t3 + 3 * t2
        let h11 = t3 - t2
        let y = h00 * ys[i] + h10 * h * tangents[i] + h01 * ys[i + 1] + h11 * h * tangents[i + 1]
        return min(max(y, 0), 1)
    }

    private static func monotoneTangents(xs: [Double], ys: [Double]) -> [Double] {
        let n = xs.count
        var delta = [Double](repeating: 0, count: n - 1)
        for i in 0..<(n - 1) { delta[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) }
        var m = [Double](repeating: 0, count: n)
        m[0] = delta[0]
        m[n - 1] = delta[n - 2]
        if n > 2 {
            for i in 1..<(n - 1) {
                m[i] = delta[i - 1] * delta[i] <= 0 ? 0 : (delta[i - 1] + delta[i]) / 2
            }
        }
        for i in 0..<(n - 1) {
            if delta[i] == 0 {
                m[i] = 0; m[i + 1] = 0
                continue
            }
            let a = m[i] / delta[i], b = m[i + 1] / delta[i]
            let s = a * a + b * b
            if s > 9 {
                let tau = 3 / s.squareRoot()
                m[i] = tau * a * delta[i]
                m[i + 1] = tau * b * delta[i]
            }
        }
        return m
    }
}

/// 필름 룩의 대비·하이라이트 롤오프. sRGB 감마 값(화면 밝기)에 적용한다.
/// Core Image는 선형 광량에서 커널을 돌리므로 CIColorControls 대비는 선형 0.5(화면 밝기 0.74)를 축으로 늘어나
/// 중간 회색과 암부를 크게 어둡게 만든다. 그래서 대비는 여기서 18% 회색을 축으로 만들어 필름 LUT에 넣는다.
public enum FilmTone {
    /// 18% 회색의 sRGB 값. 대비를 바꿔도 이 밝기는 그대로다.
    public static let midGray = srgbEncode(0.18)

    /// 대비 S 곡선: 18% 회색에서 기울기 c, 0과 1은 고정(하드 클리핑 없음). c = 1이면 항등.
    public static func contrastCurve(_ contrast: Double) -> ToneCurve {
        let c = contrast.isFinite ? min(max(contrast, 0.5), 2) : 1
        guard abs(c - 1) > 1e-6 else { return .identity }
        let p = midGray
        let lo = min(max(p - (p - 0.25) * c, 0.02), p - 0.02)
        let hi = min(max(p + (0.75 - p) * c, p + 0.02), 0.98)
        return ToneCurve(points: [[0, 0], [0.25, lo], [p, p], [0.75, hi], [1, 1]]) ?? .identity
    }

    /// 하이라이트 롤오프: 선형 광량 0.75 → 0.75 − 0.06k, 1 → 1 − 0.12k(중간 이하는 그대로)를 sRGB 값으로 옮긴 곡선.
    public static func rolloffCurve(_ rolloff: Double) -> ToneCurve {
        let k = rolloff.isFinite ? min(max(rolloff, 0), 1) : 0
        guard k > 1e-6 else { return .identity }
        let p = midGray
        return ToneCurve(points: [
            [0, 0], [p, p], [srgbEncode(0.5), srgbEncode(0.5)],
            [srgbEncode(0.75), srgbEncode(0.75 - 0.06 * k)],
            [1, srgbEncode(1 - 0.12 * k)],
        ]) ?? .identity
    }

    /// 선형 광량 → sRGB 감마 값
    public static func srgbEncode(_ x: Double) -> Double {
        let v = x.isFinite ? min(max(x, 0), 1) : 0
        return v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - 0.055
    }

    /// sRGB 감마 값 → 선형 광량
    public static func srgbDecode(_ x: Double) -> Double {
        let v = x.isFinite ? min(max(x, 0), 1) : 0
        return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
    }
}

/// 대비·하이라이트 롤오프 → 필름 커브 → 필름 채도 → 암부/하이라이트 색 이동을 하나의 3D LUT로 합친다.
/// 입력·출력은 sRGB 감마 값이다. 결과는 CIColorCube 형식(RGBA float, 빨강이 가장 빠르게 변함)이다.
public enum ColorCubeBuilder {
    public static let defaultDimension = 32

    /// 한 색에 LUT와 같은 변환을 적용한다(테스트·검증용).
    public static func map(_ rgb: (Double, Double, Double),
                           contrast: Double = 1, highlightRolloff: Double = 0,
                           curves: RGBCurves, saturation: Double,
                           shadowTint: [Double], highlightTint: [Double]) -> (Double, Double, Double) {
        Mapper(contrast: contrast, highlightRolloff: highlightRolloff, curves: curves, saturation: saturation,
               shadowTint: shadowTint, highlightTint: highlightTint).map(rgb)
    }

    public static func build(contrast: Double = 1,
                             highlightRolloff: Double = 0,
                             curves: RGBCurves,
                             saturation: Double,
                             shadowTint: [Double],
                             highlightTint: [Double],
                             dimension: Int = defaultDimension) -> [Float] {
        let n = max(2, dimension)
        let mapper = Mapper(contrast: contrast, highlightRolloff: highlightRolloff, curves: curves, saturation: saturation,
                            shadowTint: shadowTint, highlightTint: highlightTint)
        var out = [Float](repeating: 0, count: n * n * n * 4)
        var idx = 0
        let step = 1.0 / Double(n - 1)
        for bi in 0..<n {
            for gi in 0..<n {
                for ri in 0..<n {
                    let (r, g, b) = mapper.map((Double(ri) * step, Double(gi) * step, Double(bi) * step))
                    out[idx] = Float(r)
                    out[idx + 1] = Float(g)
                    out[idx + 2] = Float(b)
                    out[idx + 3] = 1
                    idx += 4
                }
            }
        }
        return out
    }

    private struct Mapper {
        let tone: (ToneCurve, ToneCurve)
        let cr: ToneCurve, cg: ToneCurve, cb: ToneCurve
        let sat: Double
        let st: [Double], ht: [Double]

        init(contrast: Double, highlightRolloff: Double, curves: RGBCurves, saturation: Double,
             shadowTint: [Double], highlightTint: [Double]) {
            tone = (FilmTone.contrastCurve(contrast), FilmTone.rolloffCurve(highlightRolloff))
            cr = ToneCurve(points: curves.r) ?? .identity
            cg = ToneCurve(points: curves.g) ?? .identity
            cb = ToneCurve(points: curves.b) ?? .identity
            sat = saturation.isFinite ? min(max(saturation, 0), 2) : 1
            st = ColorCubeBuilder.tintVector(shadowTint)
            ht = ColorCubeBuilder.tintVector(highlightTint)
        }

        func map(_ rgb: (Double, Double, Double)) -> (Double, Double, Double) {
            func shaped(_ x: Double) -> Double { tone.1.value(at: tone.0.value(at: x)) }
            var r = cr.value(at: shaped(rgb.0))
            var g = cg.value(at: shaped(rgb.1))
            var b = cb.value(at: shaped(rgb.2))
            // Rec.709 휘도 기준 채도
            let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
            r = luma + (r - luma) * sat
            g = luma + (g - luma) * sat
            b = luma + (b - luma) * sat
            // 암부·하이라이트 색 이동
            let ws = (1 - luma) * (1 - luma)
            let wh = luma * luma
            r += st[0] * ws + ht[0] * wh
            g += st[1] * ws + ht[1] * wh
            b += st[2] * ws + ht[2] * wh
            return (min(max(r, 0), 1), min(max(g, 0), 1), min(max(b, 0), 1))
        }
    }

    private static func tintVector(_ v: [Double]) -> [Double] {
        guard v.count == 3 else { return [0, 0, 0] }
        return v.map { $0.isFinite ? min(max($0, PresetRanges.tintChannel.lowerBound), PresetRanges.tintChannel.upperBound) : 0 }
    }
}
