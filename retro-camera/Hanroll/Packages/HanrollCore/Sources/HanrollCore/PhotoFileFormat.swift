import Foundation

/// 결과 사진의 파일 형식. 파일 내용·확장자·사진 앱에 알리는 형식을 모두 이 값 하나에서 정한다.
public enum PhotoFileFormat: String, CaseIterable {
    case heic, jpeg

    /// 먼저 쓸 형식부터. HEIC로 만들지 못하면 JPEG.
    public static let preference: [PhotoFileFormat] = [.heic, .jpeg]

    public var fileExtension: String { self == .heic ? "heic" : "jpg" }

    /// 시스템 형식 이름(UTI)
    public var typeIdentifier: String { self == .heic ? "public.heic" : "public.jpeg" }

    /// 확장자를 믿지 않고 파일 앞부분으로 실제 형식을 알아낸다. HEIC·JPEG가 아니면 nil.
    public static func detect(_ data: Data) -> PhotoFileFormat? {
        let head = [UInt8](data.prefix(64))
        if head.count >= 3, head[0] == 0xFF, head[1] == 0xD8, head[2] == 0xFF { return .jpeg }
        // ISO 미디어 파일: 4바이트 길이 + "ftyp" + 대표 브랜드 + 버전 + 호환 브랜드들
        guard head.count >= 16, ascii(head, 4) == "ftyp" else { return nil }
        let length = head[0..<4].reduce(0) { $0 << 8 | Int($1) }
        let end = min(length, head.count)
        let brands = [8] + stride(from: 16, to: max(16, end - 3), by: 4)
        return brands.contains { ["heic", "heix"].contains(ascii(head, $0)) } ? .heic : nil
    }

    /// 파일의 실제 형식. 읽지 못하거나 HEIC·JPEG가 아니면 nil.
    public static func detect(fileAt url: URL) -> PhotoFileFormat? {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? handle.close() }
        guard let head = try? handle.read(upToCount: 64) else { return nil }
        return detect(head)
    }

    private static func ascii(_ bytes: [UInt8], _ at: Int) -> String {
        String(decoding: bytes[at..<min(at + 4, bytes.count)], as: UTF8.self)
    }

    /// 순서대로 인코딩해, 내용이 그 형식이 맞는 첫 결과를 쓴다. 모두 실패하면 nil.
    public static func firstUsable(_ formats: [PhotoFileFormat] = preference,
                                   encode: (PhotoFileFormat) -> Data?) -> (data: Data, format: PhotoFileFormat)? {
        for format in formats {
            if let data = encode(format), detect(data) == format { return (data, format) }
        }
        return nil
    }
}
