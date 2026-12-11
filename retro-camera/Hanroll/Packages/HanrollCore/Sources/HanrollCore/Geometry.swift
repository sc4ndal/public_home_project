import Foundation

/// 2D 점·크기·사각형. Linux에서도 같은 코드로 테스트하기 위해 자체 타입을 쓴다.
public struct Point2: Equatable, Codable {
    public var x: Double
    public var y: Double
    public init(_ x: Double, _ y: Double) { self.x = x; self.y = y }
}

public struct Size2: Equatable, Codable {
    public var width: Double
    public var height: Double
    public init(_ width: Double, _ height: Double) { self.width = width; self.height = height }
    public var shortSide: Double { min(width, height) }
    public var longSide: Double { max(width, height) }
    public var isValid: Bool { width.isFinite && height.isFinite && width > 0 && height > 0 }
}

public struct Rect2: Equatable, Codable {
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double
    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x; self.y = y; self.width = width; self.height = height
    }
    public var size: Size2 { Size2(width, height) }
}

/// 화면 비율. 긴 변 : 짧은 변.
public enum AspectRatio: String, Codable, CaseIterable {
    case threeTwo = "3:2"
    case fourThree = "4:3"
    case square = "1:1"
    /// 35mm 필름 두 컷 너비의 파노라마(24×65mm, 하셀블라드 XPan·후지 TX-1 방식)
    case panorama = "65:24"

    public var longOverShort: Double {
        switch self {
        case .threeTwo: return 3.0 / 2.0
        case .fourThree: return 4.0 / 3.0
        case .square: return 1
        case .panorama: return 65.0 / 24.0
        }
    }

    /// 버튼·표시용 이름
    public var label: String {
        switch self {
        case .panorama: return "파노"
        default: return rawValue
        }
    }

    /// 이미지의 방향(가로/세로)을 유지한 채 이 비율로 자르는 중앙 사각형.
    /// 프리뷰와 결과 모두 이 함수로 크롭 영역을 정한다.
    public func centeredCrop(in size: Size2) -> Rect2 {
        guard size.isValid else { return Rect2(x: 0, y: 0, width: 0, height: 0) }
        let r = longOverShort
        let landscape = size.width >= size.height
        var long = size.longSide
        var short = size.shortSide
        if long / short > r {
            long = short * r
        } else {
            short = long / r
        }
        let w = landscape ? long : short
        let h = landscape ? short : long
        return Rect2(x: (size.width - w) / 2, y: (size.height - h) / 2, width: w, height: h)
    }

    /// 정규화 좌표(0–1)로 표현한 크롭 영역.
    public func normalizedCrop(in size: Size2) -> Rect2 {
        let c = centeredCrop(in: size)
        guard size.isValid else { return Rect2(x: 0, y: 0, width: 1, height: 1) }
        return Rect2(x: c.x / size.width, y: c.y / size.height, width: c.width / size.width, height: c.height / size.height)
    }
}

/// 화면에 표시된 버퍼가 센서 원래 방향에서 시계 방향으로 몇 도 회전됐는지.
public enum DisplayRotation: Int, Codable, CaseIterable {
    case r0 = 0, r90 = 90, r180 = 180, r270 = 270
}

/// 파인더 터치 지점 ↔ AVFoundation 관심 지점(센서 기준 정규화 좌표, 좌상단 (0,0)) 변환.
///
/// 단계:
/// 1. 뷰 좌표 → AspectFill로 표시된 콘텐츠(크롭된 프리뷰) 안 정규화 좌표
/// 2. 크롭 영역을 되돌려 전체 버퍼(표시 방향) 정규화 좌표
/// 3. 표시 미러링 해제(좌우)
/// 4. 표시 회전 해제 → 센서 정규화 좌표
public struct ViewfinderGeometry: Equatable {
    public var viewSize: Size2
    /// 표시 방향 기준 전체 버퍼 크기 (예: 세로 프리뷰 1080×1920)
    public var bufferSize: Size2
    /// 표시 방향 기준 크롭 영역(정규화)
    public var crop: Rect2
    public var rotation: DisplayRotation
    public var mirrored: Bool

    public init(viewSize: Size2, bufferSize: Size2, crop: Rect2, rotation: DisplayRotation, mirrored: Bool) {
        self.viewSize = viewSize
        self.bufferSize = bufferSize
        self.crop = crop
        self.rotation = rotation
        self.mirrored = mirrored
    }

    /// AspectFill로 그릴 때 콘텐츠가 뷰 안에서 차지하는 사각형(뷰 좌표, 뷰 밖으로 넘칠 수 있음).
    public var contentFrame: Rect2 {
        let content = Size2(bufferSize.width * crop.width, bufferSize.height * crop.height)
        guard viewSize.isValid, content.isValid else { return Rect2(x: 0, y: 0, width: viewSize.width, height: viewSize.height) }
        let s = max(viewSize.width / content.width, viewSize.height / content.height)
        let w = content.width * s, h = content.height * s
        return Rect2(x: (viewSize.width - w) / 2, y: (viewSize.height - h) / 2, width: w, height: h)
    }

    public func devicePoint(fromView p: Point2) -> Point2 {
        let f = contentFrame
        guard f.width > 0, f.height > 0, p.x.isFinite, p.y.isFinite else { return Point2(0.5, 0.5) }
        // 1
        var u = (p.x - f.x) / f.width
        var v = (p.y - f.y) / f.height
        // 2
        u = crop.x + u * crop.width
        v = crop.y + v * crop.height
        // 3
        if mirrored { u = 1 - u }
        // 4
        let s = ViewfinderGeometry.unrotate(Point2(u, v), rotation)
        return Point2(clamp01(s.x), clamp01(s.y))
    }

    public func viewPoint(fromDevice s: Point2) -> Point2 {
        var d = ViewfinderGeometry.rotate(s, rotation)
        if mirrored { d.x = 1 - d.x }
        let u = (d.x - crop.x) / crop.width
        let v = (d.y - crop.y) / crop.height
        let f = contentFrame
        return Point2(f.x + u * f.width, f.y + v * f.height)
    }

    /// 센서 정규화 좌표 → 표시 정규화 좌표 (센서 이미지를 시계 방향으로 회전했을 때)
    public static func rotate(_ s: Point2, _ r: DisplayRotation) -> Point2 {
        switch r {
        case .r0: return s
        case .r90: return Point2(1 - s.y, s.x)
        case .r180: return Point2(1 - s.x, 1 - s.y)
        case .r270: return Point2(s.y, 1 - s.x)
        }
    }

    public static func unrotate(_ d: Point2, _ r: DisplayRotation) -> Point2 {
        switch r {
        case .r0: return d
        case .r90: return Point2(d.y, 1 - d.x)
        case .r180: return Point2(1 - d.x, 1 - d.y)
        case .r270: return Point2(1 - d.y, d.x)
        }
    }

    private func clamp01(_ x: Double) -> Double { min(max(x, 0), 1) }
}

/// 렌즈 초점거리(35mm 환산 mm)를 기기 줌 배율로 환산한다.
public enum LensMapping {
    /// 35mm 환산 기준: 풀프레임 가로 36mm.
    public static let fullFrameWidthMM: Double = 36

    /// 수평 화각(도)으로 35mm 환산 초점거리를 구한다.
    public static func equivalentFocalLength(horizontalFOVDegrees fov: Double) -> Double? {
        guard fov.isFinite, fov > 1, fov < 179 else { return nil }
        let rad = fov * Double.pi / 180
        return fullFrameWidthMM / (2 * tan(rad / 2))
    }

    public enum Kind: Equatable {
        /// 광학 렌즈 전환(정확히 전환 배율에 해당)
        case optical
        /// 광학 렌즈 위에 디지털 크롭
        case digitalCrop
    }

    public struct ZoomPlan: Equatable {
        public var zoomFactor: Double
        public var kind: Kind
        public var clamped: Bool
        /// 실제로 구현되는 35mm 환산 초점거리
        public var effectiveFocalLength: Double
    }

    /// - Parameters:
    ///   - baseFocal: 줌 1.0일 때의 35mm 환산 초점거리 (기기 화각에서 계산)
    ///   - opticalFactors: 광학 렌즈가 바뀌는 줌 배율들 (1.0 포함하지 않아도 됨)
    public static func plan(lensFocal: Double, baseFocal: Double, opticalFactors: [Double],
                            minZoom: Double, maxZoom: Double) -> ZoomPlan {
        let base = baseFocal.isFinite && baseFocal > 0 ? baseFocal : lensFocal
        let lo = minZoom.isFinite && minZoom > 0 ? minZoom : 1
        let hi = maxZoom.isFinite && maxZoom >= lo ? maxZoom : lo
        let wanted = lensFocal.isFinite && lensFocal > 0 ? lensFocal / base : 1
        let z = min(max(wanted, lo), hi)
        let clamped = abs(z - wanted) > 1e-9
        let opticals = [1.0] + opticalFactors
        let isOptical = opticals.contains { abs($0 - z) / $0 < 0.02 }
        return ZoomPlan(zoomFactor: z, kind: isOptical ? .optical : .digitalCrop, clamped: clamped,
                        effectiveFocalLength: z * base)
    }

    /// 렌즈 초점거리에 쓸 물리 카메라를 고른다(35mm 환산 초점거리 목록의 인덱스).
    /// 렌즈보다 짧은(넓은) 카메라 중 가장 긴 것을 골라 그 위에서 크롭한다.
    /// 렌즈보다 조금(기본 10%) 긴 카메라는 광학 화질을 위해 허용한다(그만큼 화각이 조금 좁아짐).
    /// 모든 카메라가 렌즈보다 훨씬 길면 가장 짧은 카메라. 쓸 수 있는 값이 없으면 nil.
    /// 여러 렌즈를 묶은 가상 카메라는 셔터·ISO 직접 조절(custom 노출)을 지원하지 않아서 물리 카메라를 직접 고른다.
    public static func choosePhysicalCamera(lensFocal: Double, cameraFocals: [Double], tolerance: Double = 0.1) -> Int? {
        let valid = cameraFocals.enumerated().filter { $0.element.isFinite && $0.element > 0 }
        guard let shortest = valid.min(by: { $0.element < $1.element }) else { return nil }
        guard lensFocal.isFinite, lensFocal > 0 else { return shortest.offset }
        let limit = lensFocal * (1 + max(tolerance, 0))
        let fitting = valid.filter { $0.element <= limit }
        return (fitting.max(by: { $0.element < $1.element }) ?? shortest).offset
    }
}

/// 메모리 예산에 맞는 최대 사진 크기를 고른다. 특정 해상도를 하드코딩하지 않는다.
public enum PhotoDimensionPolicy {
    /// 물리 메모리 1바이트당 허용 픽셀 수의 역수. 필터 처리에 픽셀당 수십 바이트의 작업 버퍼가 필요하므로
    /// 물리 메모리의 1/200을 픽셀 수 상한으로 둔다(예: 6GB → 약 3200만 픽셀).
    public static let bytesPerAllowedPixel: Double = 200

    public static func choose(supported: [Size2], physicalMemory: UInt64) -> Size2? {
        let valid = supported.filter { $0.isValid }
        guard !valid.isEmpty else { return nil }
        let budget = Double(physicalMemory) / bytesPerAllowedPixel
        let sorted = valid.sorted { $0.width * $0.height < $1.width * $1.height }
        return sorted.last { $0.width * $0.height <= budget } ?? sorted.first
    }
}
