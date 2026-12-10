import CoreImage
import HanrollCore
import ImageIO
import XCTest
@testable import Hanroll

/// ND 필터 장노출: 프레임 평균, 움직이는 것의 흐름, 손떨림 맞춤, 방향, 사진 처리 연결
final class LongExposureTests: XCTestCase {
    // 손떨림을 재는 작은 이미지(긴 변 256)와 같은 크기라 이동이 픽셀 단위로 맞는다.
    private let w = 256, h = 192
    private var ext: CGRect { CGRect(x: 0, y: 0, width: w, height: h) }

    /// 선형 sRGB float 픽셀(R 채널만)
    private func red(_ image: CIImage) -> [Float] {
        var out = [Float](repeating: 0, count: w * h * 4)
        out.withUnsafeMutableBytes { ptr in
            SharedCI.context.render(image.cropped(to: ext), toBitmap: ptr.baseAddress!, rowBytes: w * 16,
                                    bounds: ext, format: .RGBAf, colorSpace: CGColorSpace(name: CGColorSpace.linearSRGB))
        }
        return stride(from: 0, to: out.count, by: 4).map { out[$0] }
    }

    private func at(_ px: [Float], _ x: Int, _ y: Int) -> Float { px[y * w + x] }

    private func finish(_ stacker: LongExposureStacker) -> (CIImage?, Int) {
        let done = expectation(description: "finish")
        var image: CIImage?
        var frames = 0
        stacker.finish { img, n, _ in
            image = img
            frames = n
            done.fulfill()
        }
        wait(for: [done], timeout: 20)
        return (image, frames)
    }

    func testAveragesFramesKeepingBrightness() throws {
        let stacker = LongExposureStacker(align: false)
        let dark = CIImage(color: CIColor(red: 0.2, green: 0.2, blue: 0.2)).cropped(to: ext)
        let bright = CIImage(color: CIColor(red: 0.6, green: 0.6, blue: 0.6)).cropped(to: ext)
        for i in 0..<10 { stacker.addSynchronously(i % 2 == 0 ? dark : bright) }
        let (image, frames) = finish(stacker)
        XCTAssertEqual(frames, 10)
        let out = red(try XCTUnwrap(image))
        let a = at(red(dark), 128, 96), b = at(red(bright), 128, 96)
        XCTAssertEqual(at(out, 128, 96), (a + b) / 2, accuracy: 0.004)
        XCTAssertEqual(at(out, 5, 5), (a + b) / 2, accuracy: 0.004)
    }

    func testMovingLightLeavesStreak() throws {
        // 어두운 배경에서 밝은 점이 프레임마다 20px씩 옆으로 간다 → 지나간 자리마다 1/10 밝기의 줄
        let stacker = LongExposureStacker(align: false)
        let background = CIImage(color: .black).cropped(to: ext)
        for i in 0..<10 {
            let spot = CIImage(color: .white).cropped(to: CGRect(x: 20 + 20 * i, y: 86, width: 20, height: 20))
            stacker.addSynchronously(spot.composited(over: background))
        }
        let (image, frames) = finish(stacker)
        XCTAssertEqual(frames, 10)
        let out = red(try XCTUnwrap(image))
        for x in [30, 110, 210] {
            XCTAssertEqual(at(out, x, 96), 0.1, accuracy: 0.01, "x=\(x)")
        }
        XCTAssertEqual(at(out, 240, 96), 0, accuracy: 0.002)
    }

    /// 손떨림처럼 장면 전체가 조금씩 밀린 프레임은 맞춰서 더하므로 정지한 장면이 또렷하게 남는다.
    func testHandShakeIsAligned() throws {
        let pattern = Self.texture()
        func frame(_ dx: CGFloat, _ dy: CGFloat) -> CIImage {
            pattern.transformed(by: CGAffineTransform(translationX: dx, y: dy)).cropped(to: ext)
        }
        let reference = LongExposureStacker.small(frame(0, 0)).image
        guard LongExposureStacker.registration(floating: LongExposureStacker.small(frame(6, -4)).image,
                                               reference: reference) != nil else {
            throw XCTSkip("이 환경에서는 Vision 정합을 쓸 수 없어요")
        }
        let shifts: [(CGFloat, CGFloat)] = [(0, 0), (6, -4), (-5, 3), (9, 7), (-8, -6), (3, -9), (-7, 8)]
        func stack(align: Bool) throws -> [Float] {
            let stacker = LongExposureStacker(align: align)
            for (dx, dy) in shifts { stacker.addSynchronously(frame(dx, dy)) }
            let (image, frames) = finish(stacker)
            XCTAssertEqual(frames, shifts.count)
            return red(try XCTUnwrap(image))
        }
        let truth = red(frame(0, 0))
        func error(_ px: [Float]) -> Float {
            var sum: Float = 0
            var n: Float = 0
            for y in 40..<(h - 40) { for x in 40..<(w - 40) { sum += abs(at(px, x, y) - at(truth, x, y)); n += 1 } }
            return sum / n
        }
        let plain = error(try stack(align: false))
        let aligned = error(try stack(align: true))
        XCTAssertGreaterThan(plain, 0.05, "맞추지 않으면 흐려져야 한다")
        XCTAssertLessThan(aligned, plain * 0.4, "맞추면 훨씬 또렷해야 한다")
    }

    /// 8px 크기의 부드러운 불투명 무늬(정합하기 좋은 질감). CIRandomGenerator는 알파도 무작위라 불투명하게 만든다.
    static func texture() -> CIImage {
        CIFilter(name: "CIRandomGenerator")!.outputImage!
            .settingAlphaOne(in: CGRect(x: -2000, y: -2000, width: 4000, height: 4000))
            .transformed(by: CGAffineTransform(scaleX: 8, y: 8))
    }

    /// Vision 이동 정합이 돌려주는 값의 방향·크기를 기록한다(후보 중 하나가 실제 보정값과 맞아야 한다).
    func testVisionRegistrationGivesShiftUpToSign() throws {
        let pattern = Self.texture()
        let reference = LongExposureStacker.small(pattern.cropped(to: ext)).image
        let moved = LongExposureStacker.small(pattern.transformed(by: CGAffineTransform(translationX: 6, y: -4)).cropped(to: ext)).image
        guard let t = LongExposureStacker.registration(floating: moved, reference: reference) else {
            throw XCTSkip("이 환경에서는 Vision 정합을 쓸 수 없어요")
        }
        let note = "Vision 변환 a=\(t.a) b=\(t.b) c=\(t.c) d=\(t.d) tx=\(t.tx) ty=\(t.ty)"
        XCTAssertEqual(abs(t.tx), 6, accuracy: 1.5, note)
        XCTAssertEqual(abs(t.ty), 4, accuracy: 1.5, note)
        // 옮긴 프레임을 첫 프레임에 맞추는 이동은 (−6, +4): 차이가 가장 작은 후보가 그것이어야 한다.
        let still = LongExposureStacker.difference(reference, moved, shift: .zero)
        let right = LongExposureStacker.difference(reference, moved, shift: CGPoint(x: -6, y: 4))
        let wrong = LongExposureStacker.difference(reference, moved, shift: CGPoint(x: 6, y: -4))
        XCTAssertLessThan(right, still * 0.3, "차이 계산: 맞춘 쪽 \(right), 그대로 \(still)")
        XCTAssertLessThan(right, wrong * 0.3, "차이 계산: 맞춘 쪽 \(right), 반대 \(wrong)")
        print("[LongExposureTests] \(note) still=\(still) right=\(right) wrong=\(wrong)")
    }

    func testUprightRotatesForLandscapeShots() {
        // 세로 300×400 프레임의 위쪽에 흰 띠
        let size = CGRect(x: 0, y: 0, width: 300, height: 400)
        let img = CIImage(color: .white).cropped(to: CGRect(x: 0, y: 380, width: 300, height: 20))
            .composited(over: CIImage(color: .black).cropped(to: size))
        XCTAssertEqual(LongExposureStacker.upright(img, orientation: .portrait).extent, size)
        XCTAssertEqual(LongExposureStacker.upright(img, orientation: .portraitUpsideDown).extent, size)
        let left = LongExposureStacker.upright(img, orientation: .landscapeLeft)
        XCTAssertEqual(left.extent, CGRect(x: 0, y: 0, width: 400, height: 300))
        XCTAssertEqual(LongExposureStacker.upright(img, orientation: .landscapeRight).extent.size, CGSize(width: 400, height: 300))
        // 기기 위쪽이 왼쪽을 향한 가로(landscapeLeft): 프레임의 위쪽은 반시계로 돌아 왼쪽 끝이 된다.
        func value(_ image: CIImage, _ x: CGFloat, _ y: CGFloat) -> Float {
            var px = [Float](repeating: 0, count: 4)
            SharedCI.context.render(image, toBitmap: &px, rowBytes: 16, bounds: CGRect(x: x, y: y, width: 1, height: 1),
                                    format: .RGBAf, colorSpace: nil)
            return px[0]
        }
        XCTAssertGreaterThan(value(left, 5, 150), 0.9)
        XCTAssertLessThan(value(left, 395, 150), 0.1)
        let right = LongExposureStacker.upright(img, orientation: .landscapeRight)
        XCTAssertGreaterThan(value(right, 395, 150), 0.9)
    }

    func testStackedImageGoesThroughPhotoProcessing() throws {
        let catalog = try Catalog.bundled()
        let frame = CIImage(color: CIColor(red: 0.5, green: 0.4, blue: 0.3)).cropped(to: CGRect(x: 0, y: 0, width: 300, height: 400))
        let upright = LongExposureStacker.upright(frame, orientation: .landscapeLeft)
        let data = try XCTUnwrap(LongExposureStacker.encode(upright, iso: 50, seconds: 2))
        let photo = CapturedPhoto(data: data, actualISO: 50, actualDuration: 2)
        let snap = CaptureSnapshot(body: catalog.looks[0].body, lens: catalog.lenses[0], film: catalog.looks[0].film,
                                   aspect: .fourThree, mode: .auto, sensorISO: 50, shutter: 2, bias: 0,
                                   virtualAperture: 8, renderEV: 0, frontCamera: false, grainSeed: 3,
                                   zoomKind: "광학", effectiveFocalLength: 28,
                                   ndFilter: .nd1000, stackedFrames: 60, frameShutter: 1.0 / 500)
        let out = try PhotoProcessor.process(photo, snapshot: snap)
        XCTAssertEqual(out.width, 400)
        XCTAssertEqual(out.height, 300)
        let src = try XCTUnwrap(CGImageSourceCreateWithData(out.data as CFData, nil))
        let props = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String: Any])
        let exif = props[kCGImagePropertyExifDictionary as String] as? [String: Any]
        XCTAssertEqual(exif?[kCGImagePropertyExifExposureTime as String] as? Double ?? 0, 2, accuracy: 1e-6)
    }
}
