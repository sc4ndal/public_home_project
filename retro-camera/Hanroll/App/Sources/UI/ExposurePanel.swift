import HanrollCore
import SwiftUI

/// 노출 설정. 기본은 EV 보정만, 고급에서 모드·셔터·ISO·가상 조리개·수동 초점.
struct ExposurePanel: View {
    @EnvironmentObject var model: AppModel
    @State private var advanced = false

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Text("EXPOSURE").font(.caption.weight(.bold)).foregroundStyle(Theme.chrome.opacity(0.7))
                Spacer()
                Button { withAnimation { model.openPanel = nil } } label: {
                    Image(systemName: "xmark").frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel("닫기")
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    evSection
                    DisclosureGroup("고급", isExpanded: $advanced) {
                        VStack(alignment: .leading, spacing: 14) {
                            modeSection
                            stopsSection
                            focusSection
                            lensNotes
                        }
                        .padding(.top, 8)
                    }
                    .tint(.white)
                    photosToggle
                }
            }
            .frame(maxHeight: 280)
        }
        .foregroundStyle(.white)
        .padding(12)
        .background(Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal, 12)
    }

    // MARK: EV

    @ViewBuilder private var evSection: some View {
        let caps = model.capabilities.exposure
        let lo = max(-3, caps.minBias), hi = min(3, caps.maxBias)
        if model.plan.biasEnabled && caps.biasRangeValid && hi > lo {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text("노출 보정")
                    Spacer()
                    Text(formatEV(model.exposure.bias) + " EV").monospacedDigit().foregroundStyle(Theme.readout)
                    Button("0") { model.exposure.bias = 0 }
                        .font(.caption.weight(.bold))
                        .frame(minWidth: 44, minHeight: 32)
                        .accessibilityLabel("노출 보정 초기화")
                }
                Slider(value: $model.exposure.bias, in: lo...hi, step: 1.0 / 3)
                    .tint(Theme.accent)
                    .accessibilityValue(formatEV(model.exposure.bias) + " EV")
            }
        } else {
            Text(model.plan.mode == .manual ? "M 모드에서는 노출 보정을 쓰지 않아요." : "이 카메라는 노출 보정을 지원하지 않아요.")
                .font(.footnote).foregroundStyle(.white.opacity(0.7))
        }
    }

    // MARK: 모드

    private var modeSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("노출 모드").font(.footnote.weight(.semibold))
            Picker("노출 모드", selection: $model.exposure.mode) {
                ForEach(model.availableModes, id: \.self) { mode in
                    Text(mode.label).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            if model.availableModes.count == 1 {
                Text("이 카메라는 수동 노출을 지원하지 않아 자동만 쓸 수 있어요.")
                    .font(.caption).foregroundStyle(.white.opacity(0.7))
            }
            Text(modeExplanation).font(.caption).foregroundStyle(.white.opacity(0.7))
        }
    }

    private var modeExplanation: String {
        switch model.plan.mode {
        case .auto: return "카메라가 노출을 정해요. 가상 조리개는 흐림 효과에만 쓰여요."
        case .virtualAperturePriority: return "가상 조리개를 조이면 실제 셔터가 느려져 같은 밝기를 유지해요(실제 조리개는 바뀌지 않아요)."
        case .shutterPriority: return "셔터를 고르면 ISO가 따라가요. 센서 한계를 넘으면 디지털로 보정해요."
        case .manual: return "셔터·ISO는 실제로, 가상 조리개 밝기는 렌더링으로 반영해요."
        }
    }

    // MARK: 단계 다이얼

    @ViewBuilder private var stopsSection: some View {
        let caps = model.capabilities.exposure
        let mode = model.plan.mode
        VStack(alignment: .leading, spacing: 10) {
            StopPicker(title: "가상 조리개", values: ExposureMath.apertureStops(lensMaxAperture: model.lens.maxAperture),
                       selection: $model.exposure.virtualAperture, label: formatF, color: Theme.simulated)
            Text("조리개는 실제로 바뀌지 않아요. 흐림·밝기는 렌더링 근사예요(깊이 정보 미사용).")
                .font(.caption).foregroundStyle(Theme.simulated.opacity(0.85))
            if mode == .shutterPriority || mode == .manual {
                StopPicker(title: "셔터", values: ExposureMath.shutterStops(caps: caps),
                           selection: $model.exposure.shutter, label: ExposureMath.shutterLabel, color: Theme.readout)
            }
            if mode == .manual {
                StopPicker(title: "ISO", values: ExposureMath.isoStops(caps: caps),
                           selection: $model.exposure.iso, label: formatISO, color: Theme.readout)
            }
        }
    }

    // MARK: 초점

    @ViewBuilder private var focusSection: some View {
        let focus = model.capabilities.focus
        if focus.manualLensPosition {
            VStack(alignment: .leading, spacing: 4) {
                Toggle("수동 초점", isOn: Binding(
                    get: { model.manualFocusPosition != nil },
                    set: { model.setManualFocus($0 ? 0.5 : nil) }))
                if let pos = model.manualFocusPosition {
                    Slider(value: Binding(get: { pos }, set: { model.setManualFocus($0) }), in: 0...1)
                        .tint(Theme.accent)
                        .accessibilityLabel("초점 위치")
                    HStack {
                        Text("가까이").font(.caption2)
                        Spacer()
                        Text("멀리").font(.caption2)
                    }
                    .foregroundStyle(.white.opacity(0.6))
                    Text("초점 피킹(빨간 윤곽)은 확인용 표시이며 사진에는 들어가지 않아요.")
                        .font(.caption).foregroundStyle(.white.opacity(0.7))
                }
                if let mm = focus.minimumFocusDistanceMM {
                    Text("최소 초점 거리 약 \(mm / 10)cm").font(.caption).foregroundStyle(.white.opacity(0.7))
                }
            }
        } else {
            Text("이 카메라는 수동 초점을 지원하지 않아요.").font(.caption).foregroundStyle(.white.opacity(0.7))
        }
    }

    // MARK: 렌즈

    @ViewBuilder private var lensNotes: some View {
        if let z = model.zoomPlan {
            VStack(alignment: .leading, spacing: 2) {
                Text("렌즈 \(Int(model.lens.focalLength))mm → \(z.kind == .optical ? "광학" : "디지털 크롭") \(String(format: "%.1f", z.zoomFactor))×")
                if z.clamped {
                    Text("기기 범위를 벗어나 실제 화각은 약 \(Int(z.effectiveFocalLength.rounded()))mm예요.")
                        .foregroundStyle(Theme.warning)
                }
                if z.kind == .digitalCrop {
                    Text("디지털 크롭은 해상도가 줄어요.")
                }
            }
            .font(.caption)
            .foregroundStyle(.white.opacity(0.75))
        }
    }

    private var photosToggle: some View {
        VStack(alignment: .leading, spacing: 2) {
            Toggle("사진 앱에도 저장", isOn: Binding(get: { model.savePhotosEnabled },
                                                set: { model.setSavePhotos($0) }))
            Text("끄면 앱 안 앨범에만 저장돼요. 켜도 위치 정보는 넣지 않아요.")
                .font(.caption).foregroundStyle(.white.opacity(0.7))
        }
    }
}

/// 가로로 넘기는 단계값 선택기
struct StopPicker: View {
    let title: String
    let values: [Double]
    @Binding var selection: Double
    let label: (Double) -> String
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).font(.footnote.weight(.semibold))
                Spacer()
                Text(label(selection)).monospacedDigit().foregroundStyle(color)
            }
            if values.isEmpty {
                Text("이 카메라에서 읽은 범위가 없어요.").font(.caption).foregroundStyle(.white.opacity(0.7))
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(values, id: \.self) { v in
                            let selected = abs(log2(v / max(selection, 1e-9))) < 0.05
                            Button {
                                selection = v
                                Haptics.tick()
                                SoundEffects.shared.play(.dial)
                            } label: {
                                Text(label(v))
                                    .font(.caption.monospacedDigit().weight(selected ? .bold : .regular))
                                    .padding(.horizontal, 8)
                                    .frame(minHeight: 36)
                                    .background(selected ? color.opacity(0.3) : Color.white.opacity(0.08),
                                                in: RoundedRectangle(cornerRadius: 6))
                            }
                            .accessibilityLabel("\(title) \(label(v))")
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }
                }
            }
        }
    }
}
