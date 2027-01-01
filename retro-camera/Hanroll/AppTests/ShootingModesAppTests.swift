import CoreImage
import HanrollCore
import ImageIO
import Photos
import UniformTypeIdentifiers
import XCTest
@testable import Hanroll

/// 0.3.1 촬영 기능: 날짜 각인, 흑백 색 필터, 다중 노출, 하프 프레임, 파노라마, 설정 유지
final class ShootingModesAppTests: XCTestCase {
    private var catalog: Catalog!

    private let linear = CGColorSpace(name: CGColorSpace.linearSRGB)!

    override func setUpWithError() throws {
        catalog = try Catalog.bundled()
    }

    private func snapshot(aspect: AspectRatio = .threeTwo, look: LookPreset? = nil) -> CaptureSnapshot {
        let l = look ?? catalog.looks[0]
        return CaptureSnapshot(body: l.body, lens: catalog.lenses[0], film: l.film, aspect: aspect,
                               mode: .auto, sensorISO: 100, shutter: 1.0 / 125, bias: 0, virtualAperture: 16,
                               renderEV: 0, frontCamera: false, grainSeed: 42, zoomKind: "광학",
                               effectiveFocalLength: 28)
    }

    /// 한 색으로 칠한 장면 사진(바로 선 세로 900×1200, 방향 1)
    private func flatCapture(_ color: CIColor, size: CGSize = CGSize(width: 900, height: 1200)) throws -> CapturedPhoto {
        let img = CIImage(color: color).cropped(to: CGRect(origin: .zero, size: size))
        let cg = try XCTUnwrap(SharedCI.context.createCGImage(img, from: img.extent, format: .RGBA8,
                                                              colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!))
        let data = try XCTUnwrap(PhotoProcessor.encode(cg, props: [:], format: .jpeg))
        return CapturedPhoto(data: data, actualISO: 100, actualDuration: 1.0 / 125)
    }

    /// 결과 파일의 한 점(sRGB 0–1)
    private func pixel(_ data: Data, x: Int, y: Int) throws -> [Double] {
        let src = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
        let cg = try XCTUnwrap(CGImageSourceCreateImageAtIndex(src, 0, nil))
        let img = CIImage(cgImage: cg)
        var px = [UInt8](repeating: 0, count: 4)
        // CGImage는 위가 0, Core Image는 아래가 0
        let rect = CGRect(x: x, y: cg.height - 1 - y, width: 1, height: 1)
        SharedCI.context.render(img, toBitmap: &px, rowBytes: 4, bounds: rect, format: .RGBA8,
                                colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
        return px.prefix(3).map { Double($0) / 255 }
    }

    // MARK: 날짜 각인

    func testDateStampLightIsOrangeAndBottomRight() throws {
        let size = CGSize(width: 1200, height: 800)
        let light = try XCTUnwrap(DateStampRenderer.light(text: "'26 12 11", imageSize: size))
        XCTAssertTrue(CGRect(origin: .zero, size: size).contains(light.extent))
        let l = DateStamp.layout(imageSize: Size2(1200, 800))
        XCTAssertLessThanOrEqual(light.extent.maxX, CGFloat(l.right) + l.height)
        XCTAssertGreaterThan(light.extent.minX, size.width / 2, "오른쪽 절반")
        XCTAssertLessThan(light.extent.maxY, size.height / 3, "아래쪽")
        // 가장 밝은 점은 주황(빨강 > 초록 > 파랑)
        let maxPixel = light.applyingFilter("CIAreaMaximum", parameters: [kCIInputExtentKey: CIVector(cgRect: light.extent)])
        var px = [Float](repeating: 0, count: 4)
        SharedCI.context.render(maxPixel, toBitmap: &px, rowBytes: 16, bounds: maxPixel.extent,
                                format: .RGBAf, colorSpace: CGColorSpace(name: CGColorSpace.linearSRGB))
        XCTAssertGreaterThan(px[0], 0.5)
        XCTAssertGreaterThan(px[0], px[1] * 2)
        XCTAssertGreaterThan(px[1], px[2])
    }

    func testProcessedPhotoCarriesDateStamp() throws {
        var s = snapshot()
        let plain = try PhotoProcessor.process(try flatCapture(CIColor(red: 0.1, green: 0.1, blue: 0.1)), snapshot: s)
        s.dateStamp = "'26 12 11"
        let stamped = try PhotoProcessor.process(try flatCapture(CIColor(red: 0.1, green: 0.1, blue: 0.1)), snapshot: s)
        XCTAssertEqual(stamped.width, plain.width)
        // 왼쪽 위는 같고, 오른쪽 아래 각인 영역은 더 붉다.
        let l = DateStamp.layout(imageSize: Size2(Double(stamped.width), Double(stamped.height)))
        var found = false
        let y = stamped.height - Int(l.bottom) - Int(l.height / 2)
        for x in stride(from: Int(l.right) - Int(l.height * 6), to: Int(l.right), by: 2) {
            let a = try pixel(stamped.data, x: x, y: y), b = try pixel(plain.data, x: x, y: y)
            if a[0] - b[0] > 0.2 { found = true; break }
        }
        XCTAssertTrue(found, "오른쪽 아래에 주황 글자가 있어야 한다")
        let corner = try pixel(stamped.data, x: 20, y: 20), cornerPlain = try pixel(plain.data, x: 20, y: 20)
        XCTAssertEqual(corner[0], cornerPlain[0], accuracy: 0.03)
    }

    // MARK: 흑백 색 필터

    func testRedFilterDarkensBlueOnBlackAndWhiteFilm() throws {
        let bw = try XCTUnwrap(catalog.looks.first { $0.film.isMonochrome })
        // 선형 값 그대로(CIColor(red:green:blue:)는 sRGB 값으로 해석된다)
        let blue = CIImage(color: CIColor(red: 0.05, green: 0.15, blue: 0.6, colorSpace: linear)!)
            .cropped(to: CGRect(x: 0, y: 0, width: 64, height: 64))
        func render(_ filter: BWFilter) -> [Float] {
            let r = FilterRecipe.compose(body: bw.body, lens: catalog.lenses[0], film: bw.film, virtualAperture: 16,
                                         renderEV: 0, shortSidePx: 64, seed: 1, bwFilter: filter)
            var px = [Float](repeating: 0, count: 4)
            SharedCI.context.render(FilterPipeline.applyBody(blue, r), toBitmap: &px, rowBytes: 16,
                                    bounds: CGRect(x: 32, y: 32, width: 1, height: 1), format: .RGBAf,
                                    colorSpace: CGColorSpace(name: CGColorSpace.linearSRGB))
            return px
        }
        let plain = render(.none), red = render(.red)
        XCTAssertEqual(red[0], red[1], accuracy: 1e-4, "흑백")
        XCTAssertEqual(red[1], red[2], accuracy: 1e-4)
        // 필터가 없으면 바디 단계는 색 그대로이고 흑백은 필름 단계에서 된다: 비교는 선형 밝기(Rec.709)로.
        let plainLuma = 0.2126 * plain[0] + 0.7152 * plain[1] + 0.0722 * plain[2]
        XCTAssertEqual(Double(plainLuma), 0.1612, accuracy: 0.01, "입력이 선형 값으로 들어갔는지")
        XCTAssertLessThan(red[0], plainLuma * 0.5, "빨강 필터는 파란 하늘을 1스톱 넘게 어둡게 (\(red[0]) vs \(plainLuma))")
    }

    // MARK: 다중 노출·하프 프레임

    func testMultipleExposureAveragesLinearLight() {
        let ext = CGRect(x: 0, y: 0, width: 8, height: 8)
        let a = CIImage(color: CIColor(red: 0.8, green: 0, blue: 0, colorSpace: linear)!).cropped(to: ext)
        let b = CIImage(color: CIColor(red: 0, green: 0, blue: 0.4, colorSpace: linear)!).cropped(to: ext)
        var px = [Float](repeating: 0, count: 4)
        SharedCI.context.render(PhotoProcessor.multipleExposure(a, b, extent: ext), toBitmap: &px, rowBytes: 16,
                                bounds: CGRect(x: 4, y: 4, width: 1, height: 1), format: .RGBAf,
                                colorSpace: CGColorSpace(name: CGColorSpace.linearSRGB))
        XCTAssertEqual(px[0], 0.4, accuracy: 0.01)
        XCTAssertEqual(px[2], 0.2, accuracy: 0.01)
        XCTAssertEqual(px[3], 1, accuracy: 0.001)
    }

    func testMultipleExposureMakesOneFrameOfSecondSize() throws {
        var s = snapshot(aspect: .threeTwo)
        s.composite = .multipleExposure
        let first = PhotoProcessor.HeldFrame(photo: try flatCapture(.white, size: CGSize(width: 1200, height: 900)), snapshot: s)
        let out = try PhotoProcessor.process(try flatCapture(.black), snapshot: s, held: first)
        XCTAssertEqual(out.width, 800)
        XCTAssertEqual(out.height, 1200)
        XCTAssertNil(out.depthOfField, "겹친 두 장에는 심도를 쓰지 않는다")
        // 흰색 + 검정을 반씩: 가운데는 회색(검정도 흰색도 아님)
        let mid = try pixel(out.data, x: 400, y: 600)
        XCTAssertGreaterThan(mid[1], 0.3)
        XCTAssertLessThan(mid[1], 0.95)
    }

    func testHalfFramePutsTwoPortraitHalvesSideBySide() throws {
        var s = snapshot(aspect: .threeTwo)
        s.composite = .halfFrame
        let first = PhotoProcessor.HeldFrame(photo: try flatCapture(.white), snapshot: s)
        let out = try PhotoProcessor.process(try flatCapture(.black), snapshot: s, held: first)
        // 900×1200 세로 반쪽(4:3) 두 장 + 사이 띠 → 가로 한 컷
        XCTAssertEqual(out.height, 1200)
        XCTAssertEqual(out.width, 900 * 2 + 18)
        let left = try pixel(out.data, x: 300, y: 600), right = try pixel(out.data, x: 1500, y: 600)
        XCTAssertGreaterThan(left[1], right[1] + 0.4, "첫 장(흰색)이 왼쪽")
    }

    func testPanoramaProcessesToWideStrip() throws {
        let out = try PhotoProcessor.process(try flatCapture(.gray, size: CGSize(width: 1300, height: 900)),
                                             snapshot: snapshot(aspect: .panorama))
        XCTAssertEqual(Double(out.width) / Double(out.height), 65.0 / 24.0, accuracy: 0.01)
        XCTAssertEqual(out.width, 1300)
    }

    // MARK: 설정

    private final class FakePhotos: PhotosSaving {
        func authorizationStatus() -> PHAuthorizationStatus { .denied }
        func requestAuthorization(_ completion: @escaping (PHAuthorizationStatus) -> Void) { completion(.denied) }
        func save(fileURL: URL, completion: @escaping (Result<String, PhotosSaveFailure>) -> Void) {
            completion(.failure(.retryable("test")))
        }
    }

    func testUpdateBannerShownOncePerNewVersion() throws {
        let suite = "hanroll.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let json = #"{"apps":[{"bundleIdentifier":"com.example.hanroll.app","versions":[{"version":"0.3.2","buildVersion":"31"}]}]}"#
        var fetches = 0
        var reply: Data? = Data(json.utf8)
        let model = AppModel(camera: SimulatedCameraService(), photos: FakePhotos(), store: nil,
                             catalog: try Catalog.bundled(), defaults: defaults,
                             fetchUpdateSource: { _, done in fetches += 1; done(reply) })
        let t0 = Date(timeIntervalSince1970: 2_000_000_000)
        // 다른 안내(앨범 없음 등)는 빼고 새 버전 안내만 센다
        func updates(_ m: AppModel) -> [Banner] { m.banners.filter { $0.action == .openUpdate } }

        // 받기 실패: 알림 없음, 시각도 남기지 않아 곧바로 다시 시도
        reply = nil
        model.checkForUpdate(now: t0, installedVersion: "0.3.1", installedBuild: "26")
        XCTAssertTrue(updates(model).isEmpty)
        reply = Data(json.utf8)
        model.checkForUpdate(now: t0, installedVersion: "0.3.1", installedBuild: "26")
        XCTAssertEqual(fetches, 2)
        XCTAssertEqual(updates(model).count, 1)
        XCTAssertTrue(updates(model).first?.text.contains("0.3.2") ?? false)

        // 6시간 안에는 받지 않는다
        model.checkForUpdate(now: t0.addingTimeInterval(3600), installedVersion: "0.3.1", installedBuild: "26")
        XCTAssertEqual(fetches, 2)

        // 같은 버전은 다시 알리지 않는다
        model.dismiss(try XCTUnwrap(updates(model).first))
        model.checkForUpdate(now: t0.addingTimeInterval(7 * 3600), installedVersion: "0.3.1", installedBuild: "26")
        XCTAssertEqual(fetches, 3)
        XCTAssertTrue(updates(model).isEmpty)

        // 이미 최신이면 알리지 않는다
        let fresh = AppModel(camera: SimulatedCameraService(), photos: FakePhotos(), store: nil,
                             catalog: try Catalog.bundled(), defaults: UserDefaults(suiteName: suite + ".b")!,
                             fetchUpdateSource: { _, done in done(Data(json.utf8)) })
        defer { UserDefaults().removePersistentDomain(forName: suite + ".b") }
        fresh.checkForUpdate(now: t0, installedVersion: "0.3.2", installedBuild: "31")
        XCTAssertTrue(updates(fresh).isEmpty)
    }

    func testFeatureSettingsPersistButCompositeAndBulbDoNot() throws {
        let suite = "hanroll.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        func make() throws -> AppModel {
            AppModel(camera: SimulatedCameraService(), photos: FakePhotos(), store: nil,
                     catalog: try Catalog.bundled(), defaults: defaults)
        }
        let model = try make()
        XCTAssertEqual(model.selfTimer, .off)
        XCTAssertNil(model.compositeMode)
        model.selfTimer = .ten
        model.dateStampEnabled = true
        model.bwFilter = .red
        model.pushPull = 2
        model.compositeMode = .halfFrame
        model.bulbEnabled = true
        XCTAssertEqual(model.captureAspect, .fourThree, "하프 프레임은 반쪽을 보여 준다")
        let again = try make()
        XCTAssertEqual(again.selfTimer, .ten)
        XCTAssertTrue(again.dateStampEnabled)
        XCTAssertEqual(again.bwFilter, .red)
        XCTAssertEqual(again.pushPull, 2)
        XCTAssertNil(again.compositeMode)
        XCTAssertFalse(again.bulbEnabled)
        XCTAssertEqual(again.exposureIndex, again.film.iso * 4)
    }
}
