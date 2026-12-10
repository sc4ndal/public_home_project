import HanrollCore
import SwiftUI

/// 렌즈·필름 자세히 보기. 하단의 고정 높이 영역 안에 들어가 뷰파인더와 셔터 위치를 바꾸지 않는다.
/// 좌우로 밀거나 ‹ › 로 넘기고, ★ 로 즐겨찾기한다.
struct PresetPanel: View {
    @EnvironmentObject var model: AppModel
    let kind: SelectorPanel

    var body: some View {
        VStack(spacing: 2) {
            HStack(spacing: 6) {
                Text(kind == .lens ? "LENS" : "FILM")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Theme.chrome.opacity(0.7))
                Text(positionText)
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.white.opacity(0.5))
                if kind == .lens, model.lens.camera == .front {
                    PresetBadge(text: "전면 전용")
                }
                if kind == .film, model.look.saturation == 0 {
                    PresetBadge(text: "흑백")
                }
                Spacer()
                Button { model.toggleFavorite(currentID) } label: {
                    Image(systemName: isFavorite ? "star.fill" : "star")
                        .foregroundStyle(Theme.accent)
                        .frame(width: 40, height: 30)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(isFavorite ? "즐겨찾기 해제" : "즐겨찾기")
                Button { withAnimation(.easeOut(duration: 0.2)) { model.openPanel = nil } } label: {
                    Image(systemName: "xmark")
                        .font(.footnote.weight(.bold))
                        .frame(width: 40, height: 30)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("닫기")
            }
            HStack(spacing: 2) {
                arrow(-1)
                VStack(spacing: 2) {
                    Text(currentName)
                        .font(.headline)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(currentSummary)
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.75))
                        .multilineTextAlignment(.center)
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                    if let reference = currentReference {
                        Text("참고: \(reference)")
                            .font(.caption2)
                            .foregroundStyle(Theme.chrome.opacity(0.7))
                            .lineLimit(1)
                            .minimumScaleFactor(0.75)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(Rectangle())
                .accessibilityElement(children: .combine)
                .accessibilityAdjustableAction { direction in
                    switch direction {
                    case .increment: model.cycle(kind, by: 1)
                    case .decrement: model.cycle(kind, by: -1)
                    @unknown default: break
                    }
                }
                arrow(1)
            }
            .frame(maxHeight: .infinity)
            .gesture(DragGesture(minimumDistance: 24).onEnded { v in
                guard abs(v.translation.width) > abs(v.translation.height) else { return }
                if v.translation.width < -30 { model.cycle(kind, by: 1) }
                if v.translation.width > 30 { model.cycle(kind, by: -1) }
            })
            keyNumbersLine
                .frame(height: 22)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal, 12)
    }

    private func arrow(_ step: Int) -> some View {
        Button { model.cycle(kind, by: step) } label: {
            Image(systemName: step < 0 ? "chevron.left" : "chevron.right")
                .font(.title3.weight(.semibold))
                .frame(width: 36, height: 50)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(step < 0 ? "이전" : "다음")
    }

    // MARK: 현재 값

    private var ids: [String] {
        kind == .lens ? model.availableLenses.map(\.id) : model.catalog.looks.map(\.id)
    }

    private var currentID: String { kind == .lens ? model.lens.id : model.look.id }
    private var isFavorite: Bool { model.favorites.contains(currentID) }
    private var currentName: String { kind == .lens ? model.lens.name : model.look.name }
    private var currentSummary: String { kind == .lens ? model.lens.summary : model.look.summary }
    /// 값을 가져온 실제 렌즈·필름
    private var currentReference: String? { kind == .lens ? model.lens.reference : model.look.reference }

    private var positionText: String {
        guard let i = ids.firstIndex(of: currentID) else { return "" }
        return "\(i + 1)/\(ids.count)"
    }

    /// 핵심 수치를 한 줄로
    private var keyNumbersLine: some View {
        let items = keyNumbers
        return HStack(spacing: 12) {
            ForEach(items.indices, id: \.self) { i in
                (Text(items[i].0 + " ").foregroundColor(.white.opacity(0.6))
                    + Text(items[i].1).foregroundColor(Theme.readout))
                    .font(.caption.monospacedDigit())
                    .lineLimit(1)
            }
        }
        .minimumScaleFactor(0.8)
        .accessibilityElement(children: .combine)
    }

    private var keyNumbers: [(String, String)] {
        switch kind {
        case .lens:
            let l = model.lens
            let aperture = l.fixedAperture
                ? formatF(l.maxAperture) + " 고정"
                : formatF(l.maxAperture) + "–" + String(format: "%g", l.minF)
            var items = [("초점거리", "\(Int(l.focalLength))mm"), ("조리개", aperture)]
            if let v = l.vignetteEV { items.append(("감광", String(format: "%.1fEV", v))) }
            if let z = model.zoomPlan {
                items.append(("구현", z.kind == .optical ? "광학" : "디지털 크롭"))
                if z.clamped { items.append(("실제", "\(Int(z.effectiveFocalLength.rounded()))mm")) }
            }
            return items
        default:
            let f = model.look
            let grain = f.printGrainIndex.map { "PGI \(Int($0))" } ?? f.rmsGranularity.map { "RMS \(Int($0))" } ?? "추정"
            let light = f.balanceKelvin.map { "\(Int($0))K" } ?? "–"
            return [("ISO", "\(Int(f.iso))"),
                    ("입자", grain),
                    ("광원", light),
                    ("대비", String(format: "%.2f", f.contrast))]
        }
    }
}

struct PresetBadge: View {
    var text: String

    var body: some View {
        Text(text)
            .font(.system(size: 10, weight: .bold))
            .padding(.horizontal, 5)
            .padding(.vertical, 1)
            .background(Theme.simulated.opacity(0.25), in: Capsule())
            .foregroundStyle(Theme.simulated)
    }
}
