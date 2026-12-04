import CoreImage
import Foundation
import HanrollCore
import MetalKit

/// 프리뷰 한 프레임에 적용할 설정. 메인 스레드에서 만들어 렌더러에 넘긴다.
struct PreviewState: Equatable {
    var body: BodyPreset
    var lens: LensPreset
    var film: FilmPreset
    var aspect: AspectRatio
    var virtualAperture: Double
    var renderEV: Double
    var previewSeed: UInt64
    var focusPeaking: Bool
}

/// 프리뷰와 결과 사진이 같은 크롭 규칙을 쓰도록 크롭·축소를 한 곳에 모은다.
enum PreviewComposer {
    /// 프레임을 화면 비율로 중앙 크롭하고, 목표 크기를 채우도록(AspectFill) 축소한다. 결과 원점은 (0,0).
    static func compose(frame: CIImage, aspect: AspectRatio, target: CGSize) -> CIImage {
        let ext = frame.extent
        let crop = aspect.centeredCrop(in: Size2(Double(ext.width), Double(ext.height)))
        let cropRect = CGRect(x: ext.minX + crop.x, y: ext.minY + crop.y, width: crop.width, height: crop.height)
        var img = frame.cropped(to: cropRect)
            .transformed(by: CGAffineTransform(translationX: -cropRect.minX, y: -cropRect.minY))
        guard target.width > 0, target.height > 0, cropRect.width > 0, cropRect.height > 0 else { return img }
        let scale = max(target.width / cropRect.width, target.height / cropRect.height)
        if scale < 1 {
            img = img.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: scale, kCIInputAspectRatioKey: 1])
        } else if scale > 1 {
            img = img.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        }
        // 중앙 정렬 후 목표 크기로 자르기
        let e = img.extent
        let dx = (target.width - e.width) / 2 - e.minX
        let dy = (target.height - e.height) / 2 - e.minY
        return img.transformed(by: CGAffineTransform(translationX: dx, y: dy))
            .cropped(to: CGRect(origin: .zero, size: target))
    }

    /// 프리뷰 레시피: 결과와 같은 합성 규칙, 짧은 변만 프리뷰 픽셀 기준.
    static func recipe(_ s: PreviewState, shortSide: Double) -> FilterRecipe {
        FilterRecipe.compose(body: s.body, lens: s.lens, film: s.film, virtualAperture: s.virtualAperture,
                             renderEV: s.renderEV, shortSidePx: shortSide, seed: s.previewSeed)
    }
}

/// VideoDataOutput 프레임을 Core Image로 필터링해 MTKView에 그린다.
/// 최신 프레임 하나만 보관하므로 처리 큐가 쌓이지 않는다.
final class PreviewRenderer: NSObject, MTKViewDelegate {
    private let lock = NSLock()
    private var latestFrame: CIImage?
    private var hasNewFrame = false
    private var state: PreviewState?
    private let commandQueue: MTLCommandQueue?

    /// 마지막 프레임 크기(표시 방향). 좌표 변환에 쓴다.
    private(set) var lastFrameSize: CGSize = .zero
    var onFrameSizeChange: ((CGSize) -> Void)?
    var onFPS: ((Double) -> Void)?

    private var frameCount = 0
    private var fpsWindowStart = Date()
    private var slowSeconds = 0
    /// 성능이 낮으면 무거운 효과를 줄인다.
    private(set) var reducedQuality = false

    override init() {
        commandQueue = SharedCI.metalDevice?.makeCommandQueue()
        super.init()
    }

    func configure(_ view: MTKView) {
        view.device = SharedCI.metalDevice
        view.framebufferOnly = false
        view.colorPixelFormat = .bgra8Unorm
        view.preferredFramesPerSecond = 30
        view.enableSetNeedsDisplay = false
        view.isPaused = false
        view.autoResizeDrawable = true
        view.delegate = self
    }

    /// 비디오 큐에서 호출
    func enqueue(_ frame: CIImage) {
        lock.lock()
        latestFrame = frame
        hasNewFrame = true
        lock.unlock()
    }

    /// 메인 스레드에서 호출
    func update(_ newState: PreviewState) {
        lock.lock()
        state = newState
        hasNewFrame = true
        lock.unlock()
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {
        lock.lock(); hasNewFrame = true; lock.unlock()
    }

    func draw(in view: MTKView) {
        lock.lock()
        let frame = latestFrame
        let s = state
        let isNew = hasNewFrame
        hasNewFrame = false
        lock.unlock()
        guard isNew, let frame, let s, let commandQueue,
              let drawable = view.currentDrawable,
              let commandBuffer = commandQueue.makeCommandBuffer() else { return }

        if frame.extent.size != lastFrameSize {
            lastFrameSize = frame.extent.size
            let size = lastFrameSize
            DispatchQueue.main.async { [weak self] in self?.onFrameSizeChange?(size) }
        }

        let target = view.drawableSize
        var image = PreviewComposer.compose(frame: frame, aspect: s.aspect, target: target)
        let recipe = PreviewComposer.recipe(s, shortSide: Double(min(target.width, target.height)))
        image = FilterPipeline.apply(image, recipe: recipe, quality: .preview(reduced: reducedQuality))
        if s.focusPeaking { image = FilterPipeline.focusPeaking(image) }

        let destination = CIRenderDestination(width: Int(target.width), height: Int(target.height),
                                              pixelFormat: view.colorPixelFormat, commandBuffer: commandBuffer,
                                              mtlTextureProvider: { drawable.texture })
        do {
            try SharedCI.context.startTask(toRender: image, from: CGRect(origin: .zero, size: target),
                                           to: destination, at: .zero)
        } catch {
            return
        }
        commandBuffer.present(drawable)
        commandBuffer.commit()
        countFrame()
    }

    private func countFrame() {
        frameCount += 1
        let elapsed = Date().timeIntervalSince(fpsWindowStart)
        guard elapsed >= 1 else { return }
        let fps = Double(frameCount) / elapsed
        frameCount = 0
        fpsWindowStart = Date()
        onFPS?(fps)
        // 2초 연속 24fps 미만이면 무거운 효과(주변부 블러·할레이션)를 끈다. 프레임이 없어서 낮은 경우는 제외.
        if fps < 24, fps > 1 { slowSeconds += 1 } else { slowSeconds = 0 }
        if slowSeconds >= 2 { reducedQuality = true }
    }
}
