import CoreImage
import Foundation
import HanrollCore
import ImageIO
import UniformTypeIdentifiers
import Vision

/// 비디오 큐에서 받은 프레임을 프리뷰 말고 다른 곳(장노출)에도 넘긴다. 스레드에 안전하다.
final class FrameTap {
    private let lock = NSLock()
    private var sink: ((CIImage) -> Void)?

    func set(_ sink: ((CIImage) -> Void)?) {
        lock.lock()
        self.sink = sink
        lock.unlock()
    }

    func send(_ frame: CIImage) {
        lock.lock()
        let s = sink
        lock.unlock()
        s?(frame)
    }
}

/// ND 필터 장노출: 들어온 프레임을 손떨림만큼 옮겨 맞춘 뒤 선형 광량으로 평균한다.
/// 프레임마다 노출이 맞으므로 평균의 밝기는 그대로이고, 움직이는 것(물·구름·사람·차 불빛)만 모은 시간만큼 흐려진다.
/// 프레임은 비디오 큐에서 들어오고, 무거운 일은 자기 직렬 큐에서 한다. 앞 프레임을 처리하는 동안 온 프레임은 건너뛴다.
final class LongExposureStacker {
    /// 평균 이미지의 긴 변 최대 길이. 2560×1920 float 버퍼는 약 79MB.
    static let defaultMaxLongSide: CGFloat = 2560
    /// 손떨림을 재는 작은 이미지의 긴 변
    static let alignSide: CGFloat = 256
    /// 평균을 내는 선형(빛의 양) 색공간
    static let linearSpace = CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!

    private let maxLongSide: CGFloat
    private let align: Bool
    private let queue = DispatchQueue(label: "hanroll.longexposure", qos: .userInitiated)
    private let lock = NSLock()
    private var busy = false
    private var closed = false

    // 아래 값은 queue에서만 다룬다.
    private var accumulator: CIImageAccumulator?
    private var extent = CGRect.zero
    private var reference: CIImage?
    /// Vision 변환을 어느 방향으로 써야 맞는지(처음 확실히 맞춘 프레임에서 정한다)
    private var convention: Int?
    private var count = 0
    private var aligned = 0

    init(maxLongSide: CGFloat = LongExposureStacker.defaultMaxLongSide, align: Bool = true) {
        self.maxLongSide = maxLongSide
        self.align = align
    }

    /// 비디오 큐에서 호출. 앞 프레임을 처리 중이면 이 프레임은 버린다.
    func add(_ frame: CIImage) {
        lock.lock()
        guard !busy, !closed else {
            lock.unlock()
            return
        }
        busy = true
        lock.unlock()
        queue.async { [self] in
            accumulate(frame)
            lock.lock()
            busy = false
            lock.unlock()
        }
    }

    /// 테스트용: 건너뛰지 않고 바로 더한다.
    func addSynchronously(_ frame: CIImage) {
        queue.sync { accumulate(frame) }
    }

    /// 더 받지 않고, 지금까지의 평균 이미지·프레임 수·위치를 맞춘 프레임 수를 돌려준다(이 객체의 큐에서 호출).
    func finish(_ completion: @escaping (_ image: CIImage?, _ frames: Int, _ aligned: Int) -> Void) {
        lock.lock()
        closed = true
        lock.unlock()
        queue.async { [self] in
            completion(accumulator.map { $0.image().cropped(to: extent) }, count, aligned)
        }
    }

    private func accumulate(_ frame: CIImage) {
        autoreleasepool {
            let fe = frame.extent
            guard fe.width >= 8, fe.height >= 8, fe.width.isFinite, fe.height.isFinite else { return }
            var img = frame.transformed(by: CGAffineTransform(translationX: -fe.minX, y: -fe.minY))
            let s = min(1, maxLongSide / max(fe.width, fe.height))
            if s < 1 {
                img = img.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: s, kCIInputAspectRatioKey: 1])
            }
            let ext = CGRect(x: 0, y: 0, width: floor(fe.width * s), height: floor(fe.height * s))
            img = img.cropped(to: ext)

            guard let acc = accumulator else {
                // 색공간을 지정하지 않으면 sRGB(감마) 값으로 섞여 평균이 어두워진다. 빛의 양으로 평균하도록 선형 공간을 쓴다.
                let made: CIImageAccumulator? = CIImageAccumulator(extent: ext, format: .RGBAf, colorSpace: Self.linearSpace)
                guard let acc = made else { return }
                acc.setImage(img)
                accumulator = acc
                extent = ext
                count = 1
                if align { reference = Self.small(img).image }
                return
            }
            // 카메라를 바꾸는 등 크기가 달라진 프레임은 버린다.
            guard ext.size == extent.size else { return }
            if align, let ref = reference, let shift = translation(for: img, reference: ref) {
                img = img.clampedToExtent().transformed(by: shift).cropped(to: ext)
                aligned += 1
            }
            count += 1
            // 누적 평균: avg ← avg + (frame − avg) / n
            let mixed = acc.image().applyingFilter("CIDissolveTransition", parameters: [
                kCIInputTargetImageKey: img, kCIInputTimeKey: 1.0 / Double(count),
            ]).cropped(to: ext)
            acc.setImage(mixed)
        }
    }

    // MARK: 손떨림 맞춤

    /// 이 프레임을 첫 프레임에 맞추는 이동(평균 이미지 픽셀 단위). 맞출 필요가 없거나 실패하면 nil.
    private func translation(for img: CIImage, reference ref: CIImage) -> CGAffineTransform? {
        let (floating, s) = Self.small(img)
        // 손떨림으로 보기 어려운 큰 이동(짧은 변의 25% 이상)은 잘못 잰 것으로 본다.
        let limit = 0.25 * min(ref.extent.width, ref.extent.height)
        guard let t = Self.registration(floating: floating, reference: ref),
              t.tx.isFinite, t.ty.isFinite, hypot(t.tx, t.ty) >= 0.25, hypot(t.tx, t.ty) <= limit else { return nil }
        // Vision 변환의 방향·축 규칙을 확신할 수 없어, 후보를 실제로 적용해 차이가 가장 작은 것을 고른다.
        let candidates = [CGPoint(x: t.tx, y: t.ty), CGPoint(x: -t.tx, y: -t.ty),
                          CGPoint(x: t.tx, y: -t.ty), CGPoint(x: -t.tx, y: t.ty)]
        let still = Self.difference(ref, floating, shift: .zero)
        let pick: CGPoint
        if let c = convention {
            pick = candidates[c]
            // 움직이는 물체에 끌려 잘못 잰 경우: 옮겨서 더 나빠지면 옮기지 않는다.
            guard Self.difference(ref, floating, shift: pick) < still else { return nil }
        } else {
            let ds = candidates.map { Self.difference(ref, floating, shift: $0) }
            guard let best = ds.indices.min(by: { ds[$0] < ds[$1] }), ds[best] < still else { return nil }
            if hypot(t.tx, t.ty) >= 1.5, ds[best] < still * 0.8 { convention = best }
            pick = candidates[best]
        }
        return CGAffineTransform(translationX: pick.x / s, y: pick.y / s)
    }

    /// 손떨림을 재는 작은 이미지. 카메라 버퍼를 오래 붙잡지 않도록 바로 그린다.
    static func small(_ img: CIImage) -> (image: CIImage, scale: CGFloat) {
        let e = img.extent
        let s = min(1, alignSide / max(e.width, e.height))
        var out = img.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
        if s < 1 {
            out = out.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: s, kCIInputAspectRatioKey: 1])
        }
        let rect = CGRect(x: 0, y: 0, width: max(1, floor(e.width * s)), height: max(1, floor(e.height * s)))
        if let cg = SharedCI.context.createCGImage(out, from: rect) {
            return (CIImage(cgImage: cg), s)
        }
        return (out.cropped(to: rect), s)
    }

    /// Vision 이동 정합. floating을 reference에 맞추는 이동(작은 이미지 픽셀).
    static func registration(floating: CIImage, reference: CIImage) -> CGAffineTransform? {
        let request = VNTranslationalImageRegistrationRequest(targetedCIImage: floating, options: [:])
        let handler = VNImageRequestHandler(ciImage: reference, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return nil
        }
        let first: VNObservation? = request.results?.first
        return (first as? VNImageTranslationAlignmentObservation)?.alignmentTransform
    }

    /// b를 shift만큼 옮겼을 때 a와의 평균 차이(가장자리 10%는 뺌)
    static func difference(_ a: CIImage, _ b: CIImage, shift: CGPoint) -> Double {
        let e = a.extent
        let inner = e.insetBy(dx: e.width * 0.1, dy: e.height * 0.1)
        let moved = b.clampedToExtent().transformed(by: CGAffineTransform(translationX: shift.x, y: shift.y))
        let diff = moved.applyingFilter("CIDifferenceBlendMode", parameters: [kCIInputBackgroundImageKey: a])
        let avg = diff.applyingFilter("CIAreaAverage", parameters: [kCIInputExtentKey: CIVector(cgRect: inner)])
        var px = [Float](repeating: 0, count: 4)
        SharedCI.context.render(avg, toBitmap: &px, rowBytes: 16,
                                bounds: CGRect(x: avg.extent.minX, y: avg.extent.minY, width: 1, height: 1),
                                format: .RGBAf, colorSpace: nil)
        return Double(px[0] + px[1] + px[2]) / 3
    }

    // MARK: 결과

    /// 세로 프레임을 찍을 때의 기기 방향에 맞게 바로 세운다(아이콘 회전과 반대 방향). 결과 원점은 (0,0).
    static func upright(_ img: CIImage, orientation: PhysicalOrientation) -> CIImage {
        let turned: CIImage
        switch orientation {
        case .portrait: turned = img
        case .landscapeLeft: turned = img.oriented(.left)          // 반시계 90°
        case .landscapeRight: turned = img.oriented(.right)        // 시계 90°
        case .portraitUpsideDown: turned = img.oriented(.down)
        }
        let e = turned.extent
        return turned.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
    }

    /// 16비트 TIFF로 만든다(평균한 계조를 살리려고). 촬영 정보: ISO, 노출 시간 = 모은 시간.
    static func encode(_ img: CIImage, iso: Double, seconds: Double) -> Data? {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let e = img.extent
        guard e.width >= 1, e.height >= 1,
              let cg = SharedCI.context.createCGImage(img, from: e, format: .RGBA16, colorSpace: space) else { return nil }
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.tiff.identifier as CFString, 1, nil) else { return nil }
        var exif: [String: Any] = [kCGImagePropertyExifExposureTime as String: seconds]
        if iso.isFinite, iso > 0 { exif[kCGImagePropertyExifISOSpeedRatings as String] = [iso] }
        let props: [String: Any] = [
            kCGImagePropertyOrientation as String: 1,
            kCGImagePropertyExifDictionary as String: exif,
        ]
        CGImageDestinationAddImage(dest, cg, props as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }
}
