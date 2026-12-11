import Foundation

/// 라이브 프리뷰의 무거운 효과(글로·주변부 소프트·할레이션)를 줄일지 정한다(1초마다 한 번).
///
/// 0.3.0은 "그린 프레임이 초당 24장 미만"이 2초 이어지면 줄이고 다시 켜지 않았다. 그런데 어두운 곳에서는
/// 카메라 자체가 초당 15–20장만 보내므로 렌더링이 빨라도 줄어든 채로 남았고, 그때 가상 조리개 심도도 함께 꺼졌다.
/// 이제는 카메라가 보낸 프레임 중 그린 비율로 판단하고, 줄인 뒤 10초가 지나면 다시 시도한다(세 번까지).
public enum PreviewQualityGovernor {
    public struct State: Equatable {
        public var reduced: Bool
        public var slowSeconds: Int
        /// 줄인 상태로 지난 시간(초)
        public var reducedFor: Double
        /// 지금까지 줄인 횟수
        public var reductions: Int

        public init(reduced: Bool = false, slowSeconds: Int = 0, reducedFor: Double = 0, reductions: Int = 0) {
            self.reduced = reduced
            self.slowSeconds = slowSeconds
            self.reducedFor = reducedFor
            self.reductions = reductions
        }
    }

    /// 그린 비율이 이보다 낮으면 느린 1초
    public static let slowDrawnShare = 0.8
    /// 카메라가 초당 이만큼도 안 보내면(멈춤·전환 중) 판단하지 않는다.
    public static let minimumDelivered = 10.0
    public static let slowSecondsToReduce = 2
    public static let retryAfterSeconds = 10.0
    public static let maxReductions = 3

    /// drawnShare: 그린 프레임 / 카메라가 보낸 프레임, deliveredPerSecond: 카메라가 보낸 초당 프레임
    public static func step(_ s: State, drawnShare: Double, deliveredPerSecond: Double) -> State {
        var n = s
        if s.reduced {
            n.slowSeconds = 0
            if s.reductions < maxReductions, s.reducedFor >= retryAfterSeconds { n.reduced = false }
            return n
        }
        let measurable = deliveredPerSecond.isFinite && deliveredPerSecond >= minimumDelivered
        let slow = measurable && drawnShare.isFinite && drawnShare < slowDrawnShare
        n.slowSeconds = slow ? s.slowSeconds + 1 : 0
        if n.slowSeconds >= slowSecondsToReduce {
            n.reduced = true
            n.reductions = s.reductions + 1
            n.slowSeconds = 0
        }
        return n
    }
}
