import CoreImage
import HanrollCore
import ImageIO
import Photos
import UniformTypeIdentifiers
import XCTest
@testable import Hanroll

/// 시뮬레이터에서 실행하는 앱 통합 테스트. (iOS 빌드 환경 필요)
final class PhotoPipelineTests: XCTestCase {
    private var catalog: Catalog!

    override func setUpWithError() throws {
        catalog = try Catalog.bundled()
    }

    private func snapshot(aspect: AspectRatio = .threeTwo, seed: UInt64 = 42) -> CaptureSnapshot {
        CaptureSnapshot(body: catalog.looks[0].body, lens: catalog.lenses[0], film: catalog.looks[0].film, aspect: aspect,
                        mode: .auto, sensorISO: 100, shutter: 1.0 / 125, bias: 0, virtualAperture: 2.8,
                        renderEV: 0, frontCamera: false, grainSeed: seed, zoomKind: "광학",
                        effectiveFocalLength: 28)
    }

    private func sampleCapture() throws -> CapturedPhoto {
        let scene = SimulatedCameraService.scene(time: 1, size: CGSize(width: 900, height: 1200), ev: 0, zoom: 1, mirrored: false)
        let data = try XCTUnwrap(SimulatedCameraService.encodeSamplePhoto(upright: scene, iso: 100, duration: 1.0 / 125))
        return CapturedPhoto(data: data, actualISO: 100, actualDuration: 1.0 / 125)
    }

    private func properties(_ data: Data) throws -> [String: Any] {
        let src = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
        return try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String: Any])
    }

    func testSampleInputReallyHasGPSAndRotation() throws {
        // 전제 확인: 입력에는 위치 정보와 방향 6이 있다.
        let props = try properties(try sampleCapture().data)
        XCTAssertTrue(MetadataSanitizer.containsLocation(props))
        XCTAssertEqual(props[kCGImagePropertyOrientation as String] as? Int, 6)
    }

    func testProcessRemovesLocationAndNormalizesOrientation() throws {
        let out = try PhotoProcessor.process(try sampleCapture(), snapshot: snapshot())
        let props = try properties(out.data)
        XCTAssertFalse(MetadataSanitizer.containsLocation(props))
        XCTAssertNil(props[kCGImagePropertyGPSDictionary as String])
        let orientation = props[kCGImagePropertyOrientation as String] as? Int
        XCTAssertTrue(orientation == nil || orientation == 1)
    }

    /// 파일 내용·확장자·사진 앱에 알리는 형식이 모두 같다. HEIC를 먼저 쓰고, 못 만들면 JPEG.
    func testFileContentExtensionAndPhotosTypeAgree() throws {
        let capture = try sampleCapture()
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        func photosType(_ url: URL) -> String? {
            let options = PhotosLibrarySaver.resourceOptions(for: url)
            XCTAssertFalse(options.shouldMoveFile, "앱 안 원본은 옮기지 않는다")
            if #available(iOS 26.0, *) { return options.contentType?.identifier }
            return options.uniformTypeIdentifier
        }
        for formats in [PhotoFileFormat.preference, [.jpeg]] {
            let out = try PhotoProcessor.process(capture, snapshot: snapshot(), formats: formats)
            let source = try XCTUnwrap(CGImageSourceCreateWithData(out.data as CFData, nil))
            XCTAssertEqual(CGImageSourceGetType(source) as String?, out.format.typeIdentifier, "실제 내용")
            XCTAssertEqual(UTType(filenameExtension: out.fileExtension)?.identifier, out.format.typeIdentifier, "확장자")
            let url = dir.appendingPathComponent("\(out.format).\(out.fileExtension)")
            try out.data.write(to: url)
            XCTAssertEqual(photosType(url), out.format.typeIdentifier, "사진 앱에 알리는 형식")
            // 확장자가 잘못된 파일이어도 내용대로 알린다
            let wrong = dir.appendingPathComponent("wrong-\(out.format).\(out.format == .heic ? "jpg" : "heic")")
            try out.data.write(to: wrong)
            XCTAssertEqual(photosType(wrong), out.format.typeIdentifier)
            if formats == [.jpeg] { XCTAssertEqual(out.format, .jpeg) }
        }
        let encodable = CGImageDestinationCopyTypeIdentifiers() as? [String] ?? []
        if encodable.contains(PhotoFileFormat.heic.typeIdentifier) {
            XCTAssertEqual(try PhotoProcessor.process(capture, snapshot: snapshot()).format, .heic, "만들 수 있으면 HEIC")
        }
        XCTAssertThrowsError(try PhotoProcessor.process(capture, snapshot: snapshot(), formats: []), "아무 형식도 안 되면 저장하지 않는다")
        XCTAssertNil(photosType(dir.appendingPathComponent("none.heic")), "읽을 수 없으면 형식을 지어내지 않는다")
    }

    func testProcessProducesUprightCroppedPortrait() throws {
        // 900x1200 세로 장면을 3:2로 자르면 800x1200 세로여야 한다.
        let out = try PhotoProcessor.process(try sampleCapture(), snapshot: snapshot(aspect: .threeTwo))
        XCTAssertEqual(out.width, 800)
        XCTAssertEqual(out.height, 1200)
        let square = try PhotoProcessor.process(try sampleCapture(), snapshot: snapshot(aspect: .square))
        XCTAssertEqual(square.width, 900)
        XCTAssertEqual(square.height, 900)
    }

    func testSameSeedIsDeterministicDifferentSeedDiffers() throws {
        let image = SimulatedCameraService.scene(time: 1, size: CGSize(width: 400, height: 600), ev: 0, zoom: 1, mirrored: false)
        let film = catalog.looks.map(\.film).max { $0.grainIntensity < $1.grainIntensity }!
        func render(seed: UInt64) -> Data {
            let r = FilterRecipe.compose(body: catalog.looks[0].body, lens: catalog.lenses[0], film: film,
                                         virtualAperture: 2.8, renderEV: 0, shortSidePx: 400, seed: seed)
            let out = FilterPipeline.apply(image, recipe: r, quality: .full)
            var bytes = Data(count: 400 * 600 * 4)
            bytes.withUnsafeMutableBytes { ptr in
                SharedCI.context.render(out, toBitmap: ptr.baseAddress!, rowBytes: 400 * 4,
                                        bounds: image.extent, format: .RGBA8,
                                        colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
            }
            return bytes
        }
        XCTAssertEqual(render(seed: 7), render(seed: 7))
        XCTAssertNotEqual(render(seed: 7), render(seed: 8))
    }

    func testPreviewAndResultUseSameCrop() {
        // 프리뷰(가로/세로 어느 버퍼든)와 결과 모두 AspectRatio.centeredCrop을 쓴다: 비율이 같아야 한다.
        let frame = CIImage(color: .gray).cropped(to: CGRect(x: 0, y: 0, width: 720, height: 960))
        for aspect in AspectRatio.allCases {
            let target = CGSize(width: 300, height: 300 * aspect.longOverShort)
            let preview = PreviewComposer.compose(frame: frame, aspect: aspect, target: target)
            XCTAssertEqual(preview.extent.width, target.width, accuracy: 0.5)
            XCTAssertEqual(preview.extent.height, target.height, accuracy: 0.5)
            let crop = aspect.centeredCrop(in: Size2(720, 960))
            XCTAssertEqual(crop.height / crop.width, aspect.longOverShort, accuracy: 0.01)
        }
    }
}

/// 렌즈 효과가 실제로 그림을 바꾸는지: 주변 감광 EV, 심도(피사체 분리 흐림), 스타 필터 방향
final class LensEffectTests: XCTestCase {
    private let size = 400

    private var ext: CGRect { CGRect(x: 0, y: 0, width: size, height: size) }

    /// 다른 렌즈 효과를 모두 끈 레시피
    private func neutralRecipe() throws -> FilterRecipe {
        let catalog = try Catalog.bundled()
        var r = FilterRecipe.compose(body: catalog.looks[0].body, lens: catalog.lenses[0], film: catalog.looks[0].film,
                                     virtualAperture: 2.8, renderEV: 0, shortSidePx: Double(size), seed: 1)
        r.edgeBlurRadiusPx = 0
        r.chromaticAberrationPx = 0
        r.vignetteEV = 0
        r.glowAmount = 0
        r.starLineAngles = []
        return r
    }

    /// 선형 sRGB float 픽셀(R 채널만)
    private func red(_ image: CIImage) -> [Float] {
        var out = [Float](repeating: 0, count: size * size * 4)
        out.withUnsafeMutableBytes { ptr in
            SharedCI.context.render(image.cropped(to: ext), toBitmap: ptr.baseAddress!, rowBytes: size * 16,
                                    bounds: ext, format: .RGBAf, colorSpace: CGColorSpace(name: CGColorSpace.linearSRGB))
        }
        return stride(from: 0, to: out.count, by: 4).map { out[$0] }
    }

    private func at(_ px: [Float], _ x: Int, _ y: Int) -> Float { px[y * size + x] }

    /// 사각 영역의 표준편차
    private func spread(_ px: [Float], x: Range<Int>, y: Range<Int>) -> Float {
        var values: [Float] = []
        for j in y { for i in x { values.append(at(px, i, j)) } }
        let mean = values.reduce(0, +) / Float(values.count)
        let v = values.reduce(0) { $0 + ($1 - mean) * ($1 - mean) } / Float(values.count)
        return v.squareRoot()
    }

    private func checkerboard() -> CIImage {
        CIFilter(name: "CICheckerboardGenerator", parameters: [
            "inputCenter": CIVector(x: 0, y: 0), "inputColor0": CIColor.white, "inputColor1": CIColor.black,
            "inputWidth": 4, "inputSharpness": 1,
        ])!.outputImage!.cropped(to: ext)
    }

    /// 가운데 200×200이 피사체(1), 나머지는 배경(0)
    private func centerMask() -> CIImage {
        CIImage(color: .white).cropped(to: CGRect(x: 100, y: 100, width: 200, height: 200))
            .composited(over: CIImage(color: .black).cropped(to: ext))
    }

    func testVignetteDarkensCornersByRequestedStops() throws {
        var r = try neutralRecipe()
        let flat = CIImage(color: CIColor(red: 0.5, green: 0.5, blue: 0.5)).cropped(to: ext)
        let plain = red(FilterPipeline.applyLens(flat, r, depth: nil, extent: ext, reduced: false, preview: false))
        r.vignetteEV = 1
        let dark = red(FilterPipeline.applyLens(flat, r, depth: nil, extent: ext, reduced: false, preview: false))
        // 가운데는 그대로, 모서리(t≈1)는 선형 광량이 2^-1
        XCTAssertEqual(at(dark, 200, 200) / at(plain, 200, 200), 1, accuracy: 0.03)
        XCTAssertEqual(at(dark, 1, 1) / at(plain, 1, 1), 0.5, accuracy: 0.06)
        XCTAssertEqual(at(dark, 398, 398) / at(plain, 398, 398), 0.5, accuracy: 0.06)
        // 가장자리 가운데(t≈0.71)는 2^-0.5 근처
        XCTAssertEqual(at(dark, 1, 200) / at(plain, 1, 200), Float(0.7071), accuracy: 0.06)
    }

    func testDepthBlursBackgroundButKeepsSubjectSharp() {
        let input = checkerboard()
        let before = red(input)
        XCTAssertGreaterThan(spread(before, x: 10..<60, y: 10..<390), 0.4)

        let layer = DepthLayer(mask: centerMask(), subjectRadiusPx: 0, backgroundRadiusPx: 12)
        let out = red(FilterPipeline.applyDepth(input, layer, extent: ext))
        XCTAssertGreaterThan(spread(out, x: 130..<270, y: 130..<270), 0.4, "피사체는 선명해야 한다")
        XCTAssertLessThan(spread(out, x: 10..<60, y: 10..<390), 0.08, "배경은 흐려져야 한다")
    }

    func testPreviewDepthAtQuarterResolutionMatchesFullResolution() {
        // 0.3.1: 프리뷰는 흐림을 1/4 해상도에서 만들어 키운다. 피사체는 원래 해상도 그대로, 배경은 같은 만큼 흐려야 한다.
        let input = checkerboard()
        let layer = DepthLayer(mask: centerMask(), subjectRadiusPx: 0, backgroundRadiusPx: 12)
        let full = FilterPipeline.applyDepth(input, layer, extent: ext)
        let quarter = FilterPipeline.applyDepth(input, layer, extent: ext, workScale: 0.25)
        XCTAssertEqual(quarter.extent, ext)
        let q = red(quarter)
        XCTAssertGreaterThan(spread(q, x: 130..<270, y: 130..<270), 0.4, "피사체는 선명해야 한다")
        XCTAssertLessThan(spread(q, x: 10..<60, y: 10..<390), 0.1, "배경은 흐려져야 한다")
        let f = red(full)
        XCTAssertEqual(at(q, 30, 200), at(f, 30, 200), accuracy: 0.08)

        let behind = DepthLayer(mask: centerMask(), subjectRadiusPx: 8, backgroundRadiusPx: 0)
        let qb = red(FilterPipeline.applyDepth(input, behind, extent: ext, workScale: 0.25))
        XCTAssertLessThan(spread(qb, x: 140..<260, y: 140..<260), 0.12, "피사체 흐림도 저해상도에서 유지")
    }

    func testDepthCanBlurSubjectWhenFocusIsBehindIt() {
        let input = checkerboard()
        let layer = DepthLayer(mask: centerMask(), subjectRadiusPx: 8, backgroundRadiusPx: 0)
        let out = red(FilterPipeline.applyDepth(input, layer, extent: ext))
        XCTAssertLessThan(spread(out, x: 130..<270, y: 130..<270), 0.08, "피사체가 흐려져야 한다")
        XCTAssertGreaterThan(spread(out, x: 10..<60, y: 10..<390), 0.4, "배경은 그대로")
    }

    func testDepthLayerFromAnalysisUsesThinLensRadii() {
        let analysis = SubjectAnalysis(mask: centerMask(), faceWidthPx: nil, coverage: 0.25)
        let diag = hypot(Double(size), Double(size))
        let (layer, plan) = SubjectMasker.depthLayer(analysis, focal35: 85, fNumber: 2, lensPosition: nil,
                                                     manualFocus: false, minimumFocusMM: nil, fullDiagonalPx: diag)
        let radii = plan.radii(diagonalPx: diag)
        XCTAssertEqual(layer.backgroundRadiusPx, radii.background, accuracy: 1e-9)
        XCTAssertGreaterThan(layer.backgroundRadiusPx, 1)
        XCTAssertEqual(layer.subjectRadiusPx, 0, accuracy: 1e-9)
    }

    private func pointLight() -> CIImage {
        CIImage(color: .white).cropped(to: CGRect(x: 199, y: 199, width: 3, height: 3))
            .composited(over: CIImage(color: .black).cropped(to: ext))
    }

    /// (x, y) 주변 3×3 최댓값
    private func peak(_ px: [Float], _ x: Int, _ y: Int) -> Float {
        var m: Float = 0
        for j in (y - 1)...(y + 1) { for i in (x - 1)...(x + 1) { m = max(m, at(px, i, j)) } }
        return m
    }

    func testStarFourPointsStreaksAlongDiagonals() throws {
        var r = try neutralRecipe()
        r.starLineAngles = LensFilter.star4.lineAnglesDegrees
        r.starLengthPx = 40
        let out = red(FilterPipeline.applyStar(pointLight(), r, extent: ext, workScale: 1, steps: 4))
        let diagonal = min(peak(out, 220, 220), peak(out, 180, 220), peak(out, 220, 180), peak(out, 180, 180))
        let axis = max(peak(out, 220, 200), peak(out, 180, 200), peak(out, 200, 220), peak(out, 200, 180))
        XCTAssertGreaterThan(diagonal, 0.05)
        XCTAssertGreaterThan(diagonal, axis * 3)
    }

    func testStarSixPointsHasVerticalButNoHorizontalStreak() throws {
        var r = try neutralRecipe()
        r.starLineAngles = LensFilter.star6.lineAnglesDegrees
        r.starLengthPx = 40
        let out = red(FilterPipeline.applyStar(pointLight(), r, extent: ext, workScale: 1, steps: 4))
        let vertical = min(peak(out, 200, 220), peak(out, 200, 180))
        let horizontal = max(peak(out, 220, 200), peak(out, 180, 200))
        XCTAssertGreaterThan(vertical, 0.05)
        XCTAssertGreaterThan(vertical, horizontal * 3)
    }

    /// 진한 색(한 채널만 포화)은 광원이 아니다. 예전에는 채널별로 판정해 빨강·노랑 점에서도 빛줄기가 났다.
    func testStarIgnoresSaturatedColors() throws {
        var r = try neutralRecipe()
        r.starLineAngles = LensFilter.star8.lineAnglesDegrees
        r.starLengthPx = 40
        var scene = CIImage(color: .black).cropped(to: ext)
        for (i, c) in [CIColor(red: 1, green: 0, blue: 0), CIColor(red: 1, green: 1, blue: 0),
                       CIColor(red: 1, green: 0, blue: 1)].enumerated() {
            scene = CIImage(color: c).cropped(to: CGRect(x: 99 + i * 100, y: 199, width: 3, height: 3)).composited(over: scene)
        }
        let out = red(FilterPipeline.applyStar(scene, r, extent: ext, workScale: 1, steps: 4))
        for x in [100, 200, 300] {
            XCTAssertLessThan(peak(out, x + 20, 220), 0.005, "x=\(x) 대각선")
            XCTAssertLessThan(peak(out, x, 225), 0.005, "x=\(x) 세로")
        }
    }

    /// 넓게 밝은 곳(흰 벽)과 촘촘한 하이라이트 무리(물 반짝임)는 별을 거의 만들지 않는다.
    func testStarSuppressesLargeAndDenseHighlights() throws {
        var r = try neutralRecipe()
        r.starLineAngles = LensFilter.star4.lineAnglesDegrees
        r.starLengthPx = 40
        func addedLight(_ scene: CIImage) -> Float {
            let a = red(scene), b = red(FilterPipeline.applyStar(scene, r, extent: ext, workScale: 1, steps: 4))
            return zip(a, b).reduce(0) { $0 + max(0, $1.1 - $1.0) }
        }
        let single = addedLight(pointLight())
        XCTAssertGreaterThan(single, 1)
        // 6px 간격 3×3 점 121개(물 반짝임)
        var glitter = CIImage(color: .black).cropped(to: ext)
        for j in 0..<11 { for i in 0..<11 {
            glitter = CIImage(color: .white).cropped(to: CGRect(x: 169 + i * 6, y: 169 + j * 6, width: 3, height: 3))
                .composited(over: glitter)
        } }
        XCTAssertLessThan(addedLight(glitter) / 121, single * 0.1, "점 하나당 빛줄기가 외딴 점의 10% 미만")
        // 100×100 흰 사각형(벽·하늘)
        let wall = CIImage(color: .white).cropped(to: CGRect(x: 150, y: 150, width: 100, height: 100))
            .composited(over: CIImage(color: .black).cropped(to: ext))
        let out = red(FilterPipeline.applyStar(wall, r, extent: ext, workScale: 1, steps: 4))
        XCTAssertLessThan(peak(out, 270, 270), 0.02, "모서리 바깥 대각선")
        XCTAssertLessThan(peak(out, 130, 130), 0.02, "모서리 바깥 대각선")
    }

    func testStarLeavesSceneWithoutHighlightsAlone() throws {
        var r = try neutralRecipe()
        r.starLineAngles = LensFilter.star8.lineAnglesDegrees
        r.starLengthPx = 40
        let gray = CIImage(color: CIColor(red: 0.4, green: 0.4, blue: 0.4)).cropped(to: ext)
        let a = red(gray), b = red(FilterPipeline.applyStar(gray, r, extent: ext, workScale: 1, steps: 4))
        XCTAssertEqual(at(b, 200, 200), at(a, 200, 200), accuracy: 0.002)
        XCTAssertEqual(at(b, 20, 20), at(a, 20, 20), accuracy: 0.002)
    }
}

/// 시뮬레이터 카메라 → 처리 → 앱 앨범 저장 → 재실행 복구까지
final class EndToEndTests: XCTestCase {
    func testSimulatedCaptureCommitsAndSurvivesRelaunch() throws {
        let catalog = try Catalog.bundled()
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }

        let camera = SimulatedCameraService()
        let done = expectation(description: "capture")
        var captured: CapturedPhoto?
        camera.start(position: .back, lensFocal: 28)
        camera.capture(CaptureRequest(flash: .off, orientation: .portrait, customExposure: false)) { result in
            captured = try? result.get()
            done.fulfill()
        }
        wait(for: [done], timeout: 10)
        camera.stop()
        let photo = try XCTUnwrap(captured)

        let snap = CaptureSnapshot(body: catalog.looks[2].body, lens: catalog.lenses[1], film: catalog.looks[2].film, aspect: .fourThree,
                                   mode: .auto, sensorISO: photo.actualISO ?? 0, shutter: photo.actualDuration ?? 0,
                                   bias: 0, virtualAperture: 2.8, renderEV: 0, frontCamera: false, grainSeed: 1,
                                   zoomKind: "광학", effectiveFocalLength: 35)
        let processed = try PhotoProcessor.process(photo, snapshot: snap)
        let store = try AlbumStore(root: root)
        _ = store.loadAndRecover()
        let rec = try store.commit(imageData: processed.data, fileExtension: processed.fileExtension, createdAt: Date(),
                                   pixelWidth: processed.width, pixelHeight: processed.height, snapshot: snap,
                                   requestPhotosSave: false)
        XCTAssertEqual(rec.cut, 1)
        XCTAssertEqual(store.counter.nextCut, 2)

        let reopened = try AlbumStore(root: root)
        let report = reopened.loadAndRecover()
        XCTAssertFalse(report.hasIssues)
        XCTAssertEqual(reopened.records.count, 1)
        XCTAssertEqual(reopened.records.first?.snapshot, snap)
        XCTAssertEqual(reopened.counter.nextCut, 2)
        XCTAssertFalse(reopened.isFileMissing(rec.id))
    }
}
