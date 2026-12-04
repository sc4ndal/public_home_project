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

/// 필름 커브·필름 채도·암부/하이라이트 색 이동을 하나의 3D LUT로 합친다.
/// 결과는 CIColorCube 형식(RGBA float, 빨강이 가장 빠르게 변함)이다.
public enum ColorCubeBuilder {
    public static let defaultDimension = 32

    public static func build(curves: RGBCurves,
                             saturation: Double,
                             shadowTint: [Double],
                             highlightTint: [Double],
                             dimension: Int = defaultDimension) -> [Float] {
        let n = max(2, dimension)
        let cr = ToneCurve(points: curves.r) ?? .identity
        let cg = ToneCurve(points: curves.g) ?? .identity
        let cb = ToneCurve(points: curves.b) ?? .identity
        let sat = saturation.isFinite ? min(max(saturation, 0), 2) : 1
        let st = tintVector(shadowTint), ht = tintVector(highlightTint)
        var out = [Float](repeating: 0, count: n * n * n * 4)
        var idx = 0
        let step = 1.0 / Double(n - 1)
        for bi in 0..<n {
            for gi in 0..<n {
                for ri in 0..<n {
                    var r = cr.value(at: Double(ri) * step)
                    var g = cg.value(at: Double(gi) * step)
                    var b = cb.value(at: Double(bi) * step)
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
                    out[idx] = Float(min(max(r, 0), 1))
                    out[idx + 1] = Float(min(max(g, 0), 1))
                    out[idx + 2] = Float(min(max(b, 0), 1))
                    out[idx + 3] = 1
                    idx += 4
                }
            }
        }
        return out
    }

    private static func tintVector(_ v: [Double]) -> [Double] {
        guard v.count == 3 else { return [0, 0, 0] }
        return v.map { $0.isFinite ? min(max($0, PresetRanges.tintChannel.lowerBound), PresetRanges.tintChannel.upperBound) : 0 }
    }
}
