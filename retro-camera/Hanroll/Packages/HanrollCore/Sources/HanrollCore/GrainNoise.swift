import Foundation

/// 결과 사진 한 장을 통째로 덮는 입자 난수.
///
/// Core Image의 `CIRandomGenerator`는 늘 같은 512×512 무늬를 이어 붙인다(Apple "Simulating Scratchy Analog Film").
/// 사진은 그보다 훨씬 커서 같은 입자가 여러 번 되풀이되고, 시드를 바꿔도 시작 위치만 달라진다.
/// 그래서 결과 사진은 시드에서 직접 만든 난수를 쓴다. 사진 안에서 되풀이되지 않고, 같은 시드면 항상 같다.
/// 프리뷰는 프레임마다 그리므로 `CIRandomGenerator`를 그대로 쓴다.
public enum GrainNoise {
    /// 길이(px)를 입자 크기(px)로 덮는 데 필요한 칸 수. 늘릴 때 가장자리가 비지 않게 양쪽에 한 칸씩 더한다.
    public static func cells(covering length: Double, grainSize: Double) -> Int {
        guard length.isFinite, grainSize.isFinite, length > 0, grainSize > 0 else { return 0 }
        return Int((length / grainSize).rounded(.up)) + 2
    }

    /// RGBA 각 8비트. 칸마다 세 채널이 서로 독립인 고른 난수(0…255)이고 알파는 255다.
    public static func rgba(width: Int, height: Int, seed: UInt64) -> Data {
        guard width > 0, height > 0 else { return Data() }
        let count = width * height
        var rng = SplitMix64(seed: seed)
        var data = Data(count: count * 4)
        data.withUnsafeMutableBytes { raw in
            let out = raw.bindMemory(to: UInt32.self)
            let alpha: UInt32 = 0xFF00_0000   // 리틀 엔디언에서 넷째 바이트
            var i = 0
            while i + 1 < count {
                let r = rng.next()
                out[i] = (UInt32(truncatingIfNeeded: r) | alpha).littleEndian
                out[i + 1] = (UInt32(truncatingIfNeeded: r >> 32) | alpha).littleEndian
                i += 2
            }
            if i < count { out[i] = (UInt32(truncatingIfNeeded: rng.next()) | alpha).littleEndian }
        }
        return data
    }
}
