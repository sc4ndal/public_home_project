import AVFoundation
import UIKit

/// 셔터·조작 햅틱.
enum Haptics {
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let medium = UIImpactFeedbackGenerator(style: .medium)
    private static let notify = UINotificationFeedbackGenerator()

    static func shutter() { medium.impactOccurred() }
    static func tick() { light.impactOccurred(intensity: 0.6) }
    static func success() { notify.notificationOccurred(.success) }
    static func warning() { notify.notificationOccurred(.warning) }
    static func error() { notify.notificationOccurred(.error) }
}

/// 직접 합성한 보조 효과음(다이얼, 필름 감기, 초점 완료). 시스템 셔터음 위에 따로 셔터음을 겹치지 않는다.
/// 오디오 세션은 .ambient로 두어 다른 앱의 음악 재생을 방해하지 않고, 무음 스위치를 따른다.
final class SoundEffects {
    static let shared = SoundEffects()

    enum Effect { case dial, wind, focus }

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
    private var buffers: [Effect: AVAudioPCMBuffer] = [:]
    private var ready = false
    var enabled = true

    private init() {}

    private func prepare() -> Bool {
        if ready { return true }
        do {
            try AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
            buffers[.dial] = synth(duration: 0.012) { t, _ in Double.random(in: -1...1) * exp(-t * 400) * 0.25 }
            buffers[.focus] = synth(duration: 0.09) { t, _ in
                let gate = (t < 0.035 || t > 0.055) ? 1.0 : 0.0
                return sin(2 * .pi * 2200 * t) * gate * 0.12
            }
            buffers[.wind] = synth(duration: 0.22) { t, _ in
                // 래칫 소리: 짧은 딸깍 5번
                let phase = (t * 22).truncatingRemainder(dividingBy: 1)
                return Double.random(in: -1...1) * exp(-phase * 30) * 0.18
            }
            ready = true
        } catch {
            ready = false
        }
        return ready
    }

    private func synth(duration: Double, _ f: (Double, Int) -> Double) -> AVAudioPCMBuffer? {
        let frames = AVAudioFrameCount(duration * format.sampleRate)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames),
              let channel = buffer.floatChannelData?[0] else { return nil }
        buffer.frameLength = frames
        for i in 0..<Int(frames) {
            channel[i] = Float(f(Double(i) / format.sampleRate, i))
        }
        return buffer
    }

    func play(_ effect: Effect) {
        guard enabled, prepare(), let buffer = buffers[effect] else { return }
        if !engine.isRunning {
            do { try engine.start() } catch { return }
        }
        player.scheduleBuffer(buffer, at: nil, options: [], completionHandler: nil)
        if !player.isPlaying { player.play() }
    }
}
