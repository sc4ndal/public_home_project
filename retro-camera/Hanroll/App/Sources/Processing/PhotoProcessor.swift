import CoreImage
import Foundation
import HanrollCore
import ImageIO
import UniformTypeIdentifiers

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
    var fileExtension: String
    var width: Int
    var height: Int
    /// 실제로 적용한 심도 계획(피사체를 찾지 못했거나 흐림이 없으면 nil)
    var depthOfField: DepthOfField.Plan?
}

/// 촬영 원본 → 방향(EXIF) 정규화 → 화면 비율 크롭 → 피사체 분리(심도) → 바디/렌즈/필름 → 위치 메타데이터 제거 → HEIC(불가 시 JPEG).
enum PhotoProcessor {
    static let software = "Hanroll"

    static func process(_ photo: CapturedPhoto, snapshot: CaptureSnapshot) throws -> ProcessedPhoto {
        try autoreleasepool {
            guard let source = CGImageSourceCreateWithData(photo.data as CFData, nil),
                  let rawProps = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any] else {
                throw PhotoProcessingError.decodeFailed
            }
            // 1) EXIF 방향을 픽셀에 반영(여기서 한 번만). 이후 방향값은 1로 기록한다.
            guard let decoded = CIImage(data: photo.data, options: [.applyOrientationProperty: true]) else {
                throw PhotoProcessingError.decodeFailed
            }
            let upright = decoded.transformed(by: CGAffineTransform(translationX: -decoded.extent.minX, y: -decoded.extent.minY))

            // 2) 화면 비율 크롭(프리뷰와 같은 함수)
            let size = Size2(Double(upright.extent.width), Double(upright.extent.height))
            let crop = snapshot.aspect.centeredCrop(in: size)
            let cropRect = CGRect(x: crop.x, y: crop.y, width: crop.width, height: crop.height).integral
                .intersection(upright.extent)
            let cropped = upright.cropped(to: cropRect)
                .transformed(by: CGAffineTransform(translationX: -cropRect.minX, y: -cropRect.minY))

            // 3) 심도: 찍은 사진에서 피사체를 찾아 가상 조리개만큼 배경을 흐린다.
            let fullDiagonal = Double(hypot(upright.extent.width, upright.extent.height))
            let depth = depthLayer(for: cropped, snapshot: snapshot, fullDiagonalPx: fullDiagonal)

            // 4) 셔터 시점 스냅샷으로 필터
            let recipe = FilterRecipe.compose(snapshot: snapshot, shortSidePx: Double(min(cropRect.width, cropRect.height)))
            let filtered = FilterPipeline.apply(cropped, recipe: recipe, depth: depth?.layer, quality: .full)

            let colorSpace = decoded.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB)!
            guard let cg = SharedCI.context.createCGImage(filtered, from: CGRect(origin: .zero, size: cropRect.size),
                                                          format: .RGBA8, colorSpace: colorSpace) else {
                throw PhotoProcessingError.renderFailed
            }

            // 5) 위치 정보 제거 + 방향 1 + 실제 크기
            var props = MetadataSanitizer.sanitize(rawProps, pixelsAreUpright: true, software: software)
            props.removeValue(forKey: kCGImagePropertyPixelWidth as String)
            props.removeValue(forKey: kCGImagePropertyPixelHeight as String)
            if var exif = props[kCGImagePropertyExifDictionary as String] as? [String: Any] {
                exif[kCGImagePropertyExifPixelXDimension as String] = cg.width
                exif[kCGImagePropertyExifPixelYDimension as String] = cg.height
                props[kCGImagePropertyExifDictionary as String] = exif
            }

            // 6) 인코딩
            let encoded: (Data, String)
            if let heic = encode(cg, props: props, type: UTType.heic) {
                encoded = (heic, "heic")
            } else if let jpeg = encode(cg, props: props, type: UTType.jpeg) {
                encoded = (jpeg, "jpg")
            } else {
                throw PhotoProcessingError.encodeFailed
            }

            // 저장 직전 확인: 결과 파일에 위치 정보가 남아 있으면 저장하지 않는다.
            if let out = CGImageSourceCreateWithData(encoded.0 as CFData, nil),
               let outProps = CGImageSourceCopyPropertiesAtIndex(out, 0, nil) as? [String: Any],
               MetadataSanitizer.containsLocation(outProps) {
                throw PhotoProcessingError.locationNotRemoved
            }
            return ProcessedPhoto(data: encoded.0, fileExtension: encoded.1, width: cg.width, height: cg.height,
                                  depthOfField: depth?.plan)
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

    static func encode(_ image: CGImage, props: [String: Any], type: UTType) -> Data? {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { return nil }
        var p = props
        p[kCGImageDestinationLossyCompressionQuality as String] = 0.9
        CGImageDestinationAddImage(dest, image, p as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }
}
