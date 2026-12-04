import HanrollCore
import SwiftUI

enum Theme {
    static let bodyBlack = Color(red: 0.07, green: 0.07, blue: 0.075)
    static let bodyPanel = Color(red: 0.12, green: 0.12, blue: 0.125)
    static let leather = Color(red: 0.16, green: 0.155, blue: 0.15)
    static let chrome = Color(red: 0.78, green: 0.78, blue: 0.76)
    static let accent = Color(red: 0.95, green: 0.62, blue: 0.2)
    static let readout = Color(red: 0.98, green: 0.86, blue: 0.55)
    static let simulated = Color(red: 0.55, green: 0.78, blue: 1.0)
    static let warning = Color(red: 1.0, green: 0.42, blue: 0.35)
}

extension View {
    /// 기기 방향에 맞춰 아이콘을 바로 세운다(UI는 세로 고정).
    func uprightIcon(_ orientation: PhysicalOrientation) -> some View {
        rotationEffect(.degrees(orientation.iconRotationDegrees))
            .animation(.easeInOut(duration: 0.25), value: orientation)
    }
}

extension ExposurePlan {
    var limitText: String? {
        var parts: [String] = []
        if limits.contains(.isoMin) || limits.contains(.isoMax) { parts.append("ISO") }
        if limits.contains(.shutterMin) || limits.contains(.shutterMax) { parts.append("셔터") }
        if limits.contains(.biasMin) || limits.contains(.biasMax) { parts.append("EV") }
        if limits.contains(.invalidInput) { parts.append("입력값") }
        guard !parts.isEmpty else { return nil }
        return "한계 도달: " + parts.joined(separator: "·")
    }
}

func formatEV(_ v: Double) -> String {
    let r = (v * 10).rounded() / 10
    return r > 0 ? String(format: "+%.1f", r) : String(format: "%.1f", r)
}

func formatF(_ f: Double) -> String {
    f >= 10 ? String(format: "f%.0f", f) : String(format: "f%.1f", f)
}

func formatISO(_ iso: Double) -> String {
    iso.isFinite && iso > 0 ? "\(Int(iso.rounded()))" : "–"
}
