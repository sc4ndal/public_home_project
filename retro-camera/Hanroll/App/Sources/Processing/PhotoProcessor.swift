import CoreImage
import Foundation
import HanrollCore
import ImageIO

enum PhotoProcessingError: LocalizedError {
    case decodeFailed
    case renderFailed
    case encodeFailed
    case locationNotRemoved

    var errorDescription: String? {
        switch self {
        case .decodeFailed: return "촬영한 사진을 읽지 못했어요."
        case .renderFailed: return "필터를 적용하지 못했어요."
        case .encodeFailed: return "사진 파일을 만들지 못했어요."
        case .locationNotRemoved: return "위치 정보를 제거하지 못해 저장을 중단했어요."
        }
    }
}

struct ProcessedPhoto {
    var data: Data
    var format: PhotoFileFormat
    var fileExtension: String { format.fileExtension }
    var width: Int
    var height: Int
    /// 실제로 적용한 심도 계획(피사체를 찾지 못했거나 흐림이 없으면 nil)
    var depthOfField: DepthOfField.Plan?
}

/// 촬영 원본 → 방향(EXIF) 정규화 → 화면 비율 크롭 → (다중 노출·하프 프레임 합치기) → 피사체 분리(심도)
/// → 바디/렌즈/(날짜 각인 빛)/필름 → 위치 메타데이터 제거 → HEIC(불가 시 JPEG, PhotoFileFormat.preference).
enum PhotoProcessor {
    static let software = "Hanroll"

    /// 다중 노출·하프 프레임에서 먼저 찍어 둔 한 장
    struct HeldFrame {
        var photo: CapturedPhoto
        var snapshot: CaptureSnapshot
    }

    /// 방향을 바로 세우고 비율대로 자른 한 장
    private struct Prepared {
        var image: CIImage
        var size: CGSize
        var rawProps: [String: Any]
        var colorSpace: CGColorSpace
        var fullDiagonal: Double
    }

    private static func prepare(_ photo: CapturedPhoto, aspect: AspectRatio) throws -> Prepared {
        guard let source = CGImageSourceCreateWithData(photo.data as CFData, nil),
              let rawProps = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any] else {
            throw PhotoProcessingError.decodeFailed
        }
        // EXIF 방향을 픽셀에 반영(여기서 한 번만). 이후 방향값은 1로 기록한다.
        guard let decoded = CIImage(data: photo.data, options: [.applyOrientationProperty: true]) else {
            throw PhotoProcessingError.decodeFailed
        }
        let upright = decoded.transformed(by: CGAffineTransform(translationX: -decoded.extent.minX, y: -decoded.extent.minY))
        // 화면 비율 크롭(프리뷰와 같은 함수)
        let size = Size2(Double(upright.extent.width), Double(upright.extent.height))
        let crop = aspect.centeredCrop(in: size)
        let cropRect = CGRect(x: crop.x, y: crop.y, width: crop.width, height: crop.height).integral
            .intersection(upright.extent)
        let cropped = upright.cropped(to: cropRect)
            .transformed(by: CGAffineTransform(translationX: -cropRect.minX, y: -cropRect.minY))
        return Prepared(image: cropped, size: cropRect.size, rawProps: rawProps,
                        colorSpace: decoded.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB)!,
                        fullDiagonal: Double(hypot(upright.extent.width, upright.extent.height)))
    }

    /// 크기가 다른 한 장을 목표 크기에 꽉 차게(가운데 기준) 맞춘다.
    static func fill(_ image: CIImage, to size: CGSize) -> CIImage {
        let e = image.extent
        guard e.width > 0, e.height > 0, size.width > 0, size.height > 0 else { return image }
        let k = max(size.width / e.width, size.height / e.height)
        var img = image.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
        if abs(k - 1) > 0.0005 {
            img = img.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: k, kCIInputAspectRatioKey: 1])
        }
        let s = img.extent
        return img.transformed(by: CGAffineTransform(translationX: (size.width - s.width) / 2 - s.minX,
                                                     y: (size.height - s.height) / 2 - s.minY))
            .cropped(to: CGRect(origin: .zero, size: size))
    }

    /// 두 노출을 한 컷에: 선형 광량을 더하고 반으로(측광이 두 번 노출에 맞춰 각각 1스톱 줄인 것과 같다).
    static func multipleExposure(_ a: CIImage, _ b: CIImage, extent ext: CGRect) -> CIImage {
        func half(_ img: CIImage) -> CIImage {
            img.applyingFilter("CIColorMatrix", parameters: [
                "inputRVector": CIVector(x: 0.5, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: 0.5, z: 0, w: 0),
                "inputBVector": CIVector(x: 0, y: 0, z: 0.5, w: 0), "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
            ])
        }
        return half(a.cropped(to: ext)).applyingFilter("CIAdditionCompositing", parameters: [
            kCIInputBackgroundImageKey: half(b.cropped(to: ext)),
        ]).settingAlphaOne(in: ext).cropped(to: ext)
    }

    /// 한 장을 필터까지 적용한다(심도·날짜 각인 포함).
    private static func develop(_ p: Prepared, snapshot: CaptureSnapshot, depthAllowed: Bool)
        -> (image: CIImage, depth: DepthOfField.Plan?) {
        let ext = CGRect(origin: .zero, size: p.size)
        // 심도: 찍은 사진에서 피사체를 찾아 가상 조리개만큼 배경을 흐린다.
        let depth = depthAllowed ? depthLayer(for: p.image, snapshot: snapshot, fullDiagonalPx: p.fullDiagonal) : nil
        let recipe = FilterRecipe.compose(snapshot: snapshot, shortSidePx: Double(min(p.size.width, p.size.height)))
        let light = snapshot.dateStamp.flatMap { DateStampRenderer.light(text: $0, imageSize: p.size) }
        let filtered = FilterPipeline.apply(p.image, recipe: recipe, depth: depth?.layer, quality: .full, light: light)
        return (filtered.cropped(to: ext), depth?.plan)
    }

    /// held가 있으면 snapshot.composite 방식으로 먼저 찍은 한 장과 합친다.
    /// formats: 앞에서부터 써 볼 파일 형식(테스트에서 바꿔 끼움)
    static func process(_ photo: CapturedPhoto, snapshot: CaptureSnapshot, held: HeldFrame? = nil,
                        formats: [PhotoFileFormat] = PhotoFileFormat.preference) throws -> ProcessedPhoto {
        try autoreleasepool {
            let output: CIImage
            let outSize: CGSize
            var depthPlan: DepthOfField.Plan?
            let main: Prepared
            switch (snapshot.composite, held) {
            case (.halfFrame?, let first?):
                // 하프 프레임: 4:3 반쪽 두 장을 따로 현상해(감광·입자가 반쪽마다) 3:2 한 컷에 붙인다.
                main = try prepare(photo, aspect: FrameComposite.halfAspect)
                var firstPrepared = try prepare(first.photo, aspect: FrameComposite.halfAspect)
                firstPrepared.image = fill(firstPrepared.image, to: main.size)
                firstPrepared.size = main.size
                var firstSnap = first.snapshot
                firstSnap.dateStamp = nil
                let a = develop(firstPrepared, snapshot: firstSnap, depthAllowed: true).image
                let b = develop(main, snapshot: snapshot, depthAllowed: true)
                let layout = FrameComposite.halfFrameLayout(half: Size2(Double(main.size.width), Double(main.size.height)))
                outSize = CGSize(width: layout.canvas.width, height: layout.canvas.height)
                let canvas = CIImage(color: .black).cropped(to: CGRect(origin: .zero, size: outSize))
                output = b.image.transformed(by: CGAffineTransform(translationX: layout.second.x, y: layout.second.y))
                    .composited(over: a.transformed(by: CGAffineTransform(translationX: layout.first.x, y: layout.first.y))
                        .composited(over: canvas))
                    .cropped(to: CGRect(origin: .zero, size: outSize))
            case (.multipleExposure?, let first?):
                // 다중 노출: 필름에 빛이 두 번 들어간다. 심도는 두 장의 피사체가 겹치므로 쓰지 않는다.
                main = try prepare(photo, aspect: snapshot.aspect)
                let firstPrepared = try prepare(first.photo, aspect: snapshot.aspect)
                let firstImage = fill(firstPrepared.image, to: main.size)
                var merged = main
                merged.image = multipleExposure(firstImage, main.image, extent: CGRect(origin: .zero, size: main.size))
                output = develop(merged, snapshot: snapshot, depthAllowed: false).image
                outSize = main.size
            default:
                main = try prepare(photo, aspect: snapshot.aspect)
                let d = develop(main, snapshot: snapshot, depthAllowed: true)
                output = d.image
                depthPlan = d.depth
                outSize = main.size
            }

            guard let cg = SharedCI.context.createCGImage(output, from: CGRect(origin: .zero, size: outSize),
                                                          format: .RGBA8, colorSpace: main.colorSpace) else {
                throw PhotoProcessingError.renderFailed
            }

            // 위치 정보 제거 + 방향 1 + 실제 크기
            var props = MetadataSanitizer.sanitize(main.rawProps, pixelsAreUpright: true, software: software)
            props.removeValue(forKey: kCGImagePropertyPixelWidth as String)
            props.removeValue(forKey: kCGImagePropertyPixelHeight as String)
            if var exif = props[kCGImagePropertyExifDictionary as String] as? [String: Any] {
                exif[kCGImagePropertyExifPixelXDimension as String] = cg.width
                exif[kCGImagePropertyExifPixelYDimension as String] = cg.height
                props[kCGImagePropertyExifDictionary as String] = exif
            }

            // 인코딩: HEIC를 먼저, 안 되면 JPEG. 내용이 그 형식이 맞는지 확인한 결과만 쓴다.
            guard let encoded = PhotoFileFormat.firstUsable(formats, encode: { encode(cg, props: props, format: $0) }) else {
                throw PhotoProcessingError.encodeFailed
            }

            // 저장 직전 확인: 결과 파일에 위치 정보가 남아 있으면 저장하지 않는다.
            if let out = CGImageSourceCreateWithData(encoded.data as CFData, nil),
               let outProps = CGImageSourceCopyPropertiesAtIndex(out, 0, nil) as? [String: Any],
               MetadataSanitizer.containsLocation(outProps) {
                throw PhotoProcessingError.locationNotRemoved
            }
            return ProcessedPhoto(data: encoded.data, format: encoded.format, width: cg.width, height: cg.height,
                                  depthOfField: depthPlan)
        }
    }

    /// 가상 조리개 흐림이 눈에 보일 만할 때만 피사체를 분리한다(일회용 f/10처럼 거의 안 흐려지면 건너뜀).
    static func depthLayer(for image: CIImage, snapshot s: CaptureSnapshot,
                           fullDiagonalPx: Double) -> (layer: DepthLayer, plan: DepthOfField.Plan)? {
        let rough = DepthOfField.plan(focal35: s.effectiveFocalLength, fNumber: s.virtualAperture,
                                      faceWidthFraction: nil, lensPosition: s.lensPosition,
                                      manualFocus: s.manualFocus ?? false, minimumFocusMM: s.minimumFocusMM)
        // 피사체가 가까울수록 더 흐려지므로, 가까운 인물(얼굴이 큰 경우)도 고려해 넉넉하게 판단한다.
        let closeUp = DepthOfField.plan(focal35: s.effectiveFocalLength, fNumber: s.virtualAperture,
                                        subjectDistance: 0.5, focusDistance: nil, subjectFromFace: true)
        guard max(rough.backgroundBlur, rough.subjectBlur, closeUp.backgroundBlur) * fullDiagonalPx / 2 >= 1 else { return nil }
        guard let analysis = SubjectMasker.analyze(image, maxSide: 1024) else { return nil }
        let (layer, plan) = SubjectMasker.depthLayer(analysis, focal35: s.effectiveFocalLength, fNumber: s.virtualAperture,
                                                     lensPosition: s.lensPosition, manualFocus: s.manualFocus ?? false,
                                                     minimumFocusMM: s.minimumFocusMM, fullDiagonalPx: fullDiagonalPx)
        return layer.isVisible ? (layer, plan) : nil
    }

    static func encode(_ image: CGImage, props: [String: Any], format: PhotoFileFormat) -> Data? {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, format.typeIdentifier as CFString, 1, nil) else { return nil }
        var p = props
        p[kCGImageDestinationLossyCompressionQuality as String] = 0.9
        CGImageDestinationAddImage(dest, image, p as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }
}
