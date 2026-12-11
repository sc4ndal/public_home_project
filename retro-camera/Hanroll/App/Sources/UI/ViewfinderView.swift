import HanrollCore
import MetalKit
import SwiftUI
import UIKit

/// MTKView를 감싸고 탭(초점)·길게 누르기(초점·노출 고정, 구현 가정) 위치를 넘겨준다.
struct MetalViewfinder: UIViewRepresentable {
    let renderer: PreviewRenderer
    var onTap: (CGPoint, CGSize) -> Void
    var onLongPress: (CGPoint, CGSize) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> MTKView {
        let view = MTKView(frame: .zero, device: SharedCI.metalDevice)
        renderer.configure(view)
        view.isAccessibilityElement = true
        view.accessibilityLabel = "뷰파인더"
        view.accessibilityHint = "두 번 탭하면 가운데에 초점을 맞춰요."
        view.accessibilityTraits = .allowsDirectInteraction
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped(_:)))
        let long = UILongPressGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.longPressed(_:)))
        long.minimumPressDuration = 0.5
        view.addGestureRecognizer(tap)
        view.addGestureRecognizer(long)
        return view
    }

    func updateUIView(_ uiView: MTKView, context: Context) {
        context.coordinator.parent = self
    }

    final class Coordinator: NSObject {
        var parent: MetalViewfinder
        init(_ parent: MetalViewfinder) { self.parent = parent }

        @objc func tapped(_ g: UITapGestureRecognizer) {
            guard let v = g.view else { return }
            parent.onTap(g.location(in: v), v.bounds.size)
        }

        @objc func longPressed(_ g: UILongPressGestureRecognizer) {
            guard g.state == .began, let v = g.view else { return }
            parent.onLongPress(g.location(in: v), v.bounds.size)
        }
    }
}

struct ViewfinderView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Color.black
                MetalViewfinder(renderer: model.renderer,
                                onTap: { p, size in model.tapFocus(at: p, viewSize: size, lock: false) },
                                onLongPress: { p, size in model.tapFocus(at: p, viewSize: size, lock: true) })
                if model.gridEnabled {
                    ThirdsGrid()
                        .stroke(Color.white.opacity(0.45), lineWidth: 0.7)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
                if let marker = model.focusMarker {
                    FocusSquare(event: model.focusEvent, locked: model.focusLocked)
                        .position(marker)
                        .allowsHitTesting(false)
                }
                VStack {
                    HStack {
                        if model.focusLocked {
                            Button { model.unlockFocus() } label: {
                                Label("초점·노출 고정", systemImage: "lock.fill")
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, 8).padding(.vertical, 4)
                                    .background(Theme.accent.opacity(0.85), in: Capsule())
                                    .foregroundStyle(.black)
                            }
                            .accessibilityHint("탭하면 고정을 풀어요")
                        }
                        Spacer()
                        if model.capabilities.isSimulated {
                            Text("시뮬레이터 샘플 장면")
                                .font(.caption2)
                                .padding(4)
                                .background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 4))
                        }
                    }
                    Spacer()
                    if model.ndFilter != .none, model.longExposureRun == nil, let p = model.longExposurePlan {
                        HStack {
                            Text(LongExposure.describe(p, filter: model.ndFilter))
                                .font(.caption2)
                                .lineLimit(2)
                                .padding(4)
                                .background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 4))
                            Spacer(minLength: 0)
                        }
                    }
                    HStack {
                        if model.manualFocusPosition != nil {
                            Text("수동 초점 · 피킹")
                                .font(.caption2)
                                .padding(4)
                                .background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 4))
                        }
                        if let depth = depthBadge {
                            Text(depth)
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(Theme.simulated)
                                .lineLimit(1)
                                .padding(4)
                                .background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 4))
                                .accessibilityLabel("가상 조리개 심도: \(depth)")
                        }
                        Spacer()
                        Text(model.compositeMode == .halfFrame ? "하프" : model.aspect.label)
                            .font(.caption2.monospacedDigit())
                            .padding(4)
                            .background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 4))
                    }
                }
                .padding(8)
                .foregroundStyle(.white)
                if model.dateStampEnabled {
                    DateStampPreview(shortSide: min(geo.size.width, geo.size.height))
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
                        .allowsHitTesting(false)
                }
                if model.compositeMode != nil {
                    CompositeBadge()
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                        .padding(.top, 34)
                }
                if let left = model.selfTimerCountdown {
                    Text("\(left)")
                        .font(.system(size: 96, weight: .heavy, design: .rounded).monospacedDigit())
                        .foregroundStyle(.white)
                        .shadow(radius: 6)
                        .contentTransition(.numericText())
                        .allowsHitTesting(false)
                        .accessibilityLabel("셀프 타이머 \(left)초")
                }
                if let run = model.longExposureRun {
                    LongExposureOverlay(run: run) { model.cancelLongExposure() }
                }
                overlayMessage
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .aspectRatio(1 / model.captureAspect.longOverShort, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 6))
    }

    /// 가상 조리개가 실제로 흐림을 만들고 있는지 보여 준다(흐림이 보일 수 없는 조합이면 숨김).
    private var depthBadge: String? {
        guard model.depthEffectPossible, model.longExposureRun == nil else { return nil }
        let f = formatF(model.exposure.virtualAperture)
        guard let p = model.depthPlan else { return "\(f) · 피사체 찾는 중" }
        let blur = String(format: "%.1f%%", max(p.backgroundBlur, p.subjectBlur) * 100)
        let distance = p.subjectDistance < 10 ? String(format: "%.1fm", p.subjectDistance) : "멀리"
        return "\(f) · 흐림 \(blur) · \(distance)"
    }

    @ViewBuilder private var overlayMessage: some View {
        switch model.sessionState {
        case .interrupted(let message), .failed(let message):
            Text(message)
                .font(.callout)
                .multilineTextAlignment(.center)
                .padding()
                .background(.black.opacity(0.7), in: RoundedRectangle(cornerRadius: 8))
                .padding()
        case .idle where model.cameraAuthorization == .authorized:
            ProgressView().tint(.white)
        default:
            EmptyView()
        }
    }
}

/// 3×3 구도선(삼분할). 뷰파인더에만 그리고 사진에는 들어가지 않는다.
struct ThirdsGrid: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        for i in 1...2 {
            let x = rect.minX + rect.width * CGFloat(i) / 3
            let y = rect.minY + rect.height * CGFloat(i) / 3
            p.move(to: CGPoint(x: x, y: rect.minY))
            p.addLine(to: CGPoint(x: x, y: rect.maxY))
            p.move(to: CGPoint(x: rect.minX, y: y))
            p.addLine(to: CGPoint(x: rect.maxX, y: y))
        }
        return p
    }
}

struct FocusSquare: View {
    var event: FocusEvent?
    var locked: Bool

    var color: Color {
        switch event {
        case .succeeded: return .green
        case .failed: return Theme.warning
        case .exposureOnly: return Theme.simulated
        default: return Theme.accent
        }
    }

    var label: String {
        switch event {
        case .succeeded: return locked ? "초점 고정" : "초점 맞음"
        case .failed: return "초점 실패"
        case .exposureOnly: return "노출만 맞춤"
        default: return "초점 맞추는 중"
        }
    }

    var body: some View {
        VStack(spacing: 4) {
            Rectangle()
                .strokeBorder(color, lineWidth: 1.5)
                .frame(width: 72, height: 72)
            Text(label)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(color)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }
}

/// 장노출 중 진행 표시. 셔터를 다시 누르면 그때까지 모은 것으로 끝내고, 취소하면 버린다.
struct LongExposureOverlay: View {
    let run: LongExposureRun
    let cancel: () -> Void

    private var title: String {
        guard run.bulbCorrectSeconds != nil else { return "\(run.filter.shortLabel) 장노출" }
        return run.filter == .none ? "벌브" : "벌브 · \(run.filter.shortLabel)"
    }

    var body: some View {
        TimelineView(.periodic(from: run.startedAt, by: 0.1)) { context in
            let elapsed = min(max(context.date.timeIntervalSince(run.startedAt), 0), run.seconds)
            VStack(spacing: 8) {
                Text(title)
                    .font(.caption.weight(.bold))
                ProgressView(value: elapsed, total: max(run.seconds, 0.01))
                    .tint(Theme.accent)
                    .frame(width: 160)
                if let correct = run.bulbCorrectSeconds {
                    // 누른 시간 대비 적정 노출: + 밝게, − 어둡게
                    let ev = Bulb.gainEV(heldSeconds: max(elapsed, 1.0 / 30), frameShutter: correct, ndStops: 0)
                    Text(String(format: "%.1f초 · 적정 %@ · %+.1f스톱", elapsed, ExposureMath.shutterLabel(correct), ev))
                        .font(.caption.monospacedDigit())
                    Text("움직이지 마세요 · 셔터를 떼면 끝나요(최대 \(Int(Bulb.maxSeconds))초)")
                        .font(.caption2)
                        .multilineTextAlignment(.center)
                } else {
                    Text(String(format: "%.1f / %.1f초", elapsed, run.seconds))
                        .font(.caption.monospacedDigit())
                    Text("움직이지 마세요 · 셔터를 다시 누르면 여기서 끝내요")
                        .font(.caption2)
                        .multilineTextAlignment(.center)
                }
                Button("취소", action: cancel)
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.bordered)
                    .tint(.white)
            }
            .padding(12)
            .background(.black.opacity(0.65), in: RoundedRectangle(cornerRadius: 10))
            .foregroundStyle(.white)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("장노출 \(Int(elapsed))초, 전체 \(Int(run.seconds.rounded()))초")
        }
    }
}

/// 날짜 각인 미리보기(뷰파인더에만). 실제 사진에서는 필름 앞 빛으로 더해져 번짐·입자를 받는다.
struct DateStampPreview: View {
    var shortSide: CGFloat
    @State private var now = Date()

    var body: some View {
        let height = shortSide * CGFloat(DateStamp.heightFraction)
        let c = DateStamp.linearColor
        Text(DateStamp.text(for: now))
            .font(.custom(DateStampRenderer.lcdFontName, size: height * 1.45))
            .foregroundStyle(Color(.sRGBLinear, red: c[0], green: c[1], blue: c[2]))
            .shadow(color: Color(.sRGBLinear, red: c[0], green: c[1], blue: c[2]).opacity(0.8), radius: height * 0.25)
            .padding(.trailing, shortSide * CGFloat(DateStamp.marginFraction))
            .padding(.bottom, shortSide * CGFloat(DateStamp.marginFraction))
            .accessibilityHidden(true)
            .onReceive(Timer.publish(every: 60, on: .main, in: .common).autoconnect()) { now = $0 }
    }
}

/// 다중 노출·하프 프레임 진행 표시와 첫 장 버리기
struct CompositeBadge: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        let mode = model.compositeMode ?? .multipleExposure
        HStack(spacing: 6) {
            Image(systemName: mode == .halfFrame ? "rectangle.split.2x1" : "square.on.square")
            Text("\(mode.label) · \(model.hasHeldFrame ? "2" : "1")/2")
                .monospacedDigit()
            if model.hasHeldFrame {
                Button { model.discardHeldFrame() } label: {
                    Image(systemName: "xmark.circle.fill")
                }
                .accessibilityLabel("첫 장 버리기")
            }
        }
        .font(.caption.weight(.semibold))
        .padding(.horizontal, 8).padding(.vertical, 4)
        .background(.black.opacity(0.55), in: Capsule())
        .foregroundStyle(.white)
    }
}
