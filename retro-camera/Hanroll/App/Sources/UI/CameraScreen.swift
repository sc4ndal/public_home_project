import HanrollCore
import SwiftUI

struct CameraScreen: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        ZStack(alignment: .top) {
            Theme.bodyBlack.ignoresSafeArea()
            switch model.cameraAuthorization {
            case .denied, .restricted:
                PermissionView()
            default:
                cameraBody
            }
            BannerStack()
                .padding(.horizontal, 12)
                .padding(.top, 4)
        }
        .sheet(isPresented: $model.showAlbum) {
            AlbumView().environmentObject(model)
        }
        .alert("사진 앱에도 저장", isPresented: $model.showICloudNotice) {
            Button("확인", role: .cancel) {}
            Button("저장 안 함") { model.savePhotosEnabled = false }
        } message: {
            Text("찍은 사진을 앱 안 앨범과 함께 사진 앱에도 저장해요(위치 정보는 빼요). 사진 앱의 사진은 기기의 iCloud 사진 설정에 따라 동기화될 수 있어요. 앱은 iCloud 설정을 바꾸지 않아요. 첫 저장 때 '사진 추가' 권한을 물어봐요. 나중에 노출 패널에서 끌 수 있어요.")
        }
    }

    private var cameraBody: some View {
        VStack(spacing: 10) {
            TopReadout()
            ViewfinderView()
                .padding(6)
                .background(
                    RoundedRectangle(cornerRadius: 12)
                        .fill(Theme.leather)
                        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.chrome.opacity(0.25), lineWidth: 1))
                )
                .padding(.horizontal, 12)
                .layoutPriority(1)
            ControlsRow()
            bottomArea
        }
        .padding(.bottom, 8)
    }

    @ViewBuilder private var bottomArea: some View {
        if let panel = model.openPanel {
            Group {
                switch panel {
                case .exposure: ExposurePanel()
                default: PresetPanel(kind: panel)
                }
            }
            .transition(.move(edge: .bottom).combined(with: .opacity))
        } else {
            VStack(spacing: 12) {
                SelectorBar()
                ShutterButton()
            }
            .transition(.opacity)
        }
    }
}

// MARK: 상단 표시

struct TopReadout: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text("롤 \(model.counter.roll)")
                    .font(.caption.weight(.semibold))
                Text(String(format: "%02ld/%ld", model.counter.nextCut, RollCounter.cutsPerRoll))
                    .font(.title3.monospacedDigit().weight(.bold))
                    .foregroundStyle(Theme.readout)
                    .accessibilityLabel("다음 컷 \(model.counter.nextCut), 36컷 중")
                Spacer()
                Text(model.plan.mode.label)
                    .font(.caption.weight(.bold))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Theme.bodyPanel, in: Capsule())
                if model.plan.handheldWarning {
                    Label("손떨림 주의", systemImage: "hand.raised")
                        .font(.caption2)
                        .foregroundStyle(Theme.warning)
                }
            }
            Button {
                withAnimation { model.openPanel = model.openPanel == .exposure ? nil : .exposure }
            } label: {
                HStack(spacing: 12) {
                    readout("센서 ISO", sensorISOText, color: Theme.readout)
                    readout("셔터", shutterText, color: Theme.readout)
                    readout("EV", model.plan.biasEnabled ? formatEV(model.exposure.bias) : "–", color: Theme.readout)
                    readout("가상 f", formatF(model.exposure.virtualAperture), color: Theme.simulated)
                    readout("필름 ISO", "\(Int(model.film.iso))", color: Theme.chrome)
                }
            }
            .buttonStyle(.plain)
            .accessibilityHint("노출 설정을 열어요")
            MeterBar(plan: model.plan)
            if let limit = model.plan.limitText {
                Text(limit).font(.caption2).foregroundStyle(Theme.warning)
            } else if model.plan.limits.contains(.digitalCompensation) {
                Text("센서 한계로 디지털 노출 보정 \(formatEV(model.plan.renderEV)) 적용 중")
                    .font(.caption2).foregroundStyle(Theme.simulated)
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 16)
        .padding(.top, 6)
    }

    private var sensorISOText: String {
        if case .custom(_, let iso) = model.plan.device { return formatISO(iso) }
        return model.meter.map { formatISO($0.iso) } ?? "자동"
    }

    private var shutterText: String {
        if case .custom(let d, _) = model.plan.device { return ExposureMath.shutterLabel(d) }
        return model.meter.map { ExposureMath.shutterLabel($0.duration) } ?? "자동"
    }

    private func readout(_ title: String, _ value: String, color: Color) -> some View {
        VStack(spacing: 1) {
            Text(value).font(.callout.monospacedDigit().weight(.semibold)).foregroundStyle(color)
            Text(title).font(.caption2).foregroundStyle(.white.opacity(0.6))
        }
        .accessibilityElement(children: .combine)
    }
}

/// -3 ~ +3 EV 노출계. 실측(센서)과 시뮬레이션(렌더링) 몫을 구분해 보여 준다.
struct MeterBar: View {
    var plan: ExposurePlan

    var body: some View {
        HStack(spacing: 6) {
            Text("-3").font(.caption2)
            GeometryReader { geo in
                let w = geo.size.width
                ZStack(alignment: .leading) {
                    Capsule().fill(.white.opacity(0.15)).frame(height: 4)
                    ForEach(-3...3, id: \.self) { i in
                        Rectangle().fill(.white.opacity(i == 0 ? 0.8 : 0.35))
                            .frame(width: 1, height: i == 0 ? 10 : 6)
                            .position(x: w * CGFloat(i + 3) / 6, y: geo.size.height / 2)
                    }
                    if let ev = plan.meterEV {
                        Circle().fill(Theme.readout)
                            .frame(width: 9, height: 9)
                            .position(x: w * CGFloat((ev + 3) / 6), y: geo.size.height / 2)
                        if abs(plan.simulatedMeterEV) > 0.05 {
                            Circle().strokeBorder(Theme.simulated, lineWidth: 1.5)
                                .frame(width: 11, height: 11)
                                .position(x: w * CGFloat((min(max(ev - plan.simulatedMeterEV, -3), 3) + 3) / 6), y: geo.size.height / 2)
                        }
                    }
                }
            }
            .frame(height: 12)
            Text("+3").font(.caption2)
        }
        .foregroundStyle(.white.opacity(0.7))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    private var accessibilityText: String {
        guard let ev = plan.meterEV else { return "노출계: 측광 정보 없음" }
        var s = "노출계 \(formatEV(ev)) EV"
        if abs(plan.simulatedMeterEV) > 0.05 { s += ", 그중 시뮬레이션 \(formatEV(plan.simulatedMeterEV)) EV" }
        return s
    }
}

// MARK: 조작 줄

struct ControlsRow: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        HStack(spacing: 22) {
            iconButton(model.flash.symbol, label: model.flash.label,
                       disabled: model.capabilities.flashUnavailableReason != nil) { model.cycleFlash() }
            Button {
                let all = AspectRatio.allCases
                let i = all.firstIndex(of: model.aspect) ?? 0
                model.aspect = all[(i + 1) % all.count]
                Haptics.tick()
            } label: {
                Text(model.aspect.rawValue)
                    .font(.footnote.monospacedDigit().weight(.bold))
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("화면 비율 \(model.aspect.rawValue)")
            iconButton("arrow.triangle.2.circlepath.camera", label: "전면·후면 전환", disabled: false) { model.switchCamera() }
            iconButton("plusminus", label: "노출 설정", disabled: false) {
                withAnimation { model.openPanel = model.openPanel == .exposure ? nil : .exposure }
            }
            Button { model.showAlbum = true } label: {
                ZStack {
                    RoundedRectangle(cornerRadius: 6).fill(Theme.bodyPanel).frame(width: 40, height: 40)
                    Image(systemName: "photo.stack")
                }
                .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("앨범, \(model.records.count)장")
            .uprightIcon(model.orientation)
        }
        .foregroundStyle(.white)
    }

    private func iconButton(_ symbol: String, label: String, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.title3)
                .frame(minWidth: 44, minHeight: 44)
                .opacity(disabled ? 0.35 : 1)
        }
        .accessibilityLabel(label)
        .accessibilityHint(disabled ? "지원되지 않아요" : "")
        .uprightIcon(model.orientation)
    }
}

/// CAMERA · LENS · FILM 선택 버튼
struct SelectorBar: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        HStack(spacing: 10) {
            item("CAMERA", model.body.name, panel: .body)
            item("LENS", model.lens.name, panel: .lens)
            item("FILM", model.film.name, panel: .film)
        }
        .padding(.horizontal, 12)
    }

    private func item(_ title: String, _ value: String, panel: SelectorPanel) -> some View {
        Button {
            withAnimation { model.openPanel = panel }
            Haptics.tick()
        } label: {
            VStack(spacing: 2) {
                Text(title).font(.caption2.weight(.bold)).foregroundStyle(Theme.chrome.opacity(0.7))
                Text(value).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 8))
        }
        .foregroundStyle(.white)
        .accessibilityLabel("\(title) 선택, 현재 \(value)")
    }
}

struct ShutterButton: View {
    @EnvironmentObject var model: AppModel
    @State private var pressed = false

    var body: some View {
        Button { model.shutter() } label: {
            ZStack {
                Circle().fill(Theme.chrome).frame(width: 78, height: 78)
                Circle().strokeBorder(Theme.bodyBlack, lineWidth: 3).frame(width: 66, height: 66)
                Circle().fill(model.canShoot ? Color.white : Color.gray).frame(width: 58, height: 58)
                if model.inFlightCaptures > 0 {
                    ProgressView().tint(.black)
                }
            }
            .scaleEffect(pressed ? 0.94 : 1)
        }
        .buttonStyle(.plain)
        .simultaneousGesture(DragGesture(minimumDistance: 0)
            .onChanged { _ in pressed = true }
            .onEnded { _ in pressed = false })
        .disabled(!model.canShoot)
        .accessibilityLabel("셔터")
        .accessibilityHint(model.canShoot ? "사진을 찍어요" : "지금은 찍을 수 없어요")
    }
}

// MARK: 안내

struct BannerStack: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 6) {
            ForEach(model.banners) { banner in
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: icon(banner.kind))
                    Text(banner.text).font(.footnote).frame(maxWidth: .infinity, alignment: .leading)
                    if let action = banner.action {
                        Button(actionTitle(action)) { model.perform(action, from: banner) }
                            .font(.footnote.weight(.bold))
                    }
                    Button { model.dismiss(banner) } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("닫기")
                }
                .padding(10)
                .foregroundStyle(.white)
                .background(color(banner.kind).opacity(0.92), in: RoundedRectangle(cornerRadius: 10))
            }
        }
        .animation(.easeInOut, value: model.banners)
    }

    private func icon(_ k: Banner.Kind) -> String {
        switch k {
        case .info: return "info.circle"
        case .warning: return "exclamationmark.triangle"
        case .error: return "xmark.octagon"
        }
    }

    private func color(_ k: Banner.Kind) -> Color {
        switch k {
        case .info: return Color(white: 0.25)
        case .warning: return Color(red: 0.55, green: 0.38, blue: 0.08)
        case .error: return Color(red: 0.55, green: 0.12, blue: 0.1)
        }
    }

    private func actionTitle(_ a: BannerAction) -> String {
        switch a {
        case .openSettings: return "설정 열기"
        case .retryDeniedPhotosSaves: return "다시 저장"
        case .openAlbum: return "앨범"
        }
    }
}

struct PermissionView: View {
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "camera.fill").font(.system(size: 44))
            Text("카메라 권한이 필요해요").font(.title3.weight(.bold))
            Text("사진을 찍으려면 카메라 접근을 허용해야 해요. 설정 앱 > 한롤 > 카메라에서 켤 수 있어요. 앱 안 앨범은 권한 없이도 볼 수 있어요.")
                .font(.callout)
                .multilineTextAlignment(.center)
                .foregroundStyle(.white.opacity(0.8))
            Button("설정 열기") {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.accent)
        }
        .foregroundStyle(.white)
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
