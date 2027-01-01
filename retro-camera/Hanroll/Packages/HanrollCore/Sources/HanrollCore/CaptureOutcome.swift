import Foundation

/// 사진 한 장의 촬영 콜백을 모아, 저장해도 되는지 정한다.
///
/// - 사진 처리 오류와 최종 촬영 오류 중 하나라도 있으면 실패다. 이미 받은 사진 데이터도 쓰지 않는다.
/// - 최종 완료 콜백이 와야 결과가 정해진다. 그 전에는 데이터를 받았어도 저장하지 않는다.
public struct CaptureOutcome<Photo> {
    private var photo: Photo?
    private var failure: Error?

    public init() {}

    /// 사진 처리 콜백의 결과. 여러 번 오면 먼저 난 오류를 남긴다.
    public mutating func processed(_ result: Result<Photo, Error>) {
        switch result {
        case .success(let p): photo = p
        case .failure(let e): failure = failure ?? e
        }
    }

    /// 최종 완료 콜백. missing: 오류도 사진도 없을 때의 오류
    public func finish(error: Error?, missing: Error) -> Result<Photo, Error> {
        if let e = failure ?? error { return .failure(e) }
        guard let photo else { return .failure(missing) }
        return .success(photo)
    }
}
