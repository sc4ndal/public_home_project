import CoreGraphics
import CoreImage
import CoreText
import HanrollCore
import UIKit

/// 날짜 각인 글자를 빛(선형 RGB) 이미지로 만든다. 필름 단계 앞에서 더해 번짐·입자를 같이 받는다.
enum DateStampRenderer {
    /// iOS 기본 글꼴 중 데이트백 7세그먼트 LCD와 비슷한 것. 없으면 고정폭 숫자 굵은 글꼴.
    static let lcdFontName = "DBLCDTempBlack"

    static func font(capHeight: CGFloat) -> UIFont {
        let probe = UIFont(name: lcdFontName, size: 100) ?? UIFont.monospacedDigitSystemFont(ofSize: 100, weight: .bold)
        let size = 100 * capHeight / max(probe.capHeight, 1)
        return probe.withSize(size)
    }

    /// 바로 선 이미지(원점 (0,0), 크기 imageSize)의 오른쪽 아래에 놓인 각인 빛. 글자 밖은 비어 있다.
    static func light(text: String, imageSize: CGSize) -> CIImage? {
        guard imageSize.width >= 16, imageSize.height >= 16, !text.isEmpty else { return nil }
        let l = DateStamp.layout(imageSize: Size2(Double(imageSize.width), Double(imageSize.height)))
        let height = CGFloat(l.height)
        let attr = NSAttributedString(string: text, attributes: [
            .font: font(capHeight: height),
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 1, alpha: 1),
        ])
        let line = CTLineCreateWithAttributedString(attr)
        let glyphs = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
        guard glyphs.width > 0, glyphs.height > 0 else { return nil }
        let pad = ceil(height * 0.6)
        let w = Int(ceil(glyphs.width + pad * 2)), h = Int(ceil(glyphs.height + pad * 2))
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else {
            return nil
        }
        ctx.setFillColor(gray: 0, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.setShouldAntialias(true)
        ctx.textPosition = CGPoint(x: pad - glyphs.minX, y: pad - glyphs.minY)
        CTLineDraw(line, ctx)
        guard let cg = ctx.makeImage() else { return nil }
        // 회색 값을 그대로 덮인 비율(선형)로 쓴다.
        let mask = CIImage(cgImage: cg, options: [.colorSpace: NSNull()])
        let box = mask.extent
        let c = DateStamp.linearColor
        func tinted(_ img: CIImage, _ k: Double) -> CIImage {
            img.applyingFilter("CIColorMatrix", parameters: [
                "inputRVector": CIVector(x: c[0] * k, y: 0, z: 0, w: 0),
                "inputGVector": CIVector(x: 0, y: c[1] * k, z: 0, w: 0),
                "inputBVector": CIVector(x: 0, y: 0, z: c[2] * k, w: 0),
                "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
            ])
        }
        // LED 글자 + 필름 면에서 퍼진 빛
        let glow = mask.clampedToExtent().applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: height * 0.22])
            .cropped(to: box)
        let lightImage = tinted(glow, 0.5).applyingFilter("CIAdditionCompositing", parameters: [
            kCIInputBackgroundImageKey: tinted(mask, 0.85),
        ]).settingAlphaOne(in: box)
        let dx = CGFloat(l.right) - pad - glyphs.width
        let dy = CGFloat(l.bottom) - pad
        return lightImage.transformed(by: CGAffineTransform(translationX: dx, y: dy))
            .cropped(to: CGRect(origin: .zero, size: imageSize))
    }
}
