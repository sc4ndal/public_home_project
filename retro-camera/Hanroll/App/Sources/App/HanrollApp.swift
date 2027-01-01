import HanrollCore
import SwiftUI

@main
struct HanrollApp: App {
    @StateObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    init() {
        let catalog: Catalog
        do {
            catalog = try Catalog.bundled()
        } catch {
            fatalError("기본 프리셋 카탈로그가 손상됐어요: \(error)")
        }
        let camera: CameraService
        #if targetEnvironment(simulator)
        camera = SimulatedCameraService()
        #else
        camera = AVCameraService()
        #endif
        let store = try? AlbumStore(root: HanrollApp.albumDirectory())
        _model = StateObject(wrappedValue: AppModel(camera: camera, photos: PhotosLibrarySaver(), store: store, catalog: catalog))
    }

    /// 앱 전용 저장소(Application Support). 파일 앱에 노출되지 않고, 켤 때 백업에서 뺀다(BackupExclusion).
    static func albumDirectory() throws -> URL {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                               appropriateFor: nil, create: true)
        return base.appendingPathComponent("Album", isDirectory: true)
    }

    var body: some Scene {
        WindowGroup {
            CameraScreen()
                .environmentObject(model)
                .preferredColorScheme(.dark)
                .onAppear { model.launch() }
        }
        .onChange(of: scenePhase) { phase in
            switch phase {
            case .active: model.activate()
            case .background: model.deactivate()
            default: break
            }
        }
    }
}
