import HanrollCore
import ImageIO
import SwiftUI
import UIKit

/// 앱 안 앨범. 롤별로 묶어 보여 준다.
struct AlbumView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss

    private var rolls: [(roll: Int, records: [PhotoRecord])] {
        Dictionary(grouping: model.records, by: \.roll)
            .map { entry -> (roll: Int, records: [PhotoRecord]) in
                (roll: entry.key, records: entry.value.sorted { $0.cut < $1.cut })
            }
            .sorted { $0.roll > $1.roll }
    }

    var body: some View {
        NavigationStack {
            Group {
                if model.records.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "film").font(.largeTitle)
                        Text("아직 찍은 사진이 없어요").font(.headline)
                        Text("롤 \(model.counter.roll) · \(model.counter.remainingInRoll)컷 남음").font(.footnote)
                    }
                    .foregroundStyle(.secondary)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 18, pinnedViews: [.sectionHeaders]) {
                            ForEach(rolls, id: \.roll) { group in
                                Section {
                                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 4)], spacing: 4) {
                                        ForEach(group.records) { rec in
                                            NavigationLink(value: rec.id) {
                                                Thumbnail(record: rec)
                                            }
                                            .accessibilityLabel("롤 \(rec.roll) \(rec.cut)번째 컷")
                                        }
                                    }
                                    .padding(.horizontal, 4)
                                } header: {
                                    HStack {
                                        Text("롤 \(group.roll)").font(.headline)
                                        Spacer()
                                        Text("\(group.records.count)/\(RollCounter.cutsPerRoll)").font(.footnote.monospacedDigit())
                                    }
                                    .padding(.horizontal, 12).padding(.vertical, 6)
                                    .background(.bar)
                                }
                            }
                        }
                    }
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) { photosToggle }
            .navigationTitle("앨범")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: UUID.self) { id in
                PhotoDetailView(id: id)
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("닫기") { dismiss() }
                }
                #if DEBUG
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button("새 롤 시작(개발용)") { model.debugStartNewRoll() }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
                #endif
            }
        }
    }
}

extension AlbumView {
    /// 사진 앱 저장 켜기·끄기(예전에는 노출 패널에 있었다)
    var photosToggle: some View {
        Toggle(isOn: Binding(get: { model.savePhotosEnabled }, set: { model.setSavePhotos($0) })) {
            VStack(alignment: .leading, spacing: 1) {
                Text("사진 앱에도 저장").font(.subheadline.weight(.semibold))
                Text(model.savePhotosEnabled
                     ? "위치 정보는 빼고 저장해요. 기기의 iCloud 사진 설정에 따라 기기 밖으로 동기화될 수 있어요."
                     : "앱 안 앨범에만 저장해요. 백업에서도 빼므로 앱을 지우거나 기기를 바꾸면 되살릴 수 없어요.")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .tint(Theme.accent)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
    }
}

struct Thumbnail: View {
    @EnvironmentObject var model: AppModel
    let record: PhotoRecord
    @State private var image: UIImage?

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            Rectangle().fill(Color.gray.opacity(0.2))
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else if model.isFileMissing(record) {
                Image(systemName: "exclamationmark.triangle").foregroundStyle(.orange)
            }
            HStack(spacing: 3) {
                Text(String(format: "%02ld", record.cut)).font(.caption2.monospacedDigit().weight(.bold))
                if let icon = photosIcon {
                    Image(systemName: icon).font(.caption2)
                }
            }
            .padding(3)
            .background(.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 3))
            .foregroundStyle(.white)
            .padding(3)
        }
        .aspectRatio(1, contentMode: .fill)
        .clipped()
        .task(id: record.id) {
            guard let url = model.thumbnailURL(for: record) else { return }
            image = await ImageLoader.thumbnail(url: url, maxPixel: 300)
        }
    }

    private var photosIcon: String? {
        switch record.photosState {
        case .saved: return "checkmark.circle"
        case .pending, .saving: return "arrow.up.circle"
        case .retryableFailure, .permissionDenied: return "exclamationmark.circle"
        case .outcomeUnknown: return "questionmark.circle"
        case .notRequested: return nil
        }
    }
}

struct PhotoDetailView: View {
    @EnvironmentObject var model: AppModel
    let id: UUID
    @State private var image: UIImage?

    private var record: PhotoRecord? { model.records.first { $0.id == id } }

    var body: some View {
        ScrollView {
            if let rec = record {
                VStack(alignment: .leading, spacing: 14) {
                    Group {
                        if let image {
                            Image(uiImage: image).resizable().scaledToFit()
                        } else if model.isFileMissing(rec) {
                            Label("사진 파일을 찾을 수 없어요.", systemImage: "exclamationmark.triangle")
                                .frame(maxWidth: .infinity, minHeight: 200)
                        } else {
                            ProgressView().frame(maxWidth: .infinity, minHeight: 200)
                        }
                    }
                    photosSection(rec)
                    metadata(rec)
                }
                .padding()
                .task(id: rec.id) {
                    guard let url = model.thumbnailURL(for: rec) else { return }
                    image = await ImageLoader.thumbnail(url: url, maxPixel: 2000)
                }
            } else {
                Text("사진을 찾을 수 없어요.").padding()
            }
        }
        .navigationTitle(record.map { "롤 \($0.roll) · \($0.cut)" } ?? "")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder private func photosSection(_ rec: PhotoRecord) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("사진 앱").font(.headline)
            switch rec.photosState {
            case .notRequested:
                Text("앱 안 앨범에만 저장돼 있어요.").font(.footnote)
                Button("사진 앱에 저장") { model.requestPhotosSave(rec.id) }
            case .pending, .saving:
                HStack { ProgressView(); Text("사진 앱에 저장 중이에요.").font(.footnote) }
            case .saved:
                Label("사진 앱에 저장됨", systemImage: "checkmark.circle").font(.footnote)
            case .retryableFailure, .permissionDenied, .outcomeUnknown:
                if let msg = PhotosSaveMachine.userMessage(rec.photosState) {
                    Text(msg).font(.footnote)
                }
                Button(rec.photosState == .outcomeUnknown ? "다시 저장(중복될 수 있어요)" : "다시 저장") {
                    model.userRetryPhotosSave(rec.id)
                }
                if rec.photosState == .permissionDenied {
                    Button("설정 열기") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                }
            }
        }
    }

    private func metadata(_ rec: PhotoRecord) -> some View {
        let s = rec.snapshot
        var rows: [(String, String)] = [
            ("촬영", rec.createdAt.formatted(date: .abbreviated, time: .shortened)),
            // 필름 룩으로 합친 뒤의 사진은 바디 단계가 필름과 같은 id를 쓴다. 예전 사진은 그대로 셋 다 보여 준다.
            s.body.id == s.film.id
                ? ("렌즈 · 필름", "\(s.lens.name) · \(s.film.name)")
                : ("카메라 · 렌즈 · 필름", "\(s.body.name) · \(s.lens.name) · \(s.film.name)"),
        ]
        if let ref = s.lens.reference { rows.append(("참고 렌즈", ref)) }
        if let ref = s.film.reference { rows.append(("참고 필름", ref)) }
        rows += [
            ("비율 · 크기", "\(s.aspect == .panorama ? "파노라마 65:24" : s.aspect.rawValue) · \(rec.pixelWidth)×\(rec.pixelHeight)"),
            ("노출 모드", s.mode.label),
            ("센서 ISO · 셔터", "\(formatISO(s.sensorISO)) · \(ExposureMath.shutterLabel(s.shutter))"),
        ]
        // 셔터·ISO를 모두 고정한 사진: 설정한 값대로 찍혔는지. 장노출은 셔터가 모은 시간이라 비교하지 않는다.
        if s.stackedFrames == nil, let t = s.requestedShutter, let i = s.requestedISO,
           let check = ExposureCheck.describe(requestedShutter: t, requestedISO: i,
                                              actualShutter: s.shutter, actualISO: s.sensorISO) {
            rows.append(("수동 설정값", check))
        }
        rows += [
            ("노출 보정", formatEV(s.bias) + " EV"),
            ("가상 조리개", formatF(s.virtualAperture) + " (실제 조리개 아님)"),
        ]
        if let d = s.depthOfField {
            rows.append(("심도", DepthOfField.describe(d)))
        }
        if let filter = s.lensFilter, filter != .none {
            rows.append(("렌즈 필터", filter.label))
        }
        if let nd = s.ndFilter, nd != .none {
            if let frames = s.stackedFrames {
                rows.append(("ND 필터", "\(nd.label) · 프레임 \(frames)장 평균(장노출)"))
                if let fs = s.frameShutter { rows.append(("프레임 셔터", ExposureMath.shutterLabel(fs))) }
            } else {
                rows.append(("ND 필터", "\(nd.label) · 흐름이 거의 없어 한 장으로 찍음"))
            }
        }
        if let bulb = s.bulbSeconds {
            rows.append(("벌브", String(format: "%.1f초 누름", bulb) + (s.stackedFrames.map { " · 프레임 \($0)장" } ?? "")))
        }
        if let c = s.composite {
            rows.append((c.label, c == .halfFrame ? "반쪽 두 장을 한 컷에" : "두 번 노광한 한 컷(밝기 반씩)"))
        }
        if let f = s.bwFilter, f != .none {
            rows.append(("흑백 색 필터", f.label + (s.mode == .manual ? " · 수동이라 그만큼 어둡게" : " · 측광 보정")))
        }
        if let p = s.pushPull, p != 0 {
            rows.append(("증감 현상", "\(PushPull.label(p)) · EI \(Int(PushPull.exposureIndex(filmISO: s.film.iso, stops: p)))"))
        }
        if let t = s.selfTimer { rows.append(("셀프 타이머", "\(t)초")) }
        if let d = s.dateStamp { rows.append(("날짜 각인", d)) }
        if let k = s.sceneKelvin, let balance = s.film.balanceKelvin, (s.film.castStrength ?? 0) > 0 {
            rows.append(("광원", "약 \(Int((k / 100).rounded()) * 100)K (필름 \(Int(balance))K)"))
        }
        rows += [
            ("렌더링 노출", formatEV(s.renderEV) + " EV"),
            ("화각", "\(Int(s.effectiveFocalLength.rounded()))mm · \(s.zoomKind)"),
            ("카메라", s.frontCamera ? "전면" : "후면"),
            ("위치 정보", "저장 안 함")
        ]
        return VStack(alignment: .leading, spacing: 6) {
            Text("정보").font(.headline)
            ForEach(rows, id: \.0) { row in
                HStack(alignment: .top) {
                    Text(row.0).foregroundStyle(.secondary)
                    Spacer()
                    Text(row.1).multilineTextAlignment(.trailing)
                }
                .font(.footnote)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// ImageIO로 원본 전체를 디코딩하지 않고 축소본을 만든다.
enum ImageLoader {
    static func thumbnail(url: URL, maxPixel: Int) async -> UIImage? {
        await Task.detached(priority: .userInitiated) {
            guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
            let opts: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPixel
            ]
            guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
            return UIImage(cgImage: cg)
        }.value
    }
}
