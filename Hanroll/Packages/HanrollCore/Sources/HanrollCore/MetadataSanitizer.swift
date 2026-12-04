import Foundation

/// 이미지 메타데이터에서 위치 정보를 제거한다. ImageIO 속성 딕셔너리 키 문자열을 그대로 쓴다.
/// (kCGImagePropertyGPSDictionary = "{GPS}", kCGImagePropertyIPTCDictionary = "{IPTC}" 등)
public enum MetadataSanitizer {
    public static let gpsKey = "{GPS}"
    public static let iptcKey = "{IPTC}"
    public static let makerAppleKey = "{MakerApple}"
    public static let tiffKey = "{TIFF}"
    public static let exifKey = "{Exif}"
    public static let orientationKey = "Orientation"
    /// 위치를 담을 수 있는 하위 딕셔너리. 통째로 제거한다.
    public static let removedDictionaries: Set<String> = [gpsKey, iptcKey, makerAppleKey]
    /// EXIF 안에서 위치·기기 고유 정보를 담을 수 있는 키
    public static let removedExifKeys: Set<String> = ["SubjectLocation", "BodySerialNumber", "LensSerialNumber"]

    /// - Parameter pixelsAreUpright: 방향을 픽셀에 이미 반영했다면 true → 방향값을 1로 기록해 중복 적용을 막는다.
    public static func sanitize(_ properties: [String: Any], pixelsAreUpright: Bool, software: String) -> [String: Any] {
        var out = properties
        for key in removedDictionaries { out.removeValue(forKey: key) }
        if var exif = out[exifKey] as? [String: Any] {
            for key in removedExifKeys { exif.removeValue(forKey: key) }
            out[exifKey] = exif
        }
        var tiff = (out[tiffKey] as? [String: Any]) ?? [:]
        if pixelsAreUpright {
            out[orientationKey] = EXIFOrientation.up
            tiff[orientationKey] = EXIFOrientation.up
        }
        tiff["Software"] = software
        out[tiffKey] = tiff
        return out
    }

    /// 위치 정보가 남아 있는지 검사한다(테스트·저장 직전 확인용).
    public static func containsLocation(_ properties: [String: Any]) -> Bool {
        if properties[gpsKey] != nil || properties[iptcKey] != nil { return true }
        if let exif = properties[exifKey] as? [String: Any], exif["SubjectLocation"] != nil { return true }
        return false
    }
}
