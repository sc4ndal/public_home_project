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
            // 자동 초점 / 존 포커스(인물·단체·풍경) / 수동 다이얼
            let enabled = model.capabilities.focus.manualLensPosition
            let zone = currentZone
            Menu {
                Button { model.setManualFocus(nil); Haptics.tick() } label: { Label("자동 초점", systemImage: "viewfinder") }
                Section("존 포커스") {
                    ForEach(ZoneFocus.allCases) { z in
                        Button { model.setZoneFocus(z) } label: { Label(z.label, systemImage: z.symbol) }
                    }
                }
                Button { model.setManualFocus(model.manualFocusPosition ?? 0.5); Haptics.tick() } label: {
                    Label("수동 (다이얼)", systemImage: "dial.low")
                }
            } label: {
                Group {
                    if let zone {
                        Image(systemName: zone.symbol).font(.caption.weight(.bold))
                    } else {
                        Text(model.manualFocusPosition == nil ? "AF" : "MF").font(.caption.weight(.bold))
                    }
                }
                .foregroundStyle(model.manualFocusPosition == nil || zone != nil ? Color.black : Color.white)
                .frame(width: 44, height: 34)
                .background(model.manualFocusPosition == nil || zone != nil ? Theme.accent : Color.white.opacity(0.1),
                            in: RoundedRectangle(cornerRadius: 8))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .disabled(!enabled)
            .opacity(enabled ? 1 : 0.4)
            .accessibilityLabel("초점 방식")
            .accessibilityValue(zone?.label ?? (model.manualFocusPosition == nil ? "자동" : "수동"))
        }
    }

    /// 지금 수동 초점이 존 포커스 눈금 중 하나에 맞아 있으면 그 존
    private var currentZone: ZoneFocus? {
        guard let lp = model.manualFocusPosition else { return nil }
        let minMM = model.capabilities.focus.minimumFocusDistanceMM.map(Double.init)
        return ZoneFocus.allCases.first { abs($0.lensPosition(minimumFocusMM: minMM) - lp) < 0.002 }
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

    /// 한 칸(1/3스톱)씩 바꾼다. 수동 초점은 1%씩.
    private func nudgeValue(up: Bool) {
        let d = up ? 1 : -1
        switch model.exposureTab {
        case .shutter:
            guard let stops = shutterStops else { return }
            let t = model.currentShutter ?? 1.0 / 60
            if let v = stops.step(from: t, by: d, scale: .shutter) { model.setShutter(v) }
        case .iso:
            guard let stops = isoStops else { return }
            let i = model.currentISO ?? 100
            if let v = stops.step(from: i, by: d, scale: .iso) { model.setISO(v) }
        case .ev:
            // EV 칸은 위치 = 값이라 1/3씩 더한다
            guard let r = evStops?.range else { return }
            let next = ((model.exposure.bias * 3).rounded() + Double(d)) / 3
            model.setBias(min(max(next, r.lowerBound), r.upperBound))
        case .aperture:
            guard let stops = apertureStops,
                  let v = stops.step(from: model.exposure.virtualAperture, by: d, scale: .aperture) else { return }
            model.setVirtualAperture(v)
        case .focus:
            let p = model.manualFocusPosition ?? 0.5
            model.setManualFocus(min(max(((p * 100).rounded() + Double(d)) / 100, 0), 1))
        }
    }

    // MARK: 다이얼

    private var shutterStops: DialStops? { ExposureDial.shutterStops(model.capabilities.exposure) }
    private var isoStops: DialStops? { ExposureDial.isoStops(model.capabilities.exposure) }
    private var apertureStops: DialStops? { ExposureDial.apertureStops(maxF: model.lens.maxAperture, minF: model.lens.minF) }

    private var evStops: DialStops? {
        let caps = model.capabilities.exposure
        guard model.plan.biasEnabled, caps.biasRangeValid else { return nil }
        return ExposureDial.evStops(lo: max(-3, caps.minBias), hi: min(3, caps.maxBias))
    }

    private var rulerEnabled: Bool {
        switch model.exposureTab {
        case .shutter, .iso: return model.manualExposureSupported && (model.exposureTab == .shutter ? shutterStops : isoStops) != nil
        case .ev: return evStops != nil
        case .aperture: return (apertureStops?.stops.count ?? 0) > 1
        case .focus: return model.capabilities.focus.manualLensPosition
        }
    }

    @ViewBuilder private var ruler: some View {
        switch model.exposureTab {
        case .shutter:
            // 위치 = 1/3스톱 칸 번호 ÷ 3. 큰 눈금은 1/1000·1/500·1/250·1/125·1/60·1/30…
            let stops = shutterStops
            DialRuler(title: "셔터", valueText: tabValue(.shutter),
                      position: StopScale.shutter.position(of: model.currentShutter ?? 1.0 / 60),
                      range: stops?.range,
                      majorLabel: { Self.majorLabel(.shutter, $0, ExposureMath.shutterLabel) },
                      dimmed: model.shutterIsAuto, enabled: rulerEnabled) { x in
                if let v = stops?.nearest(toPosition: x)?.value { model.setShutter(v) }
            }
            .id(ExposureTab.shutter)
        case .iso:
            let stops = isoStops
            DialRuler(title: "ISO", valueText: tabValue(.iso),
                      position: StopScale.iso.position(of: model.currentISO ?? 100),
                      range: stops?.range,
                      majorLabel: { Self.majorLabel(.iso, $0) { "\(Int($0))" } },
                      dimmed: model.isoIsAuto, enabled: rulerEnabled) { x in
                if let v = stops?.nearest(toPosition: x)?.value { model.setISO(v) }
            }
            .id(ExposureTab.iso)
        case .ev:
            let stops = evStops
            DialRuler(title: "노출 보정", valueText: tabValue(.ev) + " EV",
                      position: model.exposure.bias, range: stops?.range,
                      majorLabel: { v in v == 0 ? "0" : (v > 0 ? "+\(Int(v))" : "\(Int(v))") },
                      enabled: rulerEnabled) { x in
                if let v = stops?.nearest(toPosition: x)?.value { model.setBias(v) }
            }
            .id(ExposureTab.ev)
        case .aperture:
            // 위치 = 1/3스톱 칸 번호 ÷ 3. 큰 눈금은 1.4·2·2.8·4·5.6·8·11·16. 표준값이 아닌 최대 개방(f/1.7)은 따로 칸을 둔다.
            let stops = apertureStops
            DialRuler(title: "가상 조리개", valueText: formatF(model.exposure.virtualAperture),
                      position: StopScale.aperture.position(of: max(model.exposure.virtualAperture, 0.5)),
                      range: (stops?.stops.count ?? 0) > 1 ? stops?.range : nil,
                      majorLabel: { Self.majorLabel(.aperture, $0) { formatF($0).replacingOccurrences(of: "f", with: "") } },
                      extraTicks: (stops?.stops ?? []).filter(\.isExtra).map { ($0.position, formatF($0.value).replacingOccurrences(of: "f", with: "")) },
                      tint: Theme.simulated,
                      enabled: rulerEnabled) { x in
                if let v = stops?.nearest(toPosition: x)?.value { model.setVirtualAperture(v) }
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

    /// 큰 눈금(정수 위치 k = 칸 번호 3k)의 글자
    private static func majorLabel(_ scale: StopScale, _ position: Double, _ text: (Double) -> String) -> String? {
        let i = Int((position * Double(StopScale.stepsPerStop)).rounded())
        guard i >= 0, i < scale.values.count else { return nil }
        return text(scale.values[i])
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
            if evStops == nil { return "이 카메라는 노출 보정을 지원하지 않아요" }
            return "노출 보정 · 오른쪽이 밝게, 왼쪽이 어둡게"
        case .aperture:
            if model.lens.fixedAperture {
                return "\(model.lens.name)는 조리개가 \(formatF(model.lens.maxAperture))로 고정돼 있어요 · 거의 모든 곳이 선명해요"
            }
            let manualNote = model.plan.mode == .manual ? " · 수동에서는 밝기에도 반영" : ""
            if let p = model.depthPlan {
                let distance = p.subjectDistance < 10 ? String(format: "%.1fm", p.subjectDistance) : "멀리"
                let blur = String(format: "%.1f%%", max(p.backgroundBlur, p.subjectBlur) * 100)
                return "피사체 약 \(distance) · 흐림 지름 \(blur)(화면 대각선 대비)\(manualNote)"
            }
            if !model.depthEffectPossible {
                return "이 조리개에서는 배경이 거의 흐려지지 않아요 · 감광·글로만 바뀌어요\(manualNote)"
            }
            return "사람·사물을 찾으면 배경을 흐려요 · 조이면 감광·글로가 줄어요\(manualNote)"
        case .focus:
            guard model.capabilities.focus.manualLensPosition else { return "이 카메라는 수동 초점을 지원하지 않아요" }
            if model.manualFocusPosition == nil { return "자동 초점 · 화면을 탭해 맞춰요 · 왼쪽 AF 버튼에 존 포커스(인물·단체·풍경)" }
            if let zone = currentZone {
                return "존 포커스 \(zone.label) · 거리는 렌즈 위치로 추정한 값이에요"
            }
            if let mm = model.capabilities.focus.minimumFocusDistanceMM {
                return "수동 초점 · 빨간 윤곽은 사진에 안 들어가요 · 최소 약 \(mm / 10)cm"
            }
            return "수동 초점 · 빨간 윤곽(피킹)은 사진에 안 들어가요"
        }
    }
}
