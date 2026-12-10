import Foundation

/// 1/3스톱 표준값 눈금. 필름 카메라 다이얼에 새겨진 관례 숫자(1/30, 1/60, 1/125…, ISO 100·125·160…, f/2·2.2·2.5…)를
/// 같은 간격으로 늘어놓는다. 다이얼 위치는 스톱 단위(인덱스 ÷ 3)이고, 정수 위치(인덱스가 3의 배수)가 1스톱 큰 눈금이다.
///
/// 관례 숫자는 정확한 2의 거듭제곱이 아니다(1/30은 1/32보다 약 0.1스톱 밝다). 예전 다이얼은 눈금을 2의 거듭제곱 위치에 두고
/// 관례 숫자를 붙여서 1/30을 골라도 바늘이 눈금과 어긋났다. 이 눈금은 값마다 자기 자리를 가지므로 바늘이 항상 눈금 위에 선다.
public struct StopScale: Equatable {
    /// 오름차순 값. 인덱스 0은 1스톱 눈금이다.
    public let values: [Double]
    /// 1스톱에 해당하는 값의 배율(셔터·ISO = 2, 조리개 f값 = √2)
    public let ratioPerStop: Double

    public init(values: [Double], ratioPerStop: Double) {
        self.values = values
        self.ratioPerStop = ratioPerStop
    }

    public static let stepsPerStop = 3

    /// 인덱스의 다이얼 위치(스톱)
    public static func position(ofIndex i: Int) -> Double { Double(i) / Double(stepsPerStop) }

    /// 큰 눈금(1스톱)인지
    public static func isFullStop(_ i: Int) -> Bool { i % stepsPerStop == 0 }

    public func value(at i: Int) -> Double { values[min(max(i, 0), values.count - 1)] }

    /// 값의 다이얼 위치. 표준값 사이의 값(자동 노출이 고른 값 등)은 로그로 보간하고, 범위 밖은 1스톱 = 1로 늘린다.
    public func position(of v: Double) -> Double {
        guard v.isFinite, v > 0, values.count >= 2, ratioPerStop > 1 else { return 0 }
        let stop = log(ratioPerStop)
        if v <= values[0] { return log(v / values[0]) / stop }
        let last = values.count - 1
        if v >= values[last] { return StopScale.position(ofIndex: last) + log(v / values[last]) / stop }
        // 이진 탐색: values[lo] <= v < values[lo + 1]
        var lo = 0, hi = last
        while hi - lo > 1 {
            let mid = (lo + hi) / 2
            if values[mid] <= v { lo = mid } else { hi = mid }
        }
        let frac = log(v / values[lo]) / log(values[lo + 1] / values[lo])
        return (Double(lo) + frac) / Double(StopScale.stepsPerStop)
    }

    /// 값에 가장 가까운 눈금 인덱스(위치 기준)
    public func nearestIndex(of v: Double) -> Int {
        nearestIndex(toPosition: position(of: v), within: 0...(values.count - 1))
    }

    /// 위치에서 가장 가까운 눈금 인덱스(허용 범위 안)
    public func nearestIndex(toPosition p: Double, within range: ClosedRange<Int>) -> Int {
        guard p.isFinite else { return range.lowerBound }
        let i = Int((p * Double(StopScale.stepsPerStop)).rounded())
        return min(max(i, range.lowerBound), range.upperBound)
    }

    /// 기기 범위(lo…hi)에서 고를 수 있는 눈금. 관례 숫자와 실제 값의 차이(1/6스톱까지)는 허용한다.
    /// 예: 기기 최소 ISO가 32.5여도 ISO 32 눈금을 쓸 수 있고, 기기에는 32.5를 넘긴다.
    public func usableIndices(lo: Double, hi: Double) -> ClosedRange<Int>? {
        guard lo.isFinite, hi.isFinite, lo > 0, lo <= hi, ratioPerStop > 1 else { return nil }
        let tolerance = pow(ratioPerStop, 1.0 / 6)
        guard let first = values.firstIndex(where: { $0 >= lo / tolerance }),
              let last = values.lastIndex(where: { $0 <= hi * tolerance }), first <= last else { return nil }
        return first...last
    }

    // MARK: 표준 눈금

    /// 1/32000초 – 30초. 인덱스 0·3·6…이 1/32000, 1/16000, 1/8000… 1스톱 값이다.
    public static let shutter: StopScale = {
        let fractions: [Double] = [32000, 25600, 20000, 16000, 12800, 10000, 8000, 6400, 5000, 4000, 3200, 2500,
                                   2000, 1600, 1250, 1000, 800, 640, 500, 400, 320, 250, 200, 160, 125, 100, 80,
                                   60, 50, 40, 30, 25, 20, 15, 13, 10, 8, 6, 5, 4]
        let seconds: [Double] = [0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.3, 1.6, 2, 2.5, 3.2, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30]
        return StopScale(values: fractions.map { 1 / $0 } + seconds, ratioPerStop: 2)
    }()

    /// ISO 25 – 25600
    public static let iso = StopScale(values: [25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800,
                                               1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000,
                                               12800, 16000, 20000, 25600],
                                      ratioPerStop: 2)

    /// f/1 – f/32
    public static let aperture = StopScale(values: [1.0, 1.1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5,
                                                    5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22, 25, 29, 32],
                                           ratioPerStop: 2.0.squareRoot())
}

/// 다이얼에서 고를 수 있는 값 목록(위치와 함께). 렌즈 최대 개방처럼 표준 눈금에 없는 값(f/1.7)도 자기 위치를 가진 칸으로 넣는다.
public struct DialStops: Equatable {
    public struct Stop: Equatable {
        public var value: Double
        public var position: Double
        /// 표준 눈금이 아닌 추가 칸(예: 렌즈 최대 개방 f/1.7)
        public var isExtra: Bool
    }

    public var stops: [Stop]

    public init(stops: [Stop]) { self.stops = stops.sorted { $0.position < $1.position } }

    /// 표준 눈금의 lo…hi 구간. `exactEnds`가 참이면 lo·hi가 표준값과 1/12스톱 넘게 다를 때 그 값을 추가 칸으로 넣는다.
    public init?(scale: StopScale, lo: Double, hi: Double, exactEnds: Bool) {
        guard let range = scale.usableIndices(lo: lo, hi: hi) else { return nil }
        var out = range.map { Stop(value: scale.values[$0], position: StopScale.position(ofIndex: $0), isExtra: false) }
        if exactEnds {
            let near = 1.0 / 12
            // 범위 밖으로 1/6스톱까지 허용한 표준값은 정확한 끝값으로 바꾼다.
            out.removeAll { $0.value < lo * 0.999 || $0.value > hi * 1.001 }
            for end in [lo, hi] {
                let p = scale.position(of: end)
                if !out.contains(where: { abs($0.position - p) < near }) {
                    out.append(Stop(value: end, position: p, isExtra: true))
                }
            }
            if out.isEmpty { return nil }
        }
        self.init(stops: out)
    }

    public var range: ClosedRange<Double>? {
        guard let first = stops.first, let last = stops.last else { return nil }
        return first.position...last.position
    }

    /// 위치에서 가장 가까운 칸
    public func nearest(toPosition p: Double) -> Stop? {
        guard !stops.isEmpty else { return nil }
        let q = p.isFinite ? p : stops[0].position
        return stops.min { abs($0.position - q) < abs($1.position - q) }
    }

    /// 값에 가장 가까운 칸의 번호
    public func index(nearestTo value: Double, scale: StopScale) -> Int? {
        guard !stops.isEmpty else { return nil }
        let p = scale.position(of: value)
        return stops.indices.min { abs(stops[$0].position - p) < abs(stops[$1].position - p) }
    }

    /// 한 칸 옮긴 값(끝에서는 그대로)
    public func step(from value: Double, by delta: Int, scale: StopScale) -> Double? {
        guard let i = index(nearestTo: value, scale: scale) else { return nil }
        let current = stops[i]
        // 지금 값이 칸 사이에 있으면(자동 노출 값) 그 방향의 가장 가까운 칸으로 간다.
        let p = scale.position(of: value)
        if abs(current.position - p) > 1e-6 {
            if delta > 0, let next = stops.first(where: { $0.position > p + 1e-6 }) { return next.value }
            if delta < 0, let prev = stops.last(where: { $0.position < p - 1e-6 }) { return prev.value }
            return current.value
        }
        return stops[min(max(i + delta, 0), stops.count - 1)].value
    }
}
