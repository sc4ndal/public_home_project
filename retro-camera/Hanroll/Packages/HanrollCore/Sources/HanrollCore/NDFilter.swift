import Foundation

/// 렌즈 앞에 끼우는 ND(감광) 필터. 빛을 stops만큼 줄여, 같은 밝기로 찍으려면 셔터를 2^stops배 길게 열어야 한다.
/// 그래서 흐르는 물·구름·사람이 길게 흐려진다(장노출).
/// 아이폰 센서는 한 번에 약 1초까지만 열 수 있고 빛을 줄일 수도 없으므로,
/// 앱은 그 시간 동안 들어온 프레임을 평균해 같은 결과를 만든다(`LongExposure`).
public enum NDFilter: String, Codable, CaseIterable, Identifiable {
    case none
    /// ND8: 1/8로 줄임, 3스톱
    case nd8
    /// ND64: 1/64로 줄임, 6스톱
    case nd64
    /// ND1000: 약 1/1000로 줄임, 10스톱
    case nd1000

    public var id: String { rawValue }

    /// 줄이는 빛(스톱)
    public var stops: Double {
        switch self {
        case .none: return 0
        case .nd8: return 3
        case .nd64: return 6
        case .nd1000: return 10
        }
    }

    /// 버튼·표시용 짧은 이름
    public var shortLabel: String {
        switch self {
        case .none: return "ND 없음"
        case .nd8: return "ND8"
        case .nd64: return "ND64"
        case .nd1000: return "ND1000"
        }
    }

    public var label: String {
        switch self {
        case .none: return "ND 없음"
        default: return "\(shortLabel) (\(Int(stops))스톱)"
        }
    }
}

/// ND 필터를 끼웠을 때의 장노출 계획.
/// 카메라가 지금 쓰는 셔터(측광 결과 또는 고정값)에 2^stops를 곱한 시간만큼 프레임을 모아 평균한다.
/// 프레임마다 노출이 맞으므로 평균해도 밝기는 그대로이고, 움직이는 것만 그 시간만큼 흐려진다.
public enum LongExposure {
    /// 한 장노출의 최대 시간(초). 더 길면 여기서 끊는다.
    public static let maxSeconds: Double = 15
    /// 이보다 적은 프레임이면 흐름이 거의 보이지 않아 평소처럼 한 장으로 찍는다.
    public static let minimumFrames = 3
    /// 프리뷰 프레임 최대 속도(초당)
    public static let defaultFrameRate: Double = 30

    public struct Plan: Codable, Equatable {
        /// 센서가 프레임마다 쓰는 셔터(초)
        public var frameShutter: Double
        /// ND만큼 늘어난 원래 셔터(초)
        public var requestedSeconds: Double
        /// 실제로 모을 시간(초, 최대 maxSeconds)
        public var seconds: Double
        /// 모을 프레임 수(대략)
        public var frameCount: Int
        /// maxSeconds에서 끊었는지
        public var capped: Bool

        /// 여러 프레임을 모아 평균하는지(아니면 한 장)
        public var isStacked: Bool { frameCount >= LongExposure.minimumFrames }
    }

    /// - sensorShutter: 지금 카메라 셔터(초). 0 이하나 숫자가 아니면 1/60로 본다.
    /// - frameRate: 프레임 최대 속도. 셔터가 프레임 간격보다 길면 프레임 간격은 셔터와 같다.
    public static func plan(sensorShutter: Double, filter: NDFilter, frameRate: Double = defaultFrameRate) -> Plan {
        let shutter = sensorShutter.isFinite && sensorShutter > 0 ? sensorShutter : 1.0 / 60
        let rate = frameRate.isFinite && frameRate > 0 ? frameRate : defaultFrameRate
        let requested = shutter * pow(2, filter.stops)
        let seconds = min(requested, maxSeconds)
        let interval = max(1 / rate, shutter)
        let frames = max(1, Int((seconds / interval).rounded()))
        return Plan(frameShutter: shutter, requestedSeconds: requested, seconds: seconds,
                    frameCount: frames, capped: requested > maxSeconds + 1e-9)
    }

    /// 화면 표시: "ND64 · 1/8 장노출", 끊겼으면 "(최대 15")"를 붙인다.
    public static func describe(_ p: Plan, filter: NDFilter) -> String {
        guard filter != .none else { return "" }
        let time = ExposureMath.shutterLabel(p.seconds)
        guard p.isStacked else {
            return "\(filter.shortLabel) · \(time) 상당 · 흐름이 거의 없어 한 장으로 찍어요"
        }
        let cap = p.capped ? " (원래 \(ExposureMath.shutterLabel(p.requestedSeconds)), 최대 \(Int(maxSeconds))\"로 끊음)" : ""
        return "\(filter.shortLabel) · \(time) 장노출\(cap)"
    }
}
