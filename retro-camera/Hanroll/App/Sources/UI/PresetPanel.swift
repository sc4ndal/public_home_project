import HanrollCore
import SwiftUI

/// CAMERA · LENS · FILM 선택 패널. 하단 영역을 대체해 뷰파인더를 가리지 않는다.
struct PresetPanel: View {
    @EnvironmentObject var model: AppModel
    let kind: SelectorPanel

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Text(title).font(.caption.weight(.bold)).foregroundStyle(Theme.chrome.opacity(0.7))
                Spacer()
                Button {
                    model.toggleFavorite(currentID)
                } label: {
                    Image(systemName: model.favorites.contains(currentID) ? "star.fill" : "star")
                        .foregroundStyle(Theme.accent)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel(model.favorites.contains(currentID) ? "즐겨찾기 해제" : "즐겨찾기")
                Button {
                    withAnimation { model.openPanel = nil }
                } label: {
                    Image(systemName: "xmark").frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel("닫기")
            }
            HStack(spacing: 8) {
                Button { model.cycle(kind, by: -1) } label: {
                    Image(systemName: "chevron.left").font(.title2).frame(minWidth: 44, minHeight: 64)
                }
                .accessibilityLabel("이전")
                VStack(spacing: 4) {
                    Text(currentName).font(.title3.weight(.bold))
                    Text(currentSummary)
                        .font(.footnote)
                        .foregroundStyle(.white.opacity(0.75))
                        .multilineTextAlignment(.center)
                        .lineLimit(3)
                        .minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .combine)
                Button { model.cycle(kind, by: 1) } label: {
                    Image(systemName: "chevron.right").font(.title2).frame(minWidth: 44, minHeight: 64)
                }
                .accessibilityLabel("다음")
            }
            .gesture(DragGesture(minimumDistance: 30).onEnded { v in
                if v.translation.width < -30 { model.cycle(kind, by: 1) }
                if v.translation.width > 30 { model.cycle(kind, by: -1) }
            })
            HStack(spacing: 14) {
                ForEach(keyNumbers, id: \.0) { item in
                    VStack(spacing: 1) {
                        Text(item.1).font(.callout.monospacedDigit().weight(.semibold)).foregroundStyle(Theme.readout)
                        Text(item.0).font(.caption2).foregroundStyle(.white.opacity(0.6))
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            Text("\(model.body.name) · \(model.lens.name) · \(model.film.name)")
                .font(.caption2)
                .foregroundStyle(.white.opacity(0.55))
        }
        .foregroundStyle(.white)
        .padding(12)
        .background(Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal, 12)
    }

    private var title: String {
        switch kind {
        case .body: return "CAMERA"
        case .lens: return "LENS"
        case .film: return "FILM"
        case .exposure: return "EXPOSURE"
        }
    }

    private var currentID: String {
        switch kind {
        case .body: return model.body.id
        case .lens: return model.lens.id
        case .film, .exposure: return model.film.id
        }
    }

    private var currentName: String {
        switch kind {
        case .body: return model.body.name
        case .lens: return model.lens.name
        case .film, .exposure: return model.film.name
        }
    }

    private var currentSummary: String {
        switch kind {
        case .body: return model.body.summary
        case .lens: return model.lens.summary
        case .film, .exposure: return model.film.summary
        }
    }

    /// 핵심 수치 2~4개
    private var keyNumbers: [(String, String)] {
        switch kind {
        case .body:
            let b = model.body
            return [("색온도", String(format: "%+.0fK", b.temperatureShift)),
                    ("대비", String(format: "%.2f", b.contrast)),
                    ("채도", String(format: "%.2f", b.saturation))]
        case .lens:
            let l = model.lens
            var items = [("초점거리", "\(Int(l.focalLength))mm"), ("최대 조리개(가상)", formatF(l.maxAperture))]
            if let z = model.zoomPlan {
                items.append(("구현", z.kind == .optical ? "광학" : "디지털 크롭"))
                if z.clamped { items.append(("실제", "\(Int(z.effectiveFocalLength.rounded()))mm")) }
            }
            return items
        case .film, .exposure:
            let f = model.film
            return [("ISO", "\(Int(f.iso))"),
                    ("입자", String(format: "%.0f%%", f.grainIntensity * 100)),
                    ("할레이션", String(format: "%.0f%%", f.halation * 100))]
        }
    }
}
