import Foundation
@testable import HanrollCore

enum Fixtures {
    static let catalog: Catalog = {
        do { return try Catalog.bundled() } catch { fatalError("카탈로그 로드 실패: \(error)") }
    }()

    static func snapshot(seed: UInt64 = 42) -> CaptureSnapshot {
        CaptureSnapshot(body: catalog.looks[0].body, lens: catalog.lenses[0], film: catalog.looks[0].film,
                        aspect: .threeTwo, mode: .auto, sensorISO: 100, shutter: 1.0 / 125, bias: 0,
                        virtualAperture: 2.8, renderEV: 0, frontCamera: false, grainSeed: seed,
                        zoomKind: "optical", effectiveFocalLength: 28)
    }

    /// 일반적인 후면 카메라와 비슷한 가짜 지원 범위(테스트 전용 값)
    static let caps = ExposureCapabilities(supportsCustom: true, supportsContinuousAuto: true, supportsBias: true,
                                           minISO: 32, maxISO: 3072, minDuration: 1.0 / 16000, maxDuration: 1.0,
                                           minBias: -8, maxBias: 8, lensAperture: 1.78)

    static func tempDir() -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("hanroll-tests-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }
}
