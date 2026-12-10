import Foundation

/// 렌즈 앞에 끼우는 필터. 스타(크로스) 필터는 유리에 새긴 격자가 밝은 점광원을 빛줄기로 퍼뜨린다.
/// 격자 한 방향이 점광원을 지나는 직선 하나(빛줄기 2개)를 만든다: 4포인트 = 2방향, 6포인트 = 3방향, 8포인트 = 4방향.
public enum LensFilter: String, Codable, CaseIterable, Identifiable {
    case none
    case star4
    case star6
    case star8

    public var id: String { rawValue }

    /// 빛줄기 수(없음은 0)
    public var points: Int {
        switch self {
        case .none: return 0
        case .star4: return 4
        case .star6: return 6
        case .star8: return 8
        }
    }

    public var label: String {
        switch self {
        case .none: return "필터 없음"
        default: return "스타 \(points)포인트"
        }
    }

    /// 빛줄기 직선의 방향(도, 가로 0°·반시계 방향). 직선 수 = points / 2, 서로 같은 간격.
    /// 4포인트는 ×자, 6포인트는 세로 줄 하나와 ±30°, 8포인트는 +자와 ×자.
    public var lineAnglesDegrees: [Double] {
        let lines = points / 2
        guard lines > 0 else { return [] }
        let base: Double
        switch self {
        case .star4: base = 45
        case .star6: base = 90
        default: base = 0
        }
        return (0..<lines).map { i in (base + Double(i) * 180 / Double(lines)).truncatingRemainder(dividingBy: 180) }
    }

    /// 버튼을 누를 때마다 없음 → 4 → 6 → 8 → 없음
    public var next: LensFilter {
        let all = LensFilter.allCases
        let i = all.firstIndex(of: self) ?? 0
        return all[(i + 1) % all.count]
    }
}
