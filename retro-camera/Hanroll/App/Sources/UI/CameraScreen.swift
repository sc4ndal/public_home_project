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
            Text("찍은 사진을 앱 안 앨범과 함께 사진 앱에도 저장해요(위치 정보는 빼요). 사진 앱의 사진은 기기의 iCloud 사진 설정에 따라 동기화될 수 있어요. 앱은 iCloud 설정을 바꾸지 않아요. 첫 저장 때 '사진 추가' 권한을 물어봐요. 나중에 앨범 화면 위쪽에서 끌 수 있어요.")
        }
    }

    /// 위에서 아래로 표시창 → 뷰파인더 창 → 하단 영역(고정 높이) → 셔터 줄(고정 높이).
    /// 뷰파인더 창은 남은 공간을 채우고, 화면 비율이 바뀌면 창 안의 사진 영역만 바뀐다.
    /// 그래서 비율을 바꾸거나 패널을 열어도 버튼과 셔터 위치가 움직이지 않는다.
    private var cameraBody: some View {
        VStack(spacing: 8) {
            TopReadout()
            ZStack {
                RoundedRectangle(cornerRadius: 12)
                    .fill(Theme.leather)
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.chrome.opacity(0.25), lineWidth: 1))
                ViewfinderView()
                    .padding(6)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(.horizontal, 12)
            bottomTray
                .frame(height: CameraLayout.trayHeight)
            ShutterRow()
                .frame(height: CameraLayout.shutterRowHeight)
        }
        .padding(.bottom, 6)
    }

    @ViewBuilder private var bottomTray: some View {
        ZStack {
            switch model.openPanel {
            case .exposure?:
                ExposurePanel().transition(.opacity)
            case let panel?:
                PresetPanel(kind: panel).transition(.opacity)
            case nil:
                QuickPicker().transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.18), value: model.openPanel)
    }
}

enum CameraLayout {
    /// 하단 영역 높이. 노출 다이얼·렌즈·필름 패널이 모두 이 안에 들어간다.
    static let trayHeight: CGFloat = 128
    static let shutterRowHeight: CGFloat = 84
}

// MARK: 상단 표시

/// 롤·컷, 노출 모드, 셔터·ISO·EV·가상 f·필름 값. 값을 누르면 아래에 그 항목의 다이얼이 열린다.
/// 경고 줄은 늘 한 줄 높이를 차지해서 경고가 생기거나 사라져도 아래 화면이 밀리지 않는다.
struct TopReadout: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 4) {
            HStack(alignment: .center, spacing: 8) {
                Text("롤 \(model.counter.roll)")
                    .font(.caption.weight(.semibold))
                Text(String(format: "%02ld/%ld", model.counter.nextCut, RollCounter.cutsPerRoll))
                    .font(.title3.monospacedDigit().weight(.bold))
                    .foregroundStyle(Theme.readout)
                    .accessibilityLabel("다음 컷 \(model.counter.nextCut), 36컷 중")
                Spacer()
                if model.plan.handheldWarning {
                    Label("손떨림 주의", systemImage: "hand.raised")
                        .font(.caption2)
                        .foregroundStyle(Theme.warning)
                }
                Button { model.toggleExposurePanel(.shutter) } label: {
                    Text(model.plan.mode.label)
                        .font(.caption.weight(.bold))
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(model.plan.mode == .auto ? Theme.bodyPanel : Theme.accent.opacity(0.85), in: Capsule())
                        .foregroundStyle(model.plan.mode == .auto ? Color.white : Color.black)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("노출 모드 \(model.plan.mode.label)")
                .accessibilityHint("노출 다이얼을 열어요")
            }
            .frame(height: 28)
            HStack(spacing: 4) {
                readout(.shutter, "셔터", model.currentShutter.map(ExposureMath.shutterLabel) ?? "자동",
                        auto: model.shutterIsAuto)
                readout(.iso, "ISO", model.currentISO.map(formatISO) ?? "자동", auto: model.isoIsAuto)
                readout(.ev, "EV", model.plan.biasEnabled ? formatEV(model.exposure.bias) : "–")
                readout(.aperture, "가상 f", formatF(model.exposure.virtualAperture), color: Theme.simulated)
                filmReadout
            }
            MeterBar(plan: model.plan)
            Text(statusText)
                .font(.caption2)
                .foregroundStyle(statusColor)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity)
                .frame(height: 14)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 12)
        .padding(.top, 4)
    }

    private var statusText: String {
        if let limit = model.plan.limitText { return limit }
        if model.plan.limits.contains(.digitalCompensation) {
            return "센서 한계로 디지털 노출 보정 \(formatEV(model.plan.renderEV)) 적용 중"
        }
        return " "
    }

    private var statusColor: Color {
        model.plan.limitText != nil ? Theme.warning : Theme.simulated
    }

    private func isOpen(_ tab: ExposureTab) -> Bool {
        model.openPanel == .exposure && model.exposureTab == tab
    }

    private func readout(_ tab: ExposureTab, _ title: String, _ value: String,
                         color: Color = Theme.readout, auto: Bool = false) -> some View {
        Button { model.toggleExposurePanel(tab) } label: {
            ReadoutCell(title: title, value: value, color: color, auto: auto, selected: isOpen(tab))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(title) \(value)\(auto ? ", 자동" : "")")
        .accessibilityHint(isOpen(tab) ? "다이얼을 닫아요" : "\(title) 다이얼을 열어요")
    }

    private var filmReadout: some View {
        Button {
            model.openPanel = model.openPanel == .film ? nil : .film
            Haptics.tick()
        } label: {
            ReadoutCell(title: model.pushPull == 0 ? "필름" : "필름 EI", value: "\(Int(model.exposureIndex))",
                        color: model.pushPull == 0 ? Theme.chrome : Theme.accent, auto: false,
                        selected: model.openPanel == .film)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("필름 \(model.look.name)")
        .accessibilityHint("필름 고르기를 열어요")
    }
}

struct ReadoutCell: View {
    var title: String
    var value: String
    var color: Color
    var auto: Bool
    var selected: Bool

    var body: some View {
        VStack(spacing: 1) {
            Text(value)
                .font(.callout.monospacedDigit().weight(.semibold))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            HStack(spacing: 2) {
                Text(title).font(.caption2)
                if auto {
                    Text("A")
                        .font(.system(size: 8, weight: .heavy))
                        .padding(.horizontal, 2)
                        .background(Color.white.opacity(0.25), in: RoundedRectangle(cornerRadius: 2))
                }
            }
            .foregroundStyle(.white.opacity(0.6))
            .lineLimit(1)
        }
        .frame(maxWidth: .infinity, minHeight: 40)
        .background(selected ? Color.white.opacity(0.14) : Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(selected ? color.opacity(0.6) : .clear, lineWidth: 1))
        .contentShape(Rectangle())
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
                            .position(x: w * CGFloat((min(max(ev, -3), 3) + 3) / 6), y: geo.size.height / 2)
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

// MARK: 하단 기본 화면: 렌즈·필름 바로 고르기

/// 렌즈 칩과 필름 칩을 한 번에 보여 준다. 칩을 누르면 바로 바뀌고, 왼쪽 LENS·FILM을 누르면 자세히 보기가 열린다.
struct QuickPicker: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 6) {
                header("LENS", panel: .lens)
                // 후면은 렌즈가 7종이라 필름처럼 가로로 넘겨 고른다.
                ScrollViewReader { proxy in
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(model.availableLenses, id: \.id) { lens in
                                chip(lens.name, selected: lens.id == model.lens.id,
                                     favorite: model.favorites.contains(lens.id)) { model.selectLens(lens.id) }
                                    .id(lens.id)
                            }
                        }
                    }
                    .onAppear { proxy.scrollTo(model.lens.id, anchor: .center) }
                    .onChange(of: model.lens.id) { id in
                        withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .center) }
                    }
                }
            }
            HStack(spacing: 6) {
                header("FILM", panel: .film)
                ScrollViewReader { proxy in
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(model.catalog.looks, id: \.id) { look in
                                chip(look.name, selected: look.id == model.lookID,
                                     favorite: model.favorites.contains(look.id)) { model.selectLook(look.id) }
                                    .id(look.id)
                            }
                        }
                    }
                    .onAppear { proxy.scrollTo(model.lookID, anchor: .center) }
                    .onChange(of: model.lookID) { id in
                        withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .center) }
                    }
                }
            }
            Text("\(model.lens.name) · \(model.look.name) — \(model.look.summary)")
                .font(.caption2)
                .foregroundStyle(.white.opacity(0.6))
                .lineLimit(1)
                .minimumScaleFactor(0.85)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityHidden(true)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func header(_ title: String, panel: SelectorPanel) -> some View {
        Button {
            model.openPanel = panel
            Haptics.tick()
        } label: {
            VStack(spacing: 1) {
                Text(title).font(.caption2.weight(.bold))
                Image(systemName: "info.circle").font(.system(size: 10))
            }
            .foregroundStyle(Theme.chrome.opacity(0.75))
            .frame(width: 44, height: 40)
            .background(Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(title) 자세히 보기")
    }

    private func chip(_ name: String, selected: Bool, favorite: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 2) {
                if favorite {
                    Image(systemName: "star.fill").font(.system(size: 8)).foregroundStyle(Theme.accent)
                }
                Text(name)
                    .font(.footnote.weight(selected ? .bold : .regular))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .padding(.horizontal, 10)
            .frame(minWidth: 44, minHeight: 40)
            .frame(maxWidth: .infinity)
            .foregroundStyle(selected ? Color.black : Color.white)
            .background(selected ? Theme.readout : Theme.bodyPanel, in: RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

// MARK: 셔터 줄

/// [플래시][비율][렌즈 필터]  (셔터)  [구도선][전환][앨범]. 패널이 열려 있어도 늘 같은 자리에 있다.
/// 노출 보정(EV)은 위쪽 EV 칸을 눌러 연다.
struct ShutterRow: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        HStack(spacing: 0) {
            HStack(spacing: 2) {
                iconButton(model.flash.symbol, label: model.flash.label,
                           disabled: model.capabilities.flashUnavailableReason != nil) { model.cycleFlash() }
                Button {
                    let all = AspectRatio.allCases
                    let i = all.firstIndex(of: model.aspect) ?? 0
                    model.aspect = all[(i + 1) % all.count]
                    Haptics.tick()
                } label: {
                    Text(model.aspect.label)
                        .font(.caption.monospacedDigit().weight(.bold))
                        .padding(.horizontal, 4)
                        .frame(minWidth: 36, minHeight: 26)
                        .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(.white.opacity(0.7), lineWidth: 1.2))
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("화면 비율 \(model.aspect == .panorama ? "파노라마 65:24" : model.aspect.rawValue)")
                .disabled(model.compositeMode == .halfFrame)
                .opacity(model.compositeMode == .halfFrame ? 0.4 : 1)
                .uprightIcon(model.orientation)
                LensFilterButton()
            }
            .frame(maxWidth: .infinity)
            ShutterButton()
            HStack(spacing: 2) {
                FeatureMenuButton()
                iconButton("arrow.triangle.2.circlepath.camera", label: "전면·후면 전환", disabled: false) { model.switchCamera() }
                Button { model.showAlbum = true } label: {
                    ZStack {
                        RoundedRectangle(cornerRadius: 6).fill(Theme.bodyPanel).frame(width: 40, height: 40)
                        Image(systemName: "photo.stack")
                    }
                    .frame(width: 44, height: 44)
                }
                .accessibilityLabel("앨범, \(model.records.count)장")
                .uprightIcon(model.orientation)
            }
            .frame(maxWidth: .infinity)
        }
        .padding(.horizontal, 8)
        .foregroundStyle(.white)
    }

    private func iconButton(_ symbol: String, label: String, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.title3)
                .frame(width: 44, height: 44)
                .opacity(disabled ? 0.35 : 1)
        }
        .accessibilityLabel(label)
        .accessibilityHint(disabled ? "지원되지 않아요" : "")
        .uprightIcon(model.orientation)
    }
}

/// 렌즈 앞 스타 필터: 누를 때마다 없음 → 4 → 6 → 8포인트. 켜져 있으면 포인트 수를 보여 준다.
struct LensFilterButton: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Menu {
            Section("스타 필터") {
                Picker("스타 필터", selection: $model.lensFilter) {
                    ForEach(LensFilter.allCases) { f in Text(f.label).tag(f) }
                }
                .pickerStyle(.inline)
            }
            Section("ND 필터 · 장노출") {
                Picker("ND 필터", selection: $model.ndFilter) {
                    ForEach(NDFilter.allCases) { f in Text(f.label).tag(f) }
                }
                .pickerStyle(.inline)
            }
            Section(model.film.isMonochrome ? "흑백 색 필터" : "흑백 색 필터 · 흑백 필름에서만 적용") {
                Picker("흑백 색 필터", selection: $model.bwFilter) {
                    ForEach(BWFilter.allCases) { f in Text(f.label).tag(f) }
                }
                .pickerStyle(.inline)
            }
        } label: {
            glyph
        }
        .disabled(model.longExposureRun != nil)
        .accessibilityLabel("렌즈 필터")
        .accessibilityValue(model.lensFilter.label + ", " + model.ndFilter.label
                            + (model.bwFilterActive ? ", " + model.bwFilter.label : ""))
        .accessibilityHint("스타·ND·흑백 색 필터를 골라요")
        .uprightIcon(model.orientation)
    }

    private var glyph: some View {
        ZStack {
            if model.ndFilter != .none {
                // ND는 어두운 유리
                Circle().fill(Color.white.opacity(0.16)).frame(width: 32, height: 32)
                Circle().strokeBorder(Theme.accent.opacity(0.8), lineWidth: 1).frame(width: 32, height: 32)
            }
            StarGlyph(points: model.lensFilter.points == 0 ? 4 : model.lensFilter.points)
                .stroke(model.lensFilter == .none ? Color.white : Theme.accent, lineWidth: 1.6)
                .frame(width: 22, height: 22)
                .opacity(model.lensFilter == .none ? 0.75 : 1)
        }
        .frame(width: 44, height: 44)
        .overlay(alignment: .bottomTrailing) {
            if model.lensFilter != .none {
                badge("\(model.lensFilter.points)")
            }
        }
        .overlay(alignment: .topLeading) {
            if model.ndFilter != .none {
                badge(model.ndFilter.shortLabel)
            }
        }
        .overlay(alignment: .bottomLeading) {
            if model.bwFilterActive {
                badge(model.bwFilter.shortLabel)
            }
        }
        .contentShape(Rectangle())
    }

    private func badge(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 8, weight: .heavy).monospacedDigit())
            .foregroundStyle(.black)
            .padding(.horizontal, 3)
            .background(Theme.accent, in: Capsule())
            .fixedSize()
    }
}

/// 가운데에서 뻗는 빛줄기 모양 아이콘(포인트 수만큼)
struct StarGlyph: Shape {
    var points: Int

    func path(in rect: CGRect) -> Path {
        var p = Path()
        let c = CGPoint(x: rect.midX, y: rect.midY)
        let r = min(rect.width, rect.height) / 2
        let lines = max(points / 2, 1)
        let base: Double = points == 4 ? 45 : (points == 6 ? 90 : 0)
        for i in 0..<lines {
            let a = (base + Double(i) * 180 / Double(lines)) * .pi / 180
            let dx = CGFloat(cos(a)) * r, dy = CGFloat(sin(a)) * r
            p.move(to: CGPoint(x: c.x - dx, y: c.y + dy))
            p.addLine(to: CGPoint(x: c.x + dx, y: c.y - dy))
        }
        p.addEllipse(in: CGRect(x: c.x - 2, y: c.y - 2, width: 4, height: 4))
        return p
    }
}

struct ShutterButton: View {
    @EnvironmentObject var model: AppModel
    @State private var pressed = false

    var body: some View {
        if model.bulbEnabled {
            // 벌브: 누르는 동안 노광, 떼면 끝
            face
                .contentShape(Circle())
                .gesture(DragGesture(minimumDistance: 0)
                    .onChanged { _ in
                        guard !pressed else { return }
                        pressed = true
                        model.bulbPress()
                    }
                    .onEnded { _ in
                        pressed = false
                        model.bulbRelease()
                    })
                .allowsHitTesting(model.canShoot)
                .accessibilityElement()
                .accessibilityLabel("셔터, 벌브")
                .accessibilityHint("누르고 있는 동안 노광해요")
                .accessibilityAddTraits(.isButton)
        } else {
            Button { model.shutter() } label: { face }
                .buttonStyle(.plain)
                .simultaneousGesture(DragGesture(minimumDistance: 0)
                    .onChanged { _ in pressed = true }
                    .onEnded { _ in pressed = false })
                .disabled(!model.canShoot)
                .accessibilityLabel("셔터")
                .accessibilityHint(hint)
        }
    }

    private var hint: String {
        guard model.canShoot else { return "지금은 찍을 수 없어요" }
        if model.selfTimerCountdown != nil { return "누르면 셀프 타이머를 취소해요" }
        if model.selfTimer != .off { return "\(model.selfTimer.seconds)초 뒤에 찍어요" }
        return "사진을 찍어요"
    }

    private var face: some View {
        ZStack {
            Circle().fill(Theme.chrome).frame(width: 74, height: 74)
            Circle().strokeBorder(model.bulbEnabled ? Theme.accent : Theme.bodyBlack, lineWidth: 3).frame(width: 63, height: 63)
            Circle().fill(model.canShoot ? Color.white : Color.gray).frame(width: 55, height: 55)
            if model.inFlightCaptures > 0, model.longExposureRun == nil {
                ProgressView().tint(.black)
            } else if model.bulbEnabled {
                Text("B").font(.title3.weight(.heavy)).foregroundStyle(.black)
            } else if model.selfTimer != .off {
                Image(systemName: "timer").font(.title3.weight(.semibold)).foregroundStyle(.black)
            }
        }
        .scaleEffect(pressed ? 0.94 : 1)
    }
}

/// 셔터 줄 "기능" 메뉴: 구도선·셀프 타이머·날짜 각인·다중 노출·하프 프레임·벌브·증감 현상
struct FeatureMenuButton: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Menu {
            Toggle(isOn: $model.gridEnabled) { Label("구도선 3×3", systemImage: "squareshape.split.3x3") }
            Toggle(isOn: $model.dateStampEnabled) { Label("날짜 각인", systemImage: "calendar") }
            Picker(selection: $model.selfTimer) {
                ForEach(SelfTimer.allCases) { t in Text(t.label).tag(t) }
            } label: {
                Label("셀프 타이머 · \(model.selfTimer.label)", systemImage: "timer")
            }
            .pickerStyle(.menu)
            Section("한 컷 · 두 장") {
                Picker("한 컷 · 두 장", selection: $model.compositeMode) {
                    Text("한 장").tag(FrameComposite?.none)
                    ForEach(FrameComposite.allCases) { c in Text(c.label).tag(FrameComposite?.some(c)) }
                }
                .pickerStyle(.inline)
            }
            Toggle(isOn: $model.bulbEnabled) { Label("벌브 (누르는 동안 노광)", systemImage: "b.circle") }
            Picker(selection: $model.pushPull) {
                ForEach(Array(PushPull.range), id: \.self) { p in
                    Text(PushPull.label(p) + " · EI \(Int(PushPull.exposureIndex(filmISO: model.film.iso, stops: p)))").tag(p)
                }
            } label: {
                Label("증감 현상 · \(PushPull.label(model.pushPull))", systemImage: "flask")
            }
            .pickerStyle(.menu)
        } label: {
            ZStack {
                Image(systemName: "slider.horizontal.3")
                    .font(.title3)
                    .foregroundStyle(active ? Theme.accent : Color.white)
            }
            .frame(width: 44, height: 44)
            .overlay(alignment: .topTrailing) {
                if let badge {
                    Text(badge)
                        .font(.system(size: 8, weight: .heavy).monospacedDigit())
                        .foregroundStyle(.black)
                        .padding(.horizontal, 3)
                        .background(Theme.accent, in: Capsule())
                        .fixedSize()
                }
            }
            .contentShape(Rectangle())
        }
        .disabled(model.longExposureRun != nil)
        .accessibilityLabel("촬영 기능")
        .accessibilityValue(summary)
        .accessibilityHint("구도선, 셀프 타이머, 날짜 각인, 다중 노출, 하프 프레임, 벌브, 증감 현상")
        .uprightIcon(model.orientation)
    }

    private var active: Bool {
        model.selfTimer != .off || model.dateStampEnabled || model.compositeMode != nil || model.bulbEnabled
            || model.pushPull != 0
    }

    /// 아이콘 모서리에 가장 눈에 띄어야 할 하나
    private var badge: String? {
        if model.bulbEnabled { return "B" }
        if model.compositeMode == .multipleExposure { return "ME" }
        if model.compositeMode == .halfFrame { return "½" }
        if model.selfTimer != .off { return "\(model.selfTimer.seconds)s" }
        if model.pushPull != 0 { return model.pushPull > 0 ? "+\(model.pushPull)" : "\(model.pushPull)" }
        return nil
    }

    private var summary: String {
        var parts: [String] = []
        if model.gridEnabled { parts.append("구도선") }
        if model.selfTimer != .off { parts.append("타이머 \(model.selfTimer.label)") }
        if model.dateStampEnabled { parts.append("날짜 각인") }
        if let c = model.compositeMode { parts.append(c.label) }
        if model.bulbEnabled { parts.append("벌브") }
        if model.pushPull != 0 { parts.append(PushPull.label(model.pushPull)) }
        return parts.isEmpty ? "모두 끔" : parts.joined(separator: ", ")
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
        case .openUpdate: return "업데이트"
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
