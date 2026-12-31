import Foundation

// 0.3.1에서 더한 필름 카메라 기능: 셀프 타이머, 날짜 각인, 흑백 색 필터, 증감 현상, 다중 노출, 하프 프레임, 벌브, 존 포커스.
// 계산만 여기 두고(리눅스에서 테스트), 그리기·촬영 흐름은 앱에 둔다.

/// 셀프 타이머. 셔터를 누르고 이 시간이 지나면 찍는다.
public enum SelfTimer: Int, Codable, CaseIterable, Identifiable {
    case off = 0
    case two = 2
    case ten = 10

    public var id: Int { rawValue }
    public var seconds: Int { rawValue }

    public var label: String {
        switch self {
        case .off: return "끔"
        default: return "\(rawValue)초"
        }
    }
}

/// 필름 카메라 데이트백처럼 사진 오른쪽 아래에 찍는 날짜('26 12 11).
/// 빛(주황 LED)으로 필름 뒤에서 노광하므로 필름 단계(번짐·입자) 앞에서 더한다.
public enum DateStamp {
    /// 각인 글자. 연도는 끝 두 자리. 기기 달력 설정(불기·일본 연호 등)과 상관없이 양력으로 찍는다.
    public static func text(for date: Date, timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        let y = (c.year ?? 2000) % 100, m = c.month ?? 1, d = c.day ?? 1
        return String(format: "'%02d %02d %02d", y, m, d)
    }

    /// 글자 높이(짧은 변 비율). 35mm 데이트백 글자가 프레임 높이의 약 3.5%.
    public static let heightFraction = 0.035
    /// 오른쪽·아래 여백(짧은 변 비율)
    public static let marginFraction = 0.05

    /// 바로 선 이미지(원점 왼쪽 아래, Core Image 좌표)에서 글자 상자의 오른쪽 아래 모서리와 글자 높이(px).
    public static func layout(imageSize: Size2) -> (right: Double, bottom: Double, height: Double) {
        let short = max(imageSize.shortSide, 1)
        let margin = (marginFraction * short).rounded()
        return (imageSize.width - margin, margin, max(8, (heightFraction * short).rounded()))
    }

    /// LED 색(선형 sRGB). 빨강에 가까운 주황.
    public static let linearColor: [Double] = [1.0, 0.32, 0.04]
}

/// 흑백 필름용 색 필터. 같은 색은 통과시키고 보색은 막아, 흑백에서 그 색을 밝게·보색을 어둡게 만든다.
/// 빨강 필터는 파란 하늘을 거의 검게, 노랑은 하늘과 구름을 살짝 또렷하게, 초록은 잎을 밝히고 피부를 진하게 한다.
public enum BWFilter: String, Codable, CaseIterable, Identifiable {
    case none
    /// 노랑 Y2(#8): 필터 계수 2, 1스톱
    case yellow
    /// 주황 O2(#21): 계수 4, 2스톱
    case orange
    /// 빨강 R2(#25): 계수 8, 3스톱
    case red
    /// 초록 G1(#11): 계수 4, 2스톱
    case green

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .none: return "색 필터 없음"
        case .yellow: return "노랑 Y2 (1스톱)"
        case .orange: return "주황 O2 (2스톱)"
        case .red: return "빨강 R2 (3스톱)"
        case .green: return "초록 G1 (2스톱)"
        }
    }

    public var shortLabel: String {
        switch self {
        case .none: return ""
        case .yellow: return "Y"
        case .orange: return "O"
        case .red: return "R"
        case .green: return "G"
        }
    }

    /// 필터 계수(노출을 몇 배 늘려야 하는지). 제조사 표기값.
    public var factor: Double {
        switch self {
        case .none: return 1
        case .yellow: return 2
        case .orange: return 4
        case .red: return 8
        case .green: return 4
        }
    }

    public var stops: Double { log2(factor) }

    /// 선형 RGB 투과율(상대값). 필터 투과 곡선을 빨강·초록·파랑 대역 평균으로 줄인 값.
    public var transmission: [Double] {
        switch self {
        case .none: return [1, 1, 1]
        case .yellow: return [1.0, 0.92, 0.15]
        case .orange: return [1.0, 0.35, 0.02]
        case .red: return [1.0, 0.04, 0.01]
        case .green: return [0.35, 1.0, 0.3]
        }
    }

    /// 흑백 밝기 가중치(Rec.709, 선형)
    public static let luma: [Double] = [0.2126, 0.7152, 0.0722]

    /// 선형 RGB → 흑백 밝기의 가중치(R·G·B 순). 세 채널 모두 이 값을 쓰면 흑백이 된다.
    /// - compensated: 카메라 측광이 필터 뒤에서 재므로 회색(중립색)의 밝기는 그대로 둔다(TTL 측광).
    ///   수동 노출이면 측광이 보정하지 않으므로 필터 계수만큼 어두워진다.
    public func monoWeights(compensated: Bool) -> [Double] {
        let t = transmission
        let w = zip(t, BWFilter.luma).map { $0 * $1 }
        let neutral = w.reduce(0, +)
        guard neutral > 0 else { return BWFilter.luma }
        let scale = compensated ? 1 / neutral : 1 / (neutral * factor)
        return w.map { $0 * scale }
    }
}

/// 증감 현상(푸시·풀). 필름을 표기 감도보다 높게(푸시)·낮게(풀) 쓰고 현상 시간을 바꾼다.
/// 노출은 측광이 맞추므로 밝기는 같고, 푸시는 대비와 입자가 커지고 풀은 부드러워진다.
public enum PushPull {
    public static let range = -1...2

    public static func clamped(_ stops: Int) -> Int { min(max(stops, range.lowerBound), range.upperBound) }

    /// 사용 감도(EI). 400 필름을 +1 푸시하면 800.
    public static func exposureIndex(filmISO: Double, stops: Int) -> Double {
        filmISO * pow(2, Double(clamped(stops)))
    }

    /// 대비 배수
    public static func contrastScale(_ stops: Int) -> Double { 1 + 0.12 * Double(clamped(stops)) }
    /// 입자 세기 배수
    public static func grainScale(_ stops: Int) -> Double { max(0.5, 1 + 0.35 * Double(clamped(stops))) }
    /// 입자 크기 배수
    public static func grainSizeScale(_ stops: Int) -> Double { 1 + 0.1 * Double(clamped(stops)) }
    /// 하이라이트 롤오프 배수(푸시는 하이라이트가 빨리 막힌다)
    public static func rolloffScale(_ stops: Int) -> Double { max(0.4, 1 - 0.15 * Double(clamped(stops))) }

    public static func label(_ stops: Int) -> String {
        let s = clamped(stops)
        switch s {
        case 0: return "표준 현상"
        case let x where x > 0: return "+\(x) 푸시"
        default: return "\(s) 풀"
        }
    }
}

/// 두 번 찍어 한 컷으로 만드는 방식
public enum FrameComposite: String, Codable, CaseIterable, Identifiable {
    /// 한 컷에 두 번 노광(빛이 더해진다). 밝기는 자동으로 반씩.
    case multipleExposure
    /// 35mm 한 컷에 세로 반쪽 두 장(하프 프레임 카메라)
    case halfFrame

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .multipleExposure: return "다중 노출"
        case .halfFrame: return "하프 프레임"
        }
    }

    /// 하프 프레임 반쪽의 비율(긴 변 : 짧은 변 = 4:3, 두 장이 붙으면 3:2)
    public static let halfAspect = AspectRatio.fourThree

    /// 하프 프레임 두 장의 배치. 반쪽이 세로로 길면 좌우로, 가로로 길면 위아래로 붙인다(합치면 3:2).
    /// gap: 프레임 사이 검은 띠(짧은 변 비율)
    public static func halfFrameLayout(half: Size2, gapFraction: Double = 0.02)
        -> (canvas: Size2, first: Rect2, second: Rect2) {
        let gap = (gapFraction * half.shortSide).rounded()
        if half.height >= half.width {
            // 세로 반쪽 둘 → 가로 한 컷. 첫 장이 왼쪽.
            let canvas = Size2(half.width * 2 + gap, half.height)
            return (canvas, Rect2(x: 0, y: 0, width: half.width, height: half.height),
                    Rect2(x: half.width + gap, y: 0, width: half.width, height: half.height))
        }
        // 가로 반쪽 둘 → 세로 한 컷. 첫 장이 위(Core Image 좌표는 아래가 0).
        let canvas = Size2(half.width, half.height * 2 + gap)
        return (canvas, Rect2(x: 0, y: half.height + gap, width: half.width, height: half.height),
                Rect2(x: 0, y: 0, width: half.width, height: half.height))
    }
}

/// 벌브: 셔터를 누르고 있는 동안 노광한다. 빛은 시간에 비례해 쌓인다.
/// 앱은 프레임을 평균(=한 프레임 노출)한 뒤 쌓인 시간만큼 밝기를 올린다.
public enum Bulb {
    /// 최대 시간(초)
    public static let maxSeconds: Double = 30
    /// 결과 밝기 보정 한계(스톱)
    public static let gainRange = -8.0...10.0

    /// 적정 노출 시간(초): 프레임 셔터 × ND 배수. 이만큼 누르면 프리뷰와 같은 밝기.
    public static func correctSeconds(frameShutter: Double, ndStops: Double) -> Double {
        let t = frameShutter.isFinite && frameShutter > 0 ? frameShutter : 1.0 / 60
        return t * pow(2, max(0, ndStops.isFinite ? ndStops : 0))
    }

    /// 벌브 프레임 모으기 계획(최대 maxSeconds, 셔터를 떼면 그때 끝낸다).
    public static func plan(frameShutter: Double, frameRate: Double = LongExposure.defaultFrameRate) -> LongExposure.Plan {
        let t = frameShutter.isFinite && frameShutter > 0 ? frameShutter : 1.0 / 60
        let rate = frameRate.isFinite && frameRate > 0 ? frameRate : LongExposure.defaultFrameRate
        let interval = max(1 / rate, t)
        return LongExposure.Plan(frameShutter: t, requestedSeconds: maxSeconds, seconds: maxSeconds,
                                 frameCount: Int((maxSeconds / interval).rounded(.down)), capped: false)
    }

    /// 누른 시간이 적정 노출보다 몇 스톱 많은지(+ 밝게).
    public static func gainEV(heldSeconds: Double, frameShutter: Double, ndStops: Double) -> Double {
        let held = heldSeconds.isFinite && heldSeconds > 0 ? heldSeconds : 1.0 / 60
        let ev = log2(held / correctSeconds(frameShutter: frameShutter, ndStops: ndStops))
        return min(max(ev, gainRange.lowerBound), gainRange.upperBound)
    }
}

/// 존 포커스: 거리 눈금으로 미리 맞춰 두는 초점(일회용·자동 카메라의 인물·단체·풍경 표시).
public enum ZoneFocus: String, CaseIterable, Identifiable {
    case portrait
    case group
    case landscape

    public var id: String { rawValue }

    /// 초점 거리(m)
    public var distance: Double {
        switch self {
        case .portrait: return 1.5
        case .group: return 3
        case .landscape: return .infinity
        }
    }

    public var label: String {
        switch self {
        case .portrait: return "인물 1.5m"
        case .group: return "단체 3m"
        case .landscape: return "풍경 ∞"
        }
    }

    public var symbol: String {
        switch self {
        case .portrait: return "person.fill"
        case .group: return "person.3.fill"
        case .landscape: return "mountain.2.fill"
        }
    }

    /// 이 거리에 맞는 렌즈 위치(DepthOfField.focusDistance의 역함수, 디옵터 선형 가정)
    public func lensPosition(minimumFocusMM: Double?) -> Double {
        DepthOfField.lensPosition(forDistance: distance, minimumFocusMM: minimumFocusMM)
    }
}

public extension FilmPreset {
    /// 흑백 필름인지(채도 0)
    var isMonochrome: Bool { saturation <= 0.001 }
}
