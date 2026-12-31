import Foundation

/// 가상 조리개의 심도(아웃포커스) 계산.
///
/// 폰 카메라의 실제 조리개는 바꿀 수 없으므로, 사진에서 피사체(사람·사물)를 분리한 뒤
/// 얇은 렌즈 공식으로 구한 흐림 원 크기만큼 배경(또는 초점이 벗어난 피사체)을 흐린다.
/// 흐림 원 지름 c = f²/N · |d − s| / (d · (s − f))  (f 초점거리, N f값, s 초점 거리, d 물체 거리)
/// 35mm 환산 초점거리를 쓰면 c는 35mm 필름(36×24mm) 면 기준이 되므로, 대각선(43.27mm)으로 나눠 화면 비율로 바꾼다.
public enum DepthOfField {
    /// 35mm 필름 한 컷(36×24mm)의 대각선(mm)
    public static let frameDiagonalMM = 43.27
    /// 얼굴 상자 폭(m). Vision 얼굴 사각형은 귀 앞까지의 얼굴 폭과 비슷하다(성인 평균 약 15–16cm).
    public static let faceWidthM = 0.16
    /// 깊이 정보가 없으므로 배경은 피사체의 이 배수 거리에 있다고 본다.
    public static let backgroundFactor = 4.0
    /// 피사체 거리를 알 수 없을 때(얼굴도 초점 정보도 없음)
    public static let defaultSubjectDistance = 1.5
    /// 무한대를 대신하는 거리(m). JSON에 무한대를 쓸 수 없어서 이 값으로 둔다.
    public static let farDistance = 1000.0
    /// 흐림 지름 상한(대각선 비율). 이보다 크면 처리 시간이 길어지고 화질 이득이 없다.
    public static let maxBlurFraction = 0.08

    /// 흐림 원 지름(35mm 필름 면 기준, mm). 거리는 m, 초점거리는 mm.
    public static func blurDiameterMM(focalMM: Double, fNumber: Double, focus s: Double, object d: Double) -> Double {
        guard focalMM.isFinite, fNumber.isFinite, s.isFinite, d.isFinite, focalMM > 0, fNumber > 0 else { return 0 }
        let f = focalMM / 1000
        let s = max(s, f * 1.01)
        let d = max(d, f * 1.01)
        let c = (f * f / fNumber) * abs(d - s) / (d * (s - f))
        return c.isFinite ? c * 1000 : 0
    }

    /// 흐림 원 지름을 화면 대각선 비율로(상한 적용)
    public static func blurFraction(focalMM: Double, fNumber: Double, focus s: Double, object d: Double) -> Double {
        min(maxBlurFraction, blurDiameterMM(focalMM: focalMM, fNumber: fNumber, focus: s, object: d) / frameDiagonalMM)
    }

    /// 얼굴 크기로 피사체 거리 추정. faceWidthFraction = 얼굴 상자 폭 / 사진 대각선.
    public static func subjectDistance(faceWidthFraction: Double, focal35: Double) -> Double? {
        guard faceWidthFraction.isFinite, focal35.isFinite, faceWidthFraction > 0.005, focal35 > 0 else { return nil }
        let d = focal35 * faceWidthM / (faceWidthFraction * frameDiagonalMM)
        return min(max(d, 0.15), 30)
    }

    /// 초점 렌즈 위치(AVCaptureDevice.lensPosition, 0 = 가장 가까이, 1 = 가장 멀리)로 초점 거리 추정.
    /// 렌즈 위치가 디옵터(1/거리)에 비례한다고 보는 근사다. 최소 초점 거리를 모르면 0.15m로 본다.
    public static func focusDistance(lensPosition: Double, minimumFocusMM: Double?) -> Double {
        let minM = min(max((minimumFocusMM ?? 150) / 1000, 0.02), 1)
        let lp = min(max(lensPosition.isFinite ? lensPosition : 1, 0), 1)
        let diopters = (1 / minM) * (1 - lp)
        return diopters < 1 / farDistance ? farDistance : min(farDistance, 1 / diopters)
    }

    /// focusDistance의 역: 이 거리(m)에 맞는 렌즈 위치. 무한대·먼 거리는 1, 최소 초점 거리보다 가까우면 0.
    public static func lensPosition(forDistance d: Double, minimumFocusMM: Double?) -> Double {
        let minM = min(max((minimumFocusMM ?? 150) / 1000, 0.02), 1)
        guard d.isFinite, d > 0 else { return d > 0 ? 1 : 0 }
        return min(max(1 - minM / d, 0), 1)
    }

    /// 카메라가 바뀌었을 때 같은 초점 거리를 유지하는 렌즈 위치(카메라마다 최소 초점 거리가 다르다).
    public static func convertLensPosition(_ position: Double, fromMinimumFocusMM old: Double?,
                                           toMinimumFocusMM new: Double?) -> Double {
        guard old != new else { return position }
        let d = focusDistance(lensPosition: position, minimumFocusMM: old)
        return lensPosition(forDistance: d >= farDistance ? .infinity : d, minimumFocusMM: new)
    }

    /// 한 장에 적용할 심도 계획. 흐림 값은 대각선 대비 지름 비율.
    public struct Plan: Codable, Equatable {
        public var fNumber: Double
        public var focalLength: Double
        public var subjectDistance: Double
        public var focusDistance: Double
        public var backgroundDistance: Double
        public var subjectBlur: Double
        public var backgroundBlur: Double
        /// 피사체 거리를 얼굴 크기로 구했는지(아니면 초점 위치나 기본값)
        public var subjectFromFace: Bool

        public init(fNumber: Double, focalLength: Double, subjectDistance: Double, focusDistance: Double,
                    backgroundDistance: Double, subjectBlur: Double, backgroundBlur: Double, subjectFromFace: Bool) {
            self.fNumber = fNumber
            self.focalLength = focalLength
            self.subjectDistance = subjectDistance
            self.focusDistance = focusDistance
            self.backgroundDistance = backgroundDistance
            self.subjectBlur = subjectBlur
            self.backgroundBlur = backgroundBlur
            self.subjectFromFace = subjectFromFace
        }

        /// 이미지 대각선(px)에 맞춘 흐림 반지름(px)
        public func radii(diagonalPx: Double) -> (subject: Double, background: Double) {
            let d = diagonalPx.isFinite && diagonalPx > 0 ? diagonalPx : 0
            return (subjectBlur * d / 2, backgroundBlur * d / 2)
        }
    }

    /// 피사체 거리와 초점 거리(nil이면 피사체에 초점)로 계획을 세운다.
    public static func plan(focal35: Double, fNumber: Double, subjectDistance: Double, focusDistance: Double?,
                            subjectFromFace: Bool) -> Plan {
        let f = focal35.isFinite && focal35 > 0 ? focal35 : 28
        let n = fNumber.isFinite && fNumber > 0 ? fNumber : 2.8
        let subject = min(max(subjectDistance.isFinite ? subjectDistance : defaultSubjectDistance, 0.1), farDistance)
        let focus = min(max(focusDistance ?? subject, 0.05), farDistance)
        let background = min(farDistance, subject * backgroundFactor)
        return Plan(fNumber: n, focalLength: f, subjectDistance: subject, focusDistance: focus,
                    backgroundDistance: background,
                    subjectBlur: blurFraction(focalMM: f, fNumber: n, focus: focus, object: subject),
                    backgroundBlur: blurFraction(focalMM: f, fNumber: n, focus: focus, object: background),
                    subjectFromFace: subjectFromFace)
    }

    /// 촬영 정보로 계획을 세운다(프리뷰와 결과 사진이 같은 규칙을 쓴다).
    /// - faceWidthFraction: 가장 큰 얼굴 폭 / 화면 전체(크롭 전) 대각선. 있으면 피사체 거리를 이것으로 정한다.
    /// - lensPosition: 지금 초점 렌즈 위치. 자동·탭 초점이면 피사체에 맞아 있다고 보고 피사체 거리 추정에 쓰고,
    ///   수동 초점이면 초점 거리로 쓴다.
    public static func plan(focal35: Double, fNumber: Double, faceWidthFraction: Double?, lensPosition: Double?,
                            manualFocus: Bool, minimumFocusMM: Double?) -> Plan {
        let faceDistance = faceWidthFraction.flatMap { subjectDistance(faceWidthFraction: $0, focal35: focal35) }
        var subject = faceDistance ?? defaultSubjectDistance
        var focus: Double?
        if manualFocus, let lp = lensPosition {
            focus = focusDistance(lensPosition: lp, minimumFocusMM: minimumFocusMM)
        } else if faceDistance == nil, let lp = lensPosition {
            subject = focusDistance(lensPosition: lp, minimumFocusMM: minimumFocusMM)
        }
        return plan(focal35: focal35, fNumber: fNumber, subjectDistance: subject, focusDistance: focus,
                    subjectFromFace: faceDistance != nil)
    }

    /// 사진 정보에 보여 줄 짧은 설명
    public static func describe(_ p: Plan) -> String {
        func meters(_ m: Double) -> String {
            if m >= farDistance * 0.99 { return "∞" }
            return m < 10 ? String(format: "%.1fm", m) : String(format: "%.0fm", m)
        }
        let source = p.subjectFromFace ? "얼굴 크기로 추정" : "초점 위치로 추정"
        return "피사체 \(meters(p.subjectDistance))(\(source)) · 초점 \(meters(p.focusDistance)) · 배경 흐림 \(String(format: "%.1f", p.backgroundBlur * 100))%"
    }
}
