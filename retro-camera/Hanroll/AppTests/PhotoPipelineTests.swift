import CoreImage
import HanrollCore
import ImageIO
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

/// 시뮬레이터 카메라 → 처리 → 앱 앨범 저장 → 재실행 복구까지
final class EndToEndTests: XCTestCase {
    func testSimulatedCaptureCommitsAndSurvivesRelaunch() throws {
        let catalog = try Catalog.bundled()
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }

        let camera = SimulatedCameraService()
        let done = expectation(description: "capture")
        var captured: CapturedPhoto?
        camera.start(position: .back)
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
