import Foundation

/// 사진 앱(Photos) 저장 상태. 앱 내부 저장과 독립적으로 관리한다.
public enum PhotosSaveState: String, Codable, CaseIterable {
    /// 사용자가 사진 앱 저장을 고르지 않음
    case notRequested
    /// 저장하기로 했지만 아직 요청하지 않음 (자동 처리 대상은 이것뿐)
    case pending
    /// 요청 직전에 영속 저장한 상태
    case saving
    case saved
    case retryableFailure
    case permissionDenied
    /// 저장 중 앱이 종료돼 결과를 알 수 없음 (add-only 권한으로는 확인 불가)
    case outcomeUnknown
}

public enum PhotosSaveEvent: Equatable {
    case userRequestedSave
    case beginSaving
    case succeeded(localIdentifier: String)
    case failedRetryable
    case failedPermissionDenied
    case appRelaunchedWhileSaving
    /// 사용자가 재시도를 고름. permissionDenied는 현재 권한이 허용일 때만.
    case userRetry(permissionNowAuthorized: Bool)
}

public enum PhotosSaveTransitionError: Error, Equatable {
    case invalid(from: PhotosSaveState, event: String)
}

public enum PhotosSaveMachine {
    /// 상태 전이. 허용되지 않는 전이는 에러(상태를 바꾸지 않음).
    public static func next(_ state: PhotosSaveState, _ event: PhotosSaveEvent) throws -> PhotosSaveState {
        switch (state, event) {
        case (.notRequested, .userRequestedSave): return .pending
        case (.pending, .beginSaving): return .saving
        case (.saving, .succeeded): return .saved
        case (.saving, .failedRetryable): return .retryableFailure
        case (.saving, .failedPermissionDenied): return .permissionDenied
        case (.saving, .appRelaunchedWhileSaving): return .outcomeUnknown
        // 권한이 거부된 상태에서 요청 전에 막힌 경우
        case (.pending, .failedPermissionDenied): return .permissionDenied
        case (.retryableFailure, .userRetry): return .pending
        case (.outcomeUnknown, .userRetry): return .pending
        case (.permissionDenied, .userRetry(let authorized)) where authorized: return .pending
        default:
            throw PhotosSaveTransitionError.invalid(from: state, event: String(describing: event))
        }
    }

    /// 자동 처리 대상인지 (pending만)
    public static func isAutoProcessable(_ state: PhotosSaveState) -> Bool { state == .pending }

    public static func userMessage(_ state: PhotosSaveState) -> String? {
        switch state {
        case .notRequested, .saved, .pending, .saving: return nil
        case .retryableFailure: return "사진 앱에 저장하지 못했어요. 앱 안 앨범에는 저장돼 있어요. 다시 시도할 수 있어요."
        case .permissionDenied: return "사진 앱 저장 권한이 없어 저장하지 못했어요. 설정 앱에서 '사진 추가'를 허용하면 다시 저장할 수 있어요."
        case .outcomeUnknown: return "사진 앱에 저장됐는지 확인할 수 없어요. 다시 저장할까요? (중복될 수 있어요)"
        }
    }
}

/// 36컷 롤 카운터. 앱 내부 저장이 성공했을 때만 진행한다.
public struct RollCounter: Codable, Equatable {
    public static let cutsPerRoll = 36
    public private(set) var roll: Int
    /// 다음에 찍힐 컷 번호(1–36)
    public private(set) var nextCut: Int

    public init(roll: Int = 1, nextCut: Int = 1) {
        self.roll = max(1, roll)
        self.nextCut = min(max(1, nextCut), RollCounter.cutsPerRoll)
    }

    /// 방금 확정된 컷 번호를 돌려주고 다음 컷으로 넘어간다. 36컷 뒤에는 새 롤.
    public mutating func advance() -> (roll: Int, cut: Int) {
        let result = (roll, nextCut)
        if nextCut >= RollCounter.cutsPerRoll {
            roll += 1
            nextCut = 1
        } else {
            nextCut += 1
        }
        return result
    }

    public var remainingInRoll: Int { RollCounter.cutsPerRoll - nextCut + 1 }
}
