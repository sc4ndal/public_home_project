import XCTest
@testable import HanrollCore

final class ExposureTests: XCTestCase {
    let caps = Fixtures.caps
    /// 측광 목표 = 1/100s × ISO 100 (현재 노출이 목표와 같음)
    let meter = MeterReading(duration: 0.01, iso: 100, targetOffset: 0)

    func testApertureBrightnessFactor() {
        XCTAssertEqual(ExposureMath.apertureBrightnessFactor(reference: 2.8, selected: 5.6), 0.25, accuracy: 1e-12)
        XCTAssertEqual(ExposureMath.apertureBrightnessFactor(reference: 2.8, selected: 1.4), 4, accuracy: 1e-12)
        XCTAssertEqual(ExposureMath.apertureBrightnessFactor(reference: 2, selected: 0), 1)
        XCTAssertEqual(ExposureMath.apertureBrightnessFactor(reference: .nan, selected: 2), 1)
        XCTAssertEqual(ExposureMath.apertureEV(reference: 2, selected: 4), -2, accuracy: 1e-12)
    }

    func testReferenceApertureUsesDeviceValueOrDocumentedConstant() {
        XCTAssertEqual(ExposureMath.referenceAperture(caps), 1.78)
        var c = caps; c.lensAperture = nil
        XCTAssertEqual(ExposureMath.referenceAperture(c), ExposureMath.fallbackReferenceAperture)
        c.lensAperture = .infinity
        XCTAssertEqual(ExposureMath.referenceAperture(c), ExposureMath.fallbackReferenceAperture)
    }

    func testAutoModeClampsBiasAndIgnoresApertureBrightness() {
        var s = ExposureSettings(mode: .auto, bias: 12, virtualAperture: 16)
        var p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        XCTAssertEqual(p.device, .auto(bias: 8))
        XCTAssertTrue(p.limits.contains(.biasMax))
        XCTAssertEqual(p.renderEV, 0) // 자동 노출에서는 가상 f 밝기 계수를 곱하지 않는다
        s.bias = -1
        p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        XCTAssertEqual(p.device, .auto(bias: -1))
        XCTAssertTrue(p.limits.isEmpty)
    }

    func testShutterPriorityCompensatesWithISO() {
        let s = ExposureSettings(mode: .shutterPriority, bias: 0, shutter: 1.0 / 400)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(d, 1.0 / 400, accuracy: 1e-12)
        XCTAssertEqual(iso, 400, accuracy: 1e-9)
        XCTAssertEqual(p.renderEV, 0, accuracy: 1e-9)
        XCTAssertFalse(p.limits.contains(.digitalCompensation))
        XCTAssertEqual(p.meterEV!, 0, accuracy: 1e-9)
    }

    func testShutterPriorityHitsISOLimitAndMarksDigitalCompensation() {
        let s = ExposureSettings(mode: .shutterPriority, bias: 0, shutter: 1.0 / 16000)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        guard case let .custom(_, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(iso, caps.maxISO)
        XCTAssertTrue(p.limits.contains(.isoMax))
        XCTAssertTrue(p.limits.contains(.digitalCompensation))
        XCTAssertGreaterThan(p.renderEV, 0)
        XCTAssertLessThanOrEqual(p.renderEV, 4)
    }

    func testShutterPriorityAppliesEVToTargetExposure() {
        let s = ExposureSettings(mode: .shutterPriority, bias: 1, shutter: 1.0 / 100)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        guard case let .custom(_, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(iso, 200, accuracy: 1e-9)
    }

    func testVirtualAperturePriorityKeepsMeteredBrightness() {
        // 기준 f1.78에서 f3.56으로 조이면 셔터가 4배 느려지고 ISO가 내려가 밝기 유지
        let m = MeterReading(duration: 0.01, iso: 400, targetOffset: 0)
        let s = ExposureSettings(mode: .virtualAperturePriority, bias: 0, virtualAperture: 3.56)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: m, focalLength35: 28)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(d, 0.04, accuracy: 1e-9)
        XCTAssertEqual(iso, 100, accuracy: 1e-9)
        XCTAssertEqual(d * iso, 0.01 * 400, accuracy: 1e-9)
        XCTAssertEqual(p.renderEV, 0, accuracy: 1e-9) // 보정 뒤 f 계수를 다시 곱하지 않는다
        XCTAssertTrue(p.handheldWarning) // 1/25s > 1/28s
    }

    func testVirtualAperturePriorityFallsBackToShutterWhenISOAtLimit() {
        // 매우 밝은 장면: ISO 최저에 닿으면 셔터를 빠르게 해서 맞춘다
        let bright = MeterReading(duration: 1.0 / 8000, iso: 32, targetOffset: 0)
        let s = ExposureSettings(mode: .virtualAperturePriority, bias: 0, virtualAperture: 16)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: bright, focalLength35: 28)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(d * iso, 32.0 / 8000, accuracy: 1e-12)
        XCTAssertEqual(p.renderEV, 0, accuracy: 1e-9)
    }

    func testManualKeepsValuesAndAppliesVirtualApertureToRendering() {
        let s = ExposureSettings(mode: .manual, bias: 2, virtualAperture: 3.56, shutter: 1.0 / 100, iso: 100)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        XCTAssertEqual(p.device, .custom(duration: 0.01, iso: 100))
        XCTAssertEqual(p.renderEV, -2, accuracy: 1e-9) // f값↑ → 어두워짐
        XCTAssertFalse(p.biasEnabled) // M에서는 EV 비활성
        XCTAssertEqual(p.meterEV!, -2, accuracy: 1e-9)
    }

    func testManualClampsOutOfRangeAndInvalidNumbers() {
        let s = ExposureSettings(mode: .manual, bias: 0, virtualAperture: .nan, shutter: 60, iso: .infinity)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: nil, focalLength35: 28)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(d, caps.maxDuration)
        XCTAssertEqual(iso, caps.minISO) // 비유한 값은 안전한 최솟값
        XCTAssertTrue(p.limits.contains(.shutterMax))
        XCTAssertTrue(p.limits.contains(.invalidInput))
        XCTAssertTrue(d.isFinite && iso.isFinite)
        XCTAssertNil(p.meterEV)
    }

    func testNegativeAndZeroInputs() {
        let s = ExposureSettings(mode: .manual, bias: 0, virtualAperture: -2, shutter: 0, iso: -100)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: .nan)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(d, caps.minDuration)
        XCTAssertEqual(iso, caps.minISO)
        XCTAssertTrue(p.limits.contains(.shutterMin))
        XCTAssertTrue(p.limits.contains(.isoMin))
        XCTAssertTrue(p.limits.contains(.invalidInput))
        XCTAssertTrue(p.renderEV.isFinite)
    }

    func testMeterReadingWithNonFiniteValues() {
        XCTAssertNil(MeterReading(duration: .nan, iso: 100, targetOffset: 0).meteredExposureProduct)
        XCTAssertNil(MeterReading(duration: 0.01, iso: 0, targetOffset: 0).meteredExposureProduct)
        XCTAssertEqual(MeterReading(duration: 0.01, iso: 100, targetOffset: 1).meteredExposureProduct!, 0.5, accuracy: 1e-12)
    }

    func testMeterDisplayIsClampedToPlusMinusThree() {
        let s = ExposureSettings(mode: .manual, virtualAperture: 1.78, shutter: 1, iso: 3072)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        XCTAssertEqual(p.meterEV, 3)
    }

    func testHandheldLimit() {
        XCTAssertTrue(ExposureMath.isBelowHandheldLimit(shutter: 1.0 / 30, focalLength35: 50))
        XCTAssertFalse(ExposureMath.isBelowHandheldLimit(shutter: 1.0 / 60, focalLength35: 50))
        XCTAssertFalse(ExposureMath.isBelowHandheldLimit(shutter: .nan, focalLength35: 50))
    }

    func testStopsRespectDeviceRange() {
        let shutters = ExposureMath.shutterStops(caps: caps)
        XCTAssertEqual(shutters.first!, 1.0 / 8000, accuracy: 1e-12)
        XCTAssertEqual(shutters.last!, 1)
        let isos = ExposureMath.isoStops(caps: caps)
        XCTAssertTrue(isos.allSatisfy { $0 >= 32 * 0.999 && $0 <= 3072 * 1.001 })
        XCTAssertTrue(isos.contains(100))
        XCTAssertTrue(isos.contains(400))
        XCTAssertEqual(ExposureMath.apertureStops(lensMaxAperture: 2.8).first, 2.8)
        var broken = caps; broken.minISO = 500; broken.maxISO = 100
        XCTAssertEqual(ExposureMath.isoStops(caps: broken), [])
    }

    func testShutterLabels() {
        XCTAssertEqual(ExposureMath.shutterLabel(1.0 / 125), "1/125")
        XCTAssertEqual(ExposureMath.shutterLabel(2), "2\"")
        XCTAssertEqual(ExposureMath.shutterLabel(.nan), "–")
        // 세밀한 값: 1/N의 N은 정수, 0.3초부터는 0.1초 단위
        XCTAssertEqual(ExposureMath.shutterLabel(1.0 / 137.4), "1/137")
        XCTAssertEqual(ExposureMath.shutterLabel(0.25), "1/4")
        XCTAssertEqual(ExposureMath.shutterLabel(0.29), "0.3\"")
        XCTAssertEqual(ExposureMath.shutterLabel(0.46), "0.5\"")
        XCTAssertEqual(ExposureMath.shutterLabel(1.3), "1.3\"")
    }

    // MARK: ISO 우선

    func testISOPriorityCompensatesWithShutter() {
        // 측광 목표 0.01s×ISO100 = 1. ISO 400 고정 → 셔터 1/400
        let s = ExposureSettings(mode: .isoPriority, bias: 0, iso: 400)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(iso, 400, accuracy: 1e-9)
        XCTAssertEqual(d, 1.0 / 400, accuracy: 1e-12)
        XCTAssertEqual(p.renderEV, 0, accuracy: 1e-9)
        XCTAssertTrue(p.biasEnabled)
        XCTAssertEqual(p.meterEV!, 0, accuracy: 1e-9)
    }

    func testISOPriorityAppliesEVToShutter() {
        let s = ExposureSettings(mode: .isoPriority, bias: 1, iso: 100)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        guard case let .custom(d, _) = p.device else { return XCTFail() }
        XCTAssertEqual(d, 0.02, accuracy: 1e-12) // +1 EV → 셔터 2배
    }

    func testISOPriorityHitsShutterLimitAndMarksDigitalCompensation() {
        // 어두운 장면(목표 노출량 100) + 낮은 ISO → 셔터 최대 1초에서도 부족
        let dark = MeterReading(duration: 0.5, iso: 2000, targetOffset: -0.1)
        let s = ExposureSettings(mode: .isoPriority, bias: 0, iso: 32)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: dark, focalLength35: 28)
        guard case let .custom(d, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(d, caps.maxDuration)
        XCTAssertEqual(iso, 32)
        XCTAssertTrue(p.limits.contains(.shutterMax))
        XCTAssertTrue(p.limits.contains(.digitalCompensation))
        XCTAssertEqual(p.renderEV, 4) // 렌더링 보정 범위 끝까지
        XCTAssertTrue(p.handheldWarning)
    }

    func testISOPriorityClampsInvalidISO() {
        let s = ExposureSettings(mode: .isoPriority, bias: 0, iso: .nan)
        let p = ExposureMath.plan(settings: s, caps: caps, meter: meter, focalLength35: 28)
        guard case let .custom(_, iso) = p.device else { return XCTFail() }
        XCTAssertEqual(iso, caps.minISO)
        XCTAssertTrue(p.limits.contains(.invalidInput))
    }

    func testModeFromAutoFlags() {
        XCTAssertEqual(ExposureMode.from(shutterAuto: true, isoAuto: true), .auto)
        XCTAssertEqual(ExposureMode.from(shutterAuto: false, isoAuto: true), .shutterPriority)
        XCTAssertEqual(ExposureMode.from(shutterAuto: true, isoAuto: false), .isoPriority)
        XCTAssertEqual(ExposureMode.from(shutterAuto: false, isoAuto: false), .manual)
        for mode in [ExposureMode.auto, .shutterPriority, .isoPriority, .manual] {
            XCTAssertEqual(ExposureMode.from(shutterAuto: mode.shutterIsAuto, isoAuto: mode.isoIsAuto), mode)
        }
    }

    // MARK: 다이얼

    func testDialMapsStopsToFineDeviceValues() {
        XCTAssertEqual(ExposureDial.iso(fromStops: log2(137.3), caps: caps), 137)
        XCTAssertEqual(ExposureDial.iso(fromStops: 20, caps: caps), caps.maxISO)
        XCTAssertEqual(ExposureDial.iso(fromStops: .nan, caps: caps), caps.minISO)
        XCTAssertEqual(ExposureDial.shutter(fromStops: log2(1.0 / 250.4), caps: caps), 1.0 / 250, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.shutter(fromStops: 5, caps: caps), caps.maxDuration)
        XCTAssertEqual(ExposureDial.shutter(fromStops: -40, caps: caps), caps.minDuration)
        var broken = caps; broken.minDuration = .nan
        XCTAssertNil(ExposureDial.shutterStopRange(broken))
        XCTAssertTrue(ExposureDial.shutter(fromStops: 0, caps: broken).isNaN)
    }

    func testNudgeStepsBySmallestDisplayedUnit() {
        XCTAssertEqual(ExposureDial.nudgeISO(200, up: true, caps: caps), 201)
        XCTAssertEqual(ExposureDial.nudgeISO(32, up: false, caps: caps), 32)
        XCTAssertEqual(ExposureDial.nudgeISO(3072, up: true, caps: caps), 3072)
        XCTAssertEqual(ExposureDial.nudgeShutter(1.0 / 125, faster: true, caps: caps), 1.0 / 126, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.nudgeShutter(1.0 / 125, faster: false, caps: caps), 1.0 / 124, accuracy: 1e-12)
        // 1/4초 ↔ 0.3초 경계에서 막히지 않는다
        XCTAssertEqual(ExposureDial.nudgeShutter(0.25, faster: false, caps: caps), 0.3, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.nudgeShutter(0.3, faster: true, caps: caps), 0.25, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.nudgeShutter(0.3, faster: false, caps: caps), 0.4, accuracy: 1e-12)
        XCTAssertEqual(ExposureDial.nudgeShutter(1.0, faster: false, caps: caps), 1.0) // 기기 최대
        XCTAssertEqual(ExposureDial.nudgeShutter(1.0 / 16000, faster: true, caps: caps), 1.0 / 16000, accuracy: 1e-15)
        // 왕복하면 제자리
        var t = 1.0 / 60
        for _ in 0..<5 { t = ExposureDial.nudgeShutter(t, faster: false, caps: caps) }
        for _ in 0..<5 { t = ExposureDial.nudgeShutter(t, faster: true, caps: caps) }
        XCTAssertEqual(t, 1.0 / 60, accuracy: 1e-12)
    }
}

/// 가짜 기기 지원 매트릭스
final class CapabilityMatrixTests: XCTestCase {
    func caps(custom: Bool, bias: Bool, isoValid: Bool = true) -> ExposureCapabilities {
        ExposureCapabilities(supportsCustom: custom, supportsContinuousAuto: true, supportsBias: bias,
                             minISO: isoValid ? 50 : .nan, maxISO: 2000, minDuration: 1e-4, maxDuration: 0.5,
                             minBias: bias ? -2 : 0, maxBias: bias ? 2 : 0, lensAperture: 2.2)
    }

    func testMatrix() {
        let meter = MeterReading(duration: 0.01, iso: 100, targetOffset: 0)
        for custom in [true, false] {
            for bias in [true, false] {
                for isoValid in [true, false] {
                    let c = caps(custom: custom, bias: bias, isoValid: isoValid)
                    let usable = custom && isoValid
                    XCTAssertEqual(ExposureMath.availableModes(c), usable ? ExposureMode.allCases : [.auto])
                    for mode in ExposureMode.allCases {
                        let p = ExposureMath.plan(settings: ExposureSettings(mode: mode, bias: 1.5), caps: c, meter: meter, focalLength35: 35)
                        if mode.requiresCustom && !usable {
                            // 지원하지 않을 때만 Auto로 복귀하고 이유를 남긴다
                            XCTAssertEqual(p.mode, .auto)
                            XCTAssertNotNil(p.fallbackReason)
                        } else {
                            XCTAssertEqual(p.mode, mode)
                            XCTAssertNil(p.fallbackReason)
                        }
                        // 하드웨어 호출 전에 값이 제한돼야 한다
                        switch p.device {
                        case .auto(let b):
                            XCTAssertTrue(bias ? (-2...2).contains(b) : b == 0)
                        case .custom(let d, let iso):
                            XCTAssertTrue((1e-4...0.5).contains(d))
                            XCTAssertTrue((50...2000).contains(iso))
                        }
                        if !bias { XCTAssertFalse(p.biasEnabled) }
                    }
                }
            }
        }
    }

    func testSupportedModeIsNeverSilentlyChanged() {
        let c = caps(custom: true, bias: true)
        for mode in ExposureMode.allCases {
            XCTAssertEqual(ExposureMath.resolveMode(mode, caps: c).mode, mode)
        }
    }
}
