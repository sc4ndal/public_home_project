import HanrollCore
import SwiftUI

/// 노출 패널. 위쪽 탭에서 셔터·ISO·EV·가상 조리개·초점을 고르고, 아래 가로 다이얼로 값을 바꾼다.
/// 셔터·ISO는 각각 자동/고정이며, 다이얼을 움직이면 그 값만 고정(수동)으로 바뀐다.
/// 하단 영역의 고정 높이 안에 들어가도록 만들어 뷰파인더와 셔터 위치가 바뀌지 않는다.
struct ExposurePanel: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 4) {
                ForEach(ExposureTab.allCases) { tab in
                    tabButton(tab)
                }
                Button { withAnimation(.easeOut(duration: 0.2)) { model.openPanel = nil } } label: {
                    Image(systemName: "xmark")
                        .font(.footnote.weight(.bold))
                        .frame(width: 34, height: 40)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("노출 패널 닫기")
            }
            HStack(spacing: 6) {
                quickButton
                nudge(up: false)
                ruler
                nudge(up: true)
            }
            .frame(height: 50)
            Text(hint)
                .font(.caption2)
                .foregroundStyle(.white.opacity(0.7))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal, 12)
    }

    // MARK: 탭

    private func tabButton(_ tab: ExposureTab) -> some View {
        let selected = model.exposureTab == tab
        return Button {
            model.exposureTab = tab
            Haptics.tick()
        } label: {
            VStack(spacing: 1) {
                Text(tabValue(tab))
                    .font(.footnote.monospacedDigit().weight(.semibold))
                    .foregroundStyle(tabColor(tab))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                HStack(spacing: 2) {
                    Text(tabTitle(tab)).font(.caption2)
                    if tabIsAuto(tab) {
                        Text("A")
                            .font(.system(size: 8, weight: .heavy))
                            .padding(.horizontal, 2)
                            .background(Color.white.opacity(0.25), in: RoundedRectangle(cornerRadius: 2))
                    }
                }
                .foregroundStyle(.white.opacity(0.65))
                .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 40)
            .background(selected ? Color.white.opacity(0.14) : Color.clear, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(selected ? tabColor(tab).opacity(0.6) : .clear, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(tabTitle(tab)) \(tabValue(tab))\(tabIsAuto(tab) ? ", 자동" : "")")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func tabTitle(_ tab: ExposureTab) -> String {
        switch tab {
        case .shutter: return "셔터"
        case .iso: return "ISO"
        case .ev: return "EV"
        case .aperture: return "가상 f"
        case .focus: return "초점"
        }
    }

    private func tabValue(_ tab: ExposureTab) -> String {
        switch tab {
        case .shutter: return model.currentShutter.map(ExposureMath.shutterLabel) ?? "–"
        case .iso: return model.currentISO.map(formatISO) ?? "–"
        case .ev: return model.plan.biasEnabled ? formatEV(model.exposure.bias) : "–"
        case .aperture: return formatF(model.exposure.virtualAperture)
        case .focus:
            guard let p = model.manualFocusPosition else { return "AF" }
            return "\(Int((p * 100).rounded()))"
        }
    }

    private func tabIsAuto(_ tab: ExposureTab) -> Bool {
        switch tab {
        case .shutter: return model.shutterIsAuto
        case .iso: return model.isoIsAuto
        case .focus: return model.manualFocusPosition == nil
        default: return false
        }
    }

    private func tabColor(_ tab: ExposureTab) -> Color {
        tab == .aperture ? Theme.simulated : Theme.readout
    }

    // MARK: 자동·초기화 버튼

    @ViewBuilder private var quickButton: some View {
        switch model.exposureTab {
        case .shutter:
            pill("자동", on: model.shutterIsAuto, enabled: model.manualExposureSupported) {
                model.setShutterAuto(!model.shutterIsAuto)
            }
            .accessibilityHint(model.shutterIsAuto ? "지금 셔터로 고정해요" : "셔터를 자동으로 되돌려요")
        case .iso:
            pill("자동", on: model.isoIsAuto, enabled: model.manualExposureSupported) {
                model.setISOAuto(!model.isoIsAuto)
            }
            .accessibilityHint(model.isoIsAuto ? "지금 ISO로 고정해요" : "ISO를 자동으로 되돌려요")
        case .ev:
            pill("0", on: abs(model.exposure.bias) < 0.05, enabled: model.plan.biasEnabled) {
                model.setBias(0)
                Haptics.tick()
            }
            .accessibilityLabel("노출 보정 0으로")
        case .aperture:
            pill("개방", on: abs(model.exposure.virtualAperture - model.lens.maxAperture) < 0.05, enabled: true) {
                model.setVirtualAperture(model.lens.maxAperture)
                Haptics.tick()
            }
            .accessibilityLabel("가상 조리개 최대 개방")
        case .focus:
            pill("AF", on: model.manualFocusPosition == nil, enabled: model.capabilities.focus.manualLensPosition) {
                model.setManualFocus(model.manualFocusPosition == nil ? 0.5 : nil)
                Haptics.tick()
            }
            .accessibilityLabel(model.manualFocusPosition == nil ? "수동 초점으로" : "자동 초점으로")
        }
    }

    private func pill(_ title: String, on: Bool, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.caption.weight(.bold))
                .foregroundStyle(on ? Color.black : Color.white)
                .frame(width: 44, height: 34)
                .background(on ? Theme.accent : Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
    }

    // MARK: 한 칸씩

    private func nudge(up: Bool) -> some View {
        Button {
            nudgeValue(up: up)
            Haptics.tick()
            SoundEffects.shared.play(.dial)
        } label: {
            Image(systemName: up ? "chevron.right" : "chevron.left")
                .font(.footnote.weight(.bold))
                .frame(width: 28, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!rulerEnabled)
        .opacity(rulerEnabled ? 1 : 0.35)
        .accessibilityLabel(up ? "한 칸 올리기" : "한 칸 내리기")
    }

    /// 화면에 보이는 가장 작은 단위만큼 바꾼다(ISO 1, 셔터 1/N의 N 1 또는 0.1초, EV 0.1, f 0.1).
    private func nudgeValue(up: Bool) {
        let caps = model.capabilities.exposure
        switch model.exposureTab {
        case .shutter:
            let t = model.currentShutter ?? 1.0 / 60
            model.setShutter(ExposureDial.nudgeShutter(t, faster: !up, caps: caps))
        case .iso:
            let i = model.currentISO ?? 100
            model.setISO(ExposureDial.nudgeISO(i, up: up, caps: caps))
        case .ev:
            guard let r = evRange else { return }
            let next = ((model.exposure.bias * 10).rounded() + (up ? 1 : -1)) / 10
            model.setBias(min(max(next, r.lowerBound), r.upperBound))
        case .aperture:
            let f = model.exposure.virtualAperture
            let step = f >= 10 ? 1.0 : 0.1
            let next = ((f / step).rounded() + (up ? 1 : -1)) * step
            model.setVirtualAperture(min(max(next, model.lens.maxAperture), Self.maxVirtualF))
        case .focus:
            let p = model.manualFocusPosition ?? 0.5
            model.setManualFocus(min(max(((p * 100).rounded() + (up ? 1 : -1)) / 100, 0), 1))
        }
    }

    // MARK: 다이얼

    static let maxVirtualF = 16.0
    private static let iso100 = log2(100.0)

    private var evRange: ClosedRange<Double>? {
        let caps = model.capabilities.exposure
        guard model.plan.biasEnabled, caps.biasRangeValid else { return nil }
        let lo = max(-3, caps.minBias), hi = min(3, caps.maxBias)
        return hi > lo ? lo...hi : nil
    }

    private var rulerEnabled: Bool {
        switch model.exposureTab {
        case .shutter, .iso: return model.manualExposureSupported
        case .ev: return evRange != nil
        case .aperture: return true
        case .focus: return model.capabilities.focus.manualLensPosition
        }
    }

    @ViewBuilder private var ruler: some View {
        let caps = model.capabilities.exposure
        switch model.exposureTab {
        case .shutter:
            // 위치 = log2(초). 정수 위치가 1/1000·1/500… 같은 표준 셔터
            DialRuler(title: "셔터", valueText: tabValue(.shutter),
                      position: log2(max(model.currentShutter ?? 1.0 / 60, 1e-6)),
                      range: ExposureDial.shutterStopRange(caps),
                      majorLabel: Self.shutterTickLabel,
                      dimmed: model.shutterIsAuto, enabled: rulerEnabled) { x in
                model.setShutter(ExposureDial.shutter(fromStops: x, caps: caps))
            }
            .id(ExposureTab.shutter)
        case .iso:
            // 위치 = log2(ISO/100). 정수 위치가 50·100·200·400…
            DialRuler(title: "ISO", valueText: tabValue(.iso),
                      position: log2(max(model.currentISO ?? 100, 1)) - Self.iso100,
                      range: ExposureDial.isoStopRange(caps).map { ($0.lowerBound - Self.iso100)...($0.upperBound - Self.iso100) },
                      majorLabel: { "\(Int((100 * pow(2, $0)).rounded()))" },
                      dimmed: model.isoIsAuto, enabled: rulerEnabled) { x in
                model.setISO(ExposureDial.iso(fromStops: x + Self.iso100, caps: caps))
            }
            .id(ExposureTab.iso)
        case .ev:
            DialRuler(title: "노출 보정", valueText: tabValue(.ev) + " EV",
                      position: model.exposure.bias, range: evRange,
                      majorLabel: { v in v == 0 ? "0" : (v > 0 ? "+\(Int(v))" : "\(Int(v))") },
                      enabled: rulerEnabled) { x in
                model.setBias((x * 10).rounded() / 10)
            }
            .id(ExposureTab.ev)
        case .aperture:
            // 위치 = 2·log2(f). 정수 위치가 1.4·2·2.8·4…
            let lo = 2 * log2(model.lens.maxAperture), hi = 2 * log2(Self.maxVirtualF)
            DialRuler(title: "가상 조리개", valueText: formatF(model.exposure.virtualAperture),
                      position: 2 * log2(max(model.exposure.virtualAperture, 0.5)),
                      range: lo < hi ? lo...hi : nil,
                      majorLabel: Self.apertureTickLabel, tint: Theme.simulated) { x in
                let f = pow(2, x / 2)
                let step = f >= 10 ? 1.0 : 0.1
                model.setVirtualAperture(min(max((f / step).rounded() * step, model.lens.maxAperture), Self.maxVirtualF))
            }
            .id(ExposureTab.aperture)
        case .focus:
            DialRuler(title: "초점 위치", valueText: tabValue(.focus),
                      position: model.manualFocusPosition ?? 0.5, range: 0...1,
                      pointsPerUnit: 320, minorStep: 0.05, majorStep: 0.25,
                      majorLabel: { v in v == 0 ? "가까이" : (v == 1 ? "멀리" : nil) },
                      dimmed: model.manualFocusPosition == nil, enabled: rulerEnabled) { x in
                model.setManualFocus((x * 100).rounded() / 100)
            }
            .id(ExposureTab.focus)
        }
    }

    private static func shutterTickLabel(_ k: Double) -> String? {
        let i = Int(k.rounded())
        if i >= 0 { return "\(1 << min(i, 5))\"" }
        let nominal = [2, 4, 8, 15, 30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000]
        let idx = -i - 1
        return idx < nominal.count ? "1/\(nominal[idx])" : nil
    }

    private static func apertureTickLabel(_ k: Double) -> String? {
        let nominal: [Int: String] = [1: "1.4", 2: "2", 3: "2.8", 4: "4", 5: "5.6", 6: "8", 7: "11", 8: "16"]
        return nominal[Int(k.rounded())]
    }

    // MARK: 설명 한 줄

    private var hint: String {
        switch model.exposureTab {
        case .shutter:
            guard model.manualExposureSupported else { return "이 카메라는 셔터 직접 조절을 지원하지 않아요." }
            if model.shutterIsAuto { return "셔터 자동 · 다이얼을 끌면 셔터를 고정해요" }
            return model.isoIsAuto ? "셔터 고정 · ISO가 밝기를 맞춰요" : "셔터·ISO 고정(수동) · 밝기는 위 노출계를 보세요"
        case .iso:
            guard model.manualExposureSupported else { return "이 카메라는 ISO 직접 조절을 지원하지 않아요." }
            if model.isoIsAuto { return "ISO 자동 · 다이얼을 끌면 ISO를 고정해요" }
            return model.shutterIsAuto ? "ISO 고정 · 셔터가 밝기를 맞춰요" : "셔터·ISO 고정(수동) · 밝기는 위 노출계를 보세요"
        case .ev:
            if model.plan.mode == .manual { return "셔터·ISO를 모두 고정하면 노출 보정은 쓰지 않아요" }
            if evRange == nil { return "이 카메라는 노출 보정을 지원하지 않아요" }
            return "노출 보정 · 오른쪽이 밝게, 왼쪽이 어둡게"
        case .aperture:
            return model.plan.mode == .manual
                ? "가상 조리개 · 흐림·비네팅 근사, 수동에서는 밝기에도 반영(실제 조리개 아님)"
                : "가상 조리개 · 흐림·비네팅 근사(실제 조리개는 그대로예요)"
        case .focus:
            guard model.capabilities.focus.manualLensPosition else { return "이 카메라는 수동 초점을 지원하지 않아요" }
            if model.manualFocusPosition == nil { return "자동 초점 · 화면을 탭해 초점을 맞춰요. 다이얼을 끌면 수동 초점" }
            if let mm = model.capabilities.focus.minimumFocusDistanceMM {
                return "수동 초점 · 빨간 윤곽은 사진에 안 들어가요 · 최소 약 \(mm / 10)cm"
            }
            return "수동 초점 · 빨간 윤곽(피킹)은 사진에 안 들어가요"
        }
    }
}
