import CoreImage
import Foundation
import HanrollCore
import Vision

/// 사진 속 피사체(사람·사물) 분리 결과. 심도 효과에서 흐리지 않을 부분이다.
struct SubjectAnalysis {
    /// 입력 이미지와 같은 크기(원점 0)의 불투명 회색 마스크(피사체 = 1). 가장자리는 부드럽다.
    var mask: CIImage
    /// 가장 큰 얼굴의 폭(입력 이미지 픽셀). 얼굴이 없으면 nil.
    var faceWidthPx: Double?
    /// 마스크가 화면에서 차지하는 비율(0–1)
    var coverage: Double
}

/// Vision으로 피사체를 찾는다. iOS 17 이상은 전경 분리(사람·동물·사물), 그 아래는 사람 분리.
/// 시뮬레이터처럼 Vision 요청이 실패하면 nil(심도 효과 없음).
enum SubjectMasker {
    /// 화면의 이 비율보다 작게 잡히면 피사체가 없다고 본다.
    static let minimumCoverage = 0.01

    /// image: 원점이 (0,0)인 이미지. maxSide: 분석할 때 줄일 긴 변 길이.
    static func analyze(_ image: CIImage, maxSide: CGFloat) -> SubjectAnalysis? {
        let ext = image.extent
        guard ext.width >= 8, ext.height >= 8, ext.width.isFinite, ext.height.isFinite else { return nil }
        let scale = min(1, maxSide / max(ext.width, ext.height))
        let size = CGSize(width: max(8, floor(ext.width * scale)), height: max(8, floor(ext.height * scale)))
        var small = image.transformed(by: CGAffineTransform(translationX: -ext.minX, y: -ext.minY))
        if scale < 1 {
            small = small.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: scale, kCIInputAspectRatioKey: 1])
        }
        guard let cg = SharedCI.context.createCGImage(small, from: CGRect(origin: .zero, size: size),
                                                      format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)) else {
            return nil
        }

        let handler = VNImageRequestHandler(cgImage: cg, orientation: .up, options: [:])
        let faces = VNDetectFaceRectanglesRequest()
        var buffer: CVPixelBuffer?
        if #available(iOS 17.0, *) {
            let foreground = VNGenerateForegroundInstanceMaskRequest()
            do {
                try handler.perform([foreground, faces])
                if let obs = foreground.results?.first, !obs.allInstances.isEmpty {
                    buffer = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)
                }
            } catch {
                return nil
            }
        } else {
            let person = VNGeneratePersonSegmentationRequest()
            person.qualityLevel = .balanced
            person.outputPixelFormat = kCVPixelFormatType_OneComponent8
            do {
                try handler.perform([person, faces])
                buffer = person.results?.first?.pixelBuffer
            } catch {
                return nil
            }
        }
        guard let buffer else { return nil }

        // 마스크를 원래 크기로 키운다(부드럽게 늘어나므로 가장자리가 자연스럽다).
        var mask = FilterPipeline.grayMask(CIImage(cvPixelBuffer: buffer))
        let me = mask.extent
        guard me.width > 0, me.height > 0 else { return nil }
        mask = mask.transformed(by: CGAffineTransform(translationX: -me.minX, y: -me.minY)
            .concatenating(CGAffineTransform(scaleX: ext.width / me.width, y: ext.height / me.height)))
        let target = CGRect(origin: .zero, size: ext.size)
        // 가장자리 다듬기: 짧은 변의 0.3%만큼 부드럽게
        let feather = 0.003 * min(ext.width, ext.height)
        mask = mask.clampedToExtent()
            .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: feather])
            .cropped(to: target)

        let coverage = averageValue(mask, in: target)
        guard coverage >= minimumCoverage else { return nil }

        var faceWidth: Double?
        if let largest = faces.results?.max(by: { $0.boundingBox.width < $1.boundingBox.width }) {
            faceWidth = Double(largest.boundingBox.width * ext.width)
        }
        return SubjectAnalysis(mask: mask, faceWidthPx: faceWidth, coverage: coverage)
    }

    /// 마스크 평균값(피사체 비율)
    static func averageValue(_ image: CIImage, in rect: CGRect) -> Double {
        let avg = image.applyingFilter("CIAreaAverage", parameters: [kCIInputExtentKey: CIVector(cgRect: rect)])
        var px = [Float](repeating: 0, count: 4)
        SharedCI.context.render(avg, toBitmap: &px, rowBytes: 16, bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
                                format: .RGBAf, colorSpace: nil)
        return Double(px[0])
    }

    /// 분석 결과와 촬영 정보로 심도 입력을 만든다.
    /// - fullDiagonalPx: 크롭 전 화면 전체 대각선(이 이미지 픽셀 단위). 35mm 환산 초점거리는 전체 화면 기준이다.
    static func depthLayer(_ analysis: SubjectAnalysis, focal35: Double, fNumber: Double, lensPosition: Double?,
                           manualFocus: Bool, minimumFocusMM: Double?, fullDiagonalPx: Double) -> (DepthLayer, DepthOfField.Plan) {
        let faceFraction = analysis.faceWidthPx.map { $0 / max(fullDiagonalPx, 1) }
        let plan = DepthOfField.plan(focal35: focal35, fNumber: fNumber, faceWidthFraction: faceFraction,
                                     lensPosition: lensPosition, manualFocus: manualFocus, minimumFocusMM: minimumFocusMM)
        let radii = plan.radii(diagonalPx: fullDiagonalPx)
        return (DepthLayer(mask: analysis.mask, subjectRadiusPx: radii.subject, backgroundRadiusPx: radii.background), plan)
    }
}
