import SwiftUI

/// 가로로 끄는 눈금 다이얼. 가운데 바늘은 고정되고 눈금이 손가락을 따라 움직인다.
/// 위치는 스톱 단위(`position`)이고, 끈 거리를 그대로 `onChange`에 넘긴다. 값을 눈금(1/3스톱)에 맞춰 멈추게 하는 것은
/// 부르는 쪽이 한다(`DialStops.nearest`). 그래서 바늘은 항상 눈금 위에 선다.
/// 오른쪽이 큰 값이다. 손가락을 왼쪽으로 끌면 값이 커진다.
struct DialRuler: View {
    /// 손쉬운 사용 이름
    let title: String
    /// 손쉬운 사용 값
    let valueText: String
    let position: Double
    let range: ClosedRange<Double>?
    /// 1단위(예: 1스톱)가 차지하는 화면 거리
    var pointsPerUnit: CGFloat = 56
    var minorStep: Double = 1.0 / 3
    var majorStep: Double = 1
    var majorLabel: (Double) -> String? = { _ in nil }
    /// 표준 눈금 사이에 따로 두는 칸(예: 렌즈 최대 개방 f/1.7)의 위치와 글자
    var extraTicks: [(position: Double, label: String)] = []
    var tint: Color = Theme.readout
    /// 자동 상태처럼 흐리게 보여 주기(끌면 수동이 된다)
    var dimmed = false
    var enabled = true
    let onChange: (Double) -> Void

    @State private var dragStart: Double?
    @State private var lastTick: Int?

    private var usable: Bool { enabled && range != nil }

    var body: some View {
        Canvas { ctx, size in
            draw(&ctx, size: size)
        }
        .mask(
            LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.12),
                                   .init(color: .black, location: 0.88), .init(color: .clear, location: 1)],
                           startPoint: .leading, endPoint: .trailing)
        )
        .overlay {
            // 바늘은 가장자리 흐림의 영향을 받지 않게 따로 그린다
            Capsule()
                .fill(usable ? (dimmed ? Color.white.opacity(0.8) : tint) : Color.white.opacity(0.3))
                .frame(width: 2.5)
                .padding(.vertical, 2)
                .allowsHitTesting(false)
        }
        .background(Color.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
        .contentShape(Rectangle())
        .gesture(drag, including: usable ? .all : .none)
        .opacity(usable ? 1 : 0.4)
        .accessibilityElement()
        .accessibilityLabel(title)
        .accessibilityValue(valueText)
        .accessibilityAdjustableAction { direction in
            guard usable, let r = range else { return }
            switch direction {
            case .increment: onChange(min(position + minorStep, r.upperBound))
            case .decrement: onChange(max(position - minorStep, r.lowerBound))
            @unknown default: break
            }
        }
    }

    private var drag: some Gesture {
        DragGesture(minimumDistance: 1)
            .onChanged { g in
                guard let r = range else { return }
                let start = dragStart ?? position
                if dragStart == nil { dragStart = start }
                let raw = start - Double(g.translation.width / pointsPerUnit)
                let v = min(max(raw, r.lowerBound), r.upperBound)
                // 작은 눈금을 지날 때마다 딸깍
                let tick = Int((v / minorStep).rounded(.down))
                if let last = lastTick, last != tick {
                    Haptics.tick()
                    SoundEffects.shared.play(.dial)
                }
                lastTick = tick
                onChange(v)
            }
            .onEnded { _ in
                dragStart = nil
                lastTick = nil
            }
    }

    private func draw(_ ctx: inout GraphicsContext, size: CGSize) {
        guard let r = range, minorStep > 0 else { return }
        let mid = size.width / 2
        let ppu = pointsPerUnit
        let halfUnits = Double(size.width / ppu) / 2 + minorStep
        let lo = max(r.lowerBound, position - halfUnits)
        let hi = min(r.upperBound, position + halfUnits)
        let baseY = size.height - 2
        let alpha = dimmed ? 0.55 : 1.0

        // 범위 끝 표시
        for edge in [r.lowerBound, r.upperBound] {
            let x = mid + CGFloat(edge - position) * ppu
            if x >= 0, x <= size.width {
                var p = Path()
                p.move(to: CGPoint(x: x, y: 4))
                p.addLine(to: CGPoint(x: x, y: baseY))
                ctx.stroke(p, with: .color(Theme.warning.opacity(0.6 * alpha)), lineWidth: 1)
            }
        }

        var k = (lo / minorStep).rounded(.up)
        while k * minorStep <= hi + 1e-9 {
            let v = k * minorStep
            let x = mid + CGFloat(v - position) * ppu
            let ratio = v / majorStep
            let isMajor = abs(ratio - ratio.rounded()) < 1e-6
            let h: CGFloat = isMajor ? 14 : 7
            var p = Path()
            p.move(to: CGPoint(x: x, y: baseY - h))
            p.addLine(to: CGPoint(x: x, y: baseY))
            ctx.stroke(p, with: .color(.white.opacity((isMajor ? 0.75 : 0.35) * alpha)), lineWidth: isMajor ? 1.2 : 1)
            if isMajor, let label = majorLabel(v) {
                ctx.draw(Text(label)
                            .font(.system(size: 10, weight: .medium).monospacedDigit())
                            .foregroundColor(.white.opacity(0.65 * alpha)),
                         at: CGPoint(x: x, y: baseY - h - 8))
            }
            k += 1
        }

        for extra in extraTicks where extra.position >= lo - 1e-9 && extra.position <= hi + 1e-9 {
            let x = mid + CGFloat(extra.position - position) * ppu
            var p = Path()
            p.move(to: CGPoint(x: x, y: baseY - 14))
            p.addLine(to: CGPoint(x: x, y: baseY))
            ctx.stroke(p, with: .color(tint.opacity(0.9 * alpha)), lineWidth: 1.2)
            ctx.draw(Text(extra.label)
                        .font(.system(size: 10, weight: .semibold).monospacedDigit())
                        .foregroundColor(tint.opacity(0.9 * alpha)),
                     at: CGPoint(x: x, y: baseY - 14 - 8))
        }
    }
}
