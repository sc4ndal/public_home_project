import Foundation
import HanrollCore
import Photos
import UniformTypeIdentifiers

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

    /// 사진 앱에 알리는 형식은 확장자가 아니라 파일 내용에서 읽는다. 그래야 실제 형식과 어긋나지 않는다.
    static func resourceOptions(for fileURL: URL) -> PHAssetResourceCreationOptions {
        let options = PHAssetResourceCreationOptions()
        options.shouldMoveFile = false // 앱 내부 원본은 그대로 둔다
        // 알아낼 수 없으면 비워 둔다(사진 앱이 파일을 보고 정한다).
        guard let type = PhotoFileFormat.detect(fileAt: fileURL).flatMap({ UTType($0.typeIdentifier) }) else { return options }
        if #available(iOS 26.0, *) {
            options.contentType = type
        } else {
            options.uniformTypeIdentifier = type.identifier
        }
        return options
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
            // 디코딩 없이 인코딩된 파일을 그대로 전달
            request.addResource(with: .photo, fileURL: fileURL,
                                options: PhotosLibrarySaver.resourceOptions(for: fileURL))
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
