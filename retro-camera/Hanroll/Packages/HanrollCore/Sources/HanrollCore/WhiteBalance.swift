import Foundation

/// 화이트밸런스는 기기 자동만 쓴다. 색을 일부러 기울이는 일은 필름 룩과 필름 균형 색온도가 한다.
///
/// 필름 색 재현(`FilmData.castMired`)은 자동 화이트밸런스가 맞춘 값을 장면의 광원 색온도로 본다.
/// 그래서 자동이 돌고 있지 않으면(지원하지 않거나 고정된 상태) 그 값은 광원과 무관하므로 쓰지 않는다.
public enum WhiteBalancePolicy {
    /// 이 범위를 벗어난 추정값은 믿지 않는다(K).
    public static let plausibleKelvin: ClosedRange<Double> = 1000...20000

    /// - autoRunning: 자동 화이트밸런스가 장면을 따라가는 중인지
    /// - measured: 화이트밸런스 이득값에서 구한 색온도(K)
    /// - Returns: 장면 광원 색온도. 알 수 없으면 nil이고, 필름은 중립으로 나온다.
    public static func sceneKelvin(autoRunning: Bool, measured: Double) -> Double? {
        guard autoRunning, measured.isFinite, plausibleKelvin.contains(measured) else { return nil }
        return measured
    }
}
