import Foundation

/// 수동(custom) 노출이 센서에 적용될 때까지 촬영을 미루는 순서 관리.
/// 다이얼을 돌리자마자 셔터를 누르면 이전 셔터·ISO로 찍힐 수 있어, 마지막으로 보낸 값의 완료 신호를 기다린다.
/// 완료 신호는 보낸 순서대로 온다(Apple setExposureModeCustom 문서). 시간이 지나면 신호 없이도 찍는다.
/// 한 큐에서만 쓴다.
public struct ExposureSettle {
    private var issued = 0
    private var completed = 0
    private var waiting: [(id: Int, generation: Int)] = []
    private var nextID = 0

    public init() {}

    /// 마지막으로 보낸 값이 적용됐는지
    public var isSettled: Bool { completed >= issued }

    /// 새 노출 값을 기기에 보낸다. 완료 신호를 짝지을 번호를 돌려준다.
    public mutating func issue() -> Int {
        issued += 1
        return issued
    }

    /// 기다릴 필요가 있으면 대기 번호를 돌려준다(이미 적용됐으면 nil → 바로 찍는다).
    public mutating func wait() -> Int? {
        guard !isSettled else { return nil }
        nextID += 1
        waiting.append((nextID, issued))
        return nextID
    }

    /// 완료 신호가 왔다. 이제 찍어도 되는 대기 번호들(기다리기 시작한 순서).
    public mutating func complete(_ generation: Int) -> [Int] {
        completed = max(completed, min(generation, issued))
        let done = completed
        let ready = waiting.filter { $0.generation <= done }.map { $0.id }
        waiting.removeAll { $0.generation <= done }
        return ready
    }

    /// 제한 시간이 지났다. 아직 기다리던 것이면 true(지금 찍는다).
    public mutating func timeOut(_ id: Int) -> Bool {
        guard let i = waiting.firstIndex(where: { $0.id == id }) else { return false }
        waiting.remove(at: i)
        return true
    }

    /// 카메라가 바뀌거나 멈췄다. 기다리던 번호를 모두 돌려주고 비운다. 이전 카메라의 늦은 신호는 무시된다.
    public mutating func reset() -> [Int] {
        let ids = waiting.map { $0.id }
        waiting = []
        completed = issued
        return ids
    }

    /// 완료 신호를 기다리는 최대 시간(초). 이전 노출이 끝나고 새 노출 프레임이 나와야 하므로 두 셔터 시간에 비례한다.
    public static func timeout(previousShutter: Double, newShutter: Double) -> Double {
        func valid(_ t: Double) -> Double { t.isFinite && t > 0 ? t : 0 }
        return min(3, 0.4 + 2 * (valid(previousShutter) + valid(newShutter)))
    }
}

/// 고정한 셔터·ISO와 사진에 기록된 값의 차이
public enum ExposureCheck {
    /// 이만큼(스톱)까지는 같은 값으로 본다. 센서가 값을 조금 반올림하기 때문이다.
    public static let toleranceStops = 1.0 / 6

    /// 기록된 값이 설정보다 몇 스톱 많은지(+ 밝게). 셔터·ISO를 따로 잰다. 값이 잘못되면 nil.
    public static func difference(requestedShutter: Double, requestedISO: Double,
                                  actualShutter: Double, actualISO: Double) -> (shutter: Double, iso: Double)? {
        let all = [requestedShutter, requestedISO, actualShutter, actualISO]
        guard all.allSatisfy({ $0.isFinite && $0 > 0 }) else { return nil }
        return (log2(actualShutter / requestedShutter), log2(actualISO / requestedISO))
    }

    /// 사진 정보에 보여 줄 말
    public static func describe(requestedShutter: Double, requestedISO: Double,
                                actualShutter: Double, actualISO: Double) -> String? {
        guard let d = difference(requestedShutter: requestedShutter, requestedISO: requestedISO,
                                 actualShutter: actualShutter, actualISO: actualISO) else { return nil }
        if abs(d.shutter) <= toleranceStops, abs(d.iso) <= toleranceStops { return "그대로 찍힘" }
        let set = "ISO \(Int(requestedISO.rounded())) · \(ExposureMath.shutterLabel(requestedShutter))"
        return set + String(format: "로 설정 · 차이 셔터 %+.1f, ISO %+.1f스톱", d.shutter, d.iso)
    }
}
