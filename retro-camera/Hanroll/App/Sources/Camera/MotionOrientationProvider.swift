import CoreMotion
import Foundation
import HanrollCore

/// CoreMotion 중력 벡터로 기기의 물리적 방향을 추정한다. UI는 세로 고정이므로
/// 이 값은 아이콘 회전과 iOS 16 폴백의 결과 사진 방향에만 쓴다.
final class MotionOrientationProvider {
    private let manager = CMMotionManager()
    private var estimator = OrientationEstimator()
    var onChange: ((PhysicalOrientation) -> Void)?
    private(set) var current: PhysicalOrientation = .portrait

    var isAvailable: Bool { manager.isDeviceMotionAvailable }

    func start() {
        guard manager.isDeviceMotionAvailable, !manager.isDeviceMotionActive else { return }
        manager.deviceMotionUpdateInterval = 0.1
        manager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let self, let g = motion?.gravity else { return }
            let previous = self.current
            self.current = self.estimator.update(gx: g.x, gy: g.y, gz: g.z)
            if self.current != previous { self.onChange?(self.current) }
        }
    }

    func stop() {
        if manager.isDeviceMotionActive { manager.stopDeviceMotionUpdates() }
    }
}
