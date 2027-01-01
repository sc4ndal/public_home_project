import Foundation

/// 카메라에 걸린 열·전력 부담. AVCaptureDevice.SystemPressureState.Level과 같은 단계다.
public enum CapturePressure: Int, Comparable, CaseIterable {
    case nominal, fair, serious, critical, shutdown

    public static func < (a: CapturePressure, b: CapturePressure) -> Bool { a.rawValue < b.rawValue }
}

/// 부담 단계마다 미리보기를 얼마나 가볍게 할지. 찍는 사진의 필터·크기는 어느 단계에서도 줄이지 않는다.
///
/// | 단계 | 카메라 프레임 상한 | 글로·주변부 소프트·할레이션 | 프리뷰 피사체 분리 |
/// |---|---|---|---|
/// | nominal · fair | 기기 기본 | 켬 | 켬 |
/// | serious | 초당 20 | 끔 | 켬 |
/// | critical · shutdown | 초당 15 | 끔 | 끔 |
///
/// serious부터 프레임을 줄이라는 것은 Apple 문서(SystemPressureState.Level)의 권고이고, 20·15는 구현에서 정한 값이다.
/// shutdown이면 시스템이 카메라를 멈추므로(세션 중단 알림) 다시 켜질 때까지 critical과 같은 값을 둔다.
public struct CapturePressurePlan: Equatable {
    /// 카메라가 초당 보낼 최대 프레임. nil이면 기기 기본값.
    public var maxFrameRate: Double?
    public var reduceEffects: Bool
    public var pauseSubjectAnalysis: Bool

    public init(_ level: CapturePressure) {
        switch level {
        case .nominal, .fair:
            maxFrameRate = nil; reduceEffects = false; pauseSubjectAnalysis = false
        case .serious:
            maxFrameRate = 20; reduceEffects = true; pauseSubjectAnalysis = false
        case .critical, .shutdown:
            maxFrameRate = 15; reduceEffects = true; pauseSubjectAnalysis = true
        }
    }

    public enum FrameRateChange: Equatable {
        /// 건드리지 않는다
        case keep
        /// 걸어 둔 상한을 풀고 기기 기본값으로
        case reset
        /// 초당 이만큼까지만
        case limit(Double)
    }

    /// 카메라 프레임 상한을 어떻게 할지 정한다.
    /// - Parameters:
    ///   - supported: 현재 포맷이 지원하는 초당 프레임 범위. 이 밖의 값을 넘기면 예외가 난다.
    ///   - fixedShutter: 앱이 정한 셔터(초). 프레임 간격보다 길면 프레임은 이미 그만큼 느리고,
    ///     프레임 간격을 바꾸면 셔터가 달라질 수 있으므로 건드리지 않는다.
    ///   - limited: 지금 상한을 걸어 둔 상태인지
    public func frameRateChange(supported: [ClosedRange<Double>], fixedShutter: Double?, limited: Bool) -> FrameRateChange {
        if let t = fixedShutter, t.isFinite, t >= 1 / (maxFrameRate ?? LongExposure.defaultFrameRate) { return .keep }
        let none: FrameRateChange = limited ? .reset : .keep
        guard let cap = maxFrameRate else { return none }
        let ranges = supported.filter { $0.lowerBound.isFinite && $0.upperBound.isFinite && $0.upperBound > 0 }
        guard let fastest = ranges.map(\.upperBound).max(), fastest > cap else { return none }
        // 상한 이하에서 가장 빠른 지원값. 모든 범위가 상한보다 빠르면 가장 느린 지원값.
        let under = ranges.filter { $0.lowerBound <= cap }.map { min($0.upperBound, cap) }.max()
        let limit = under ?? ranges.map(\.lowerBound).min() ?? fastest
        return limit < fastest ? .limit(limit) : none
    }
}

/// 부담이 커지면 바로 줄이고, 낮아지면 잠시 지켜본 뒤 되돌린다(경계에서 화면이 껐다 켜졌다 하지 않게).
public struct CapturePressureGovernor {
    /// 낮은 단계가 이만큼 이어져야 되돌린다(초)
    public static let recoverAfter = 10.0

    /// 지금 적용 중인 단계
    public private(set) var applied: CapturePressure = .nominal
    private var latest: CapturePressure = .nominal
    private var lowerSince: Double?

    public init() {}

    /// 기기가 알린 단계를 반영한다. 적용 단계가 바뀌면 true.
    public mutating func report(_ level: CapturePressure, at now: Double) -> Bool {
        latest = level
        return tick(at: now)
    }

    /// 주기적으로 불러 되돌릴 때가 됐는지 본다. 적용 단계가 바뀌면 true.
    public mutating func tick(at now: Double) -> Bool {
        if latest >= applied {
            lowerSince = nil
            guard latest > applied else { return false }
            applied = latest
            return true
        }
        // 시계가 뒤로 바뀌었으면 그때부터 다시 센다.
        guard let since = lowerSince, now >= since else { lowerSince = now; return false }
        guard now - since >= CapturePressureGovernor.recoverAfter else { return false }
        applied = latest
        lowerSince = nil
        return true
    }
}
