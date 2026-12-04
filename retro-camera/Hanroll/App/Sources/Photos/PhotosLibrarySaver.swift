import Foundation
import Photos

enum PhotosSaveFailure: Error {
    case permissionDenied
    case retryable(String)
}

/// 사진 앱에 "추가 전용(add-only)" 권한으로만 저장한다. 보관함을 읽지 않는다.
protocol PhotosSaving {
    func authorizationStatus() -> PHAuthorizationStatus
    func requestAuthorization(_ completion: @escaping (PHAuthorizationStatus) -> Void)
    /// 성공 시 생성된 항목의 localIdentifier. completion은 메인 스레드.
    func save(fileURL: URL, completion: @escaping (Result<String, PhotosSaveFailure>) -> Void)
}

final class PhotosLibrarySaver: PhotosSaving {
    func authorizationStatus() -> PHAuthorizationStatus {
        PHPhotoLibrary.authorizationStatus(for: .addOnly)
    }

    func requestAuthorization(_ completion: @escaping (PHAuthorizationStatus) -> Void) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            DispatchQueue.main.async { completion(status) }
        }
    }

    func save(fileURL: URL, completion: @escaping (Result<String, PhotosSaveFailure>) -> Void) {
        let status = authorizationStatus()
        guard status == .authorized || status == .limited else {
            DispatchQueue.main.async { completion(.failure(.permissionDenied)) }
            return
        }
        var localID: String?
        PHPhotoLibrary.shared().performChanges({
            let request = PHAssetCreationRequest.forAsset()
            let options = PHAssetResourceCreationOptions()
            options.shouldMoveFile = false // 앱 내부 원본은 그대로 둔다
            // 디코딩 없이 인코딩된 파일을 그대로 전달
            request.addResource(with: .photo, fileURL: fileURL, options: options)
            localID = request.placeholderForCreatedAsset?.localIdentifier
        }, completionHandler: { success, error in
            DispatchQueue.main.async {
                if success {
                    completion(.success(localID ?? ""))
                } else {
                    let now = PHPhotoLibrary.authorizationStatus(for: .addOnly)
                    if now == .denied || now == .restricted {
                        completion(.failure(.permissionDenied))
                    } else {
                        completion(.failure(.retryable(error?.localizedDescription ?? "알 수 없는 오류")))
                    }
                }
            }
        })
    }
}
