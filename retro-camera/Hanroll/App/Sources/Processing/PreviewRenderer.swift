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
    var lensFilter: LensFilter = .none
    /// 카메라가 잰 장면 광원 색온도(K)
    var sceneKelvin: Double?
    /// 가상 조리개 심도 입력. nil이면 피사체 분리를 하지 않는다.
    var depth: PreviewDepthInputs?
    /// 흑백 색 필터와 측광 보정 여부(수동 노출이면 보정 없음)
    var bwFilter: BWFilter = .none
    var filterCompensated = true
    /// 증감 현상(스톱)
    var pushPull = 0
}

/// 프리뷰 심도 계산에 쓰는 촬영 정보
struct PreviewDepthInputs: Equatable {
    var focal35: Double
    var fNumber: Double
    var lensPosition: Double?
    var manualFocus: Bool
    var minimumFocusMM: Double?
}

/// 프리뷰와 결과 사진이 같은 크롭 규칙을 쓰도록 크롭·축소를 한 곳에 모은다.
enum PreviewComposer {
    /// compose가 크롭한 영역을 목표 크기로 맞출 때 쓰는 배율
    static func scale(frame: CGSize, aspect: AspectRatio, target: CGSize) -> CGFloat {
        let crop = aspect.centeredCrop(in: Size2(Double(frame.width), Double(frame.height)))
        guard crop.width > 0, crop.height > 0 else { return 1 }
        return max(target.width / CGFloat(crop.width), target.height / CGFloat(crop.height))
    }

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
                             renderEV: s.renderEV, shortSidePx: shortSide, seed: s.previewSeed,
                             lensFilter: s.lensFilter, sceneKelvin: s.sceneKelvin,
                             bwFilter: s.bwFilter, filterCompensated: s.filterCompensated, pushPull: s.pushPull)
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
    /// 프리뷰 심도 계획이 바뀔 때(메인 스레드)
    var onDepthPlan: ((DepthOfField.Plan?) -> Void)?

    // 피사체 분리: 0.3초마다 작은 화면으로 다시 찾는다. 아래 값은 메인 스레드(draw)에서만 다룬다.
    private let analysisQueue = DispatchQueue(label: "hanroll.subject", qos: .utility)
    private var analysisInFlight = false
    private var lastAnalysis = Date.distantPast
    private var subject: SubjectAnalysis?
    private var subjectSize: CGSize = .zero
    private var lastPlan: DepthOfField.Plan?

    private var frameCount = 0
    /// 카메라가 보낸 프레임 수(비디오 큐에서 센다, lock으로 보호)
    private var deliveredCount = 0
    private var fpsWindowStart = Date()
    private var slowSeconds = 0
    private var reducedSince: Date?
    private var reductions = 0
    /// 성능이 낮으면 무거운 효과(글로·주변부 소프트·할레이션)를 줄인다. 심도는 줄이지 않는다(저해상도로 계산).
    private(set) var reducedQuality = false
    /// 열·전력 부담에 따른 줄이기(메인 스레드)
    private(set) var pressurePlan = CapturePressurePlan(.nominal)
    /// 지금 무거운 효과를 줄여 그리는지
    var effectsReduced: Bool { reducedQuality || pressurePlan.reduceEffects }
    /// 프리뷰 심도 흐림을 계산하는 짧은 변 길이(px). 흐린 배경은 작게 만들어 키워도 차이가 없다.
    static let depthWorkShortSide: CGFloat = 360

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
        deliveredCount += 1
        lock.unlock()
    }

    /// 메인 스레드에서 호출
    func update(_ newState: PreviewState) {
        lock.lock()
        state = newState
        hasNewFrame = true
        lock.unlock()
    }

    /// 메인 스레드에서 호출
    func setPressure(_ plan: CapturePressurePlan) { pressurePlan = plan }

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
        let fullDiagonal = Double(hypot(frame.extent.width, frame.extent.height)
                                  * PreviewComposer.scale(frame: frame.extent.size, aspect: s.aspect, target: target))
        let depth = depthLayer(for: image, state: s, fullDiagonalPx: fullDiagonal)
        let depthScale = min(1, PreviewRenderer.depthWorkShortSide / max(1, min(target.width, target.height)))
        image = FilterPipeline.apply(image, recipe: recipe, depth: depth,
                                     quality: .preview(reduced: effectsReduced, depthScale: depthScale))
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

    /// 최근 피사체 분리 결과로 심도 입력을 만든다. 필요하면 다음 분리를 예약한다(메인 스레드).
    private func depthLayer(for image: CIImage, state s: PreviewState, fullDiagonalPx: Double) -> DepthLayer? {
        guard let inputs = s.depth, !pressurePlan.pauseSubjectAnalysis else {
            subject = nil
            publish(nil)
            return nil
        }
        if !analysisInFlight, Date().timeIntervalSince(lastAnalysis) >= 0.3 {
            analysisInFlight = true
            lastAnalysis = Date()
            let source = image
            analysisQueue.async { [weak self] in
                let result = SubjectMasker.analyze(source, maxSide: 320)
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.subject = result
                    self.subjectSize = source.extent.size
                    self.analysisInFlight = false
                }
            }
        }
        guard var analysis = subject, subjectSize.width > 0, subjectSize.height > 0 else {
            publish(nil)
            return nil
        }
        let size = image.extent.size
        if size != subjectSize {
            // 화면 크기가 바뀌었으면(회전·비율 변경 직후) 마스크를 맞춰 늘린다.
            let sx = size.width / subjectSize.width, sy = size.height / subjectSize.height
            analysis.mask = analysis.mask.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
                .cropped(to: CGRect(origin: .zero, size: size))
            analysis.faceWidthPx = analysis.faceWidthPx.map { $0 * Double(sx) }
        }
        let (layer, plan) = SubjectMasker.depthLayer(analysis, focal35: inputs.focal35, fNumber: inputs.fNumber,
                                                     lensPosition: inputs.lensPosition, manualFocus: inputs.manualFocus,
                                                     minimumFocusMM: inputs.minimumFocusMM, fullDiagonalPx: fullDiagonalPx)
        publish(layer.isVisible ? plan : nil)
        return layer.isVisible ? layer : nil
    }

    private func publish(_ plan: DepthOfField.Plan?) {
        guard plan != lastPlan else { return }
        lastPlan = plan
        onDepthPlan?(plan)
    }

    private func countFrame() {
        frameCount += 1
        let now = Date()
        let elapsed = now.timeIntervalSince(fpsWindowStart)
        guard elapsed >= 1 else { return }
        lock.lock()
        let delivered = deliveredCount
        deliveredCount = 0
        lock.unlock()
        let fps = Double(frameCount) / elapsed
        let drawnShare = delivered > 0 ? Double(frameCount) / Double(delivered) : 1
        frameCount = 0
        fpsWindowStart = now
        onFPS?(fps)
        let next = PreviewQualityGovernor.step(
            .init(reduced: reducedQuality, slowSeconds: slowSeconds,
                  reducedFor: reducedSince.map { now.timeIntervalSince($0) } ?? 0, reductions: reductions),
            drawnShare: drawnShare, deliveredPerSecond: Double(delivered) / elapsed)
        if next.reduced && !reducedQuality { reducedSince = now }
        if !next.reduced { reducedSince = nil }
        reducedQuality = next.reduced
        slowSeconds = next.slowSeconds
        reductions = next.reductions
    }
}
