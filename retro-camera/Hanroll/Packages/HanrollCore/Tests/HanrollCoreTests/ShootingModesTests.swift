import XCTest
@testable import HanrollCore

final class ShootingModesTests: XCTestCase {
    // MARK: 날짜 각인

    func testDateStampFormat() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Seoul")!
        let date = cal.date(from: DateComponents(year: 2026, month: 3, day: 7, hour: 23))!
        XCTAssertEqual(DateStamp.text(for: date, timeZone: cal.timeZone), "'26 03 07")
        // 같은 순간이라도 시간대에 따라 날짜가 바뀐다
        XCTAssertEqual(DateStamp.text(for: date.addingTimeInterval(7200), timeZone: cal.timeZone), "'26 03 08")
    }

    func testDateStampSitsBottomRightAndScalesWithImage() {
        let small = DateStamp.layout(imageSize: Size2(600, 400))
        let big = DateStamp.layout(imageSize: Size2(6000, 4000))
        XCTAssertEqual(small.right, 600 - 20)
        XCTAssertEqual(small.bottom, 20)
        XCTAssertEqual(small.height, 14)
        XCTAssertEqual(big.height / small.height, 10, accuracy: 0.1)
        // 세로 사진도 짧은 변 기준
        let portrait = DateStamp.layout(imageSize: Size2(4000, 6000))
        XCTAssertEqual(portrait.height, big.height)
        XCTAssertEqual(portrait.right, 4000 - 200)
    }

    // MARK: 흑백 색 필터

    private func mono(_ w: [Double], _ rgb: [Double]) -> Double { zip(w, rgb).map { $0 * $1 }.reduce(0, +) }

    func testCompensatedFilterKeepsNeutralGray() {
        for f in BWFilter.allCases {
            let w = f.monoWeights(compensated: true)
            XCTAssertEqual(mono(w, [0.18, 0.18, 0.18]), 0.18, accuracy: 1e-9, "\(f)")
        }
    }

    func testManualExposureLosesTheFilterFactor() {
        for f in BWFilter.allCases {
            let w = f.monoWeights(compensated: false)
            XCTAssertEqual(log2(0.18 / mono(w, [0.18, 0.18, 0.18])), f.stops, accuracy: 1e-9, "\(f)")
        }
        XCTAssertEqual(BWFilter.red.stops, 3)
    }

    func testRedFilterDarkensBlueSkyAndLightensRed() {
        let sky = [0.05, 0.15, 0.6], brick = [0.5, 0.12, 0.08]
        let plain = BWFilter.none.monoWeights(compensated: true)
        let red = BWFilter.red.monoWeights(compensated: true)
        let yellow = BWFilter.yellow.monoWeights(compensated: true)
        // 하늘: 빨강 < 노랑 < 필터 없음
        XCTAssertLessThan(mono(red, sky), mono(yellow, sky))
        XCTAssertLessThan(mono(yellow, sky), mono(plain, sky))
        XCTAssertLessThan(mono(red, sky) / mono(plain, sky), 0.5, "빨강 필터는 하늘을 1스톱 넘게 어둡게")
        XCTAssertGreaterThan(mono(red, brick), mono(plain, brick) * 1.5)
        // 초록 필터는 잎을 밝힌다
        let leaf = [0.1, 0.3, 0.05]
        XCTAssertGreaterThan(mono(BWFilter.green.monoWeights(compensated: true), leaf), mono(plain, leaf))
    }

    func testFilterOnlyAppliesToMonochromeFilm() {
        let catalog = Fixtures.catalog
        let color = catalog.looks.first { !$0.film.isMonochrome }!
        let bw = catalog.looks.first { $0.film.isMonochrome }!
        func recipe(_ l: LookPreset) -> FilterRecipe {
            FilterRecipe.compose(body: l.body, lens: catalog.lenses[0], film: l.film, virtualAperture: 2.8, renderEV: 0,
                                 shortSidePx: 1000, seed: 1, bwFilter: .red)
        }
        XCTAssertNil(recipe(color).monoWeights)
        XCTAssertEqual(recipe(bw).monoWeights, BWFilter.red.monoWeights(compensated: true))
    }

    // MARK: 증감 현상

    func testPushRaisesContrastAndGrainPullSoftens() {
        let catalog = Fixtures.catalog
        let l = catalog.looks.first { $0.film.isMonochrome }!
        func recipe(_ p: Int) -> FilterRecipe {
            FilterRecipe.compose(body: l.body, lens: catalog.lenses[0], film: l.film, virtualAperture: 2.8, renderEV: 0,
                                 shortSidePx: 3000, seed: 1, pushPull: p)
        }
        let base = recipe(0), push = recipe(2), pull = recipe(-1)
        XCTAssertGreaterThan(push.contrast, base.contrast)
        XCTAssertGreaterThan(push.grainAmount, base.grainAmount)
        XCTAssertGreaterThan(push.grainSizePx, base.grainSizePx)
        XCTAssertLessThan(pull.contrast, base.contrast)
        XCTAssertLessThan(pull.grainAmount, base.grainAmount)
        // 밝기(노출)는 측광이 맞추므로 그대로
        XCTAssertEqual(push.exposureEV, base.exposureEV)
        XCTAssertEqual(PushPull.exposureIndex(filmISO: 400, stops: 1), 800)
        XCTAssertEqual(PushPull.exposureIndex(filmISO: 400, stops: 9), 1600, "범위를 넘으면 +2로")
        XCTAssertEqual(PushPull.label(-1), "-1 풀")
        XCTAssertEqual(PushPull.label(2), "+2 푸시")
    }

    func testSnapshotCarriesFilterAndPush() {
        var s = Fixtures.snapshot()
        let bw = Fixtures.catalog.looks.first { $0.film.isMonochrome }!
        s.body = bw.body
        s.film = bw.film
        s.bwFilter = .orange
        s.pushPull = 1
        let auto = FilterRecipe.compose(snapshot: s, shortSidePx: 1000)
        XCTAssertEqual(auto.monoWeights, BWFilter.orange.monoWeights(compensated: true))
        s.mode = .manual
        let manual = FilterRecipe.compose(snapshot: s, shortSidePx: 1000)
        XCTAssertEqual(manual.monoWeights, BWFilter.orange.monoWeights(compensated: false))
        XCTAssertEqual(manual.contrast, bw.body.contrast * 1.12, accuracy: 1e-12)
    }

    func testOldSnapshotsDecodeWithoutNewFields() throws {
        // 0.3.0 기록에는 새 값이 없다.
        var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(Fixtures.snapshot())) as! [String: Any]
        for k in ["dateStamp", "bwFilter", "pushPull", "composite", "bulbSeconds", "selfTimer"] { json.removeValue(forKey: k) }
        let s = try JSONDecoder().decode(CaptureSnapshot.self, from: JSONSerialization.data(withJSONObject: json))
        XCTAssertNil(s.composite)
        XCTAssertNil(s.pushPull)
        var full = s
        full.composite = .halfFrame
        full.bwFilter = .red
        let back = try JSONDecoder().decode(CaptureSnapshot.self, from: JSONEncoder().encode(full))
        XCTAssertEqual(back, full)
    }

    // MARK: 하프 프레임·파노라마

    func testHalfFramePortraitHalvesMakeLandscapeThreeTwo() {
        let half = Size2(900, 1200)
        let l = FrameComposite.halfFrameLayout(half: half, gapFraction: 0)
        XCTAssertEqual(l.canvas, Size2(1800, 1200))
        XCTAssertEqual(l.canvas.longSide / l.canvas.shortSide, 1.5, accuracy: 1e-9)
        XCTAssertEqual(l.first.x, 0)
        XCTAssertEqual(l.second.x, 900)
    }

    func testHalfFrameLandscapeHalvesStackWithFirstOnTop() {
        let l = FrameComposite.halfFrameLayout(half: Size2(1200, 900), gapFraction: 0.02)
        XCTAssertEqual(l.canvas.width, 1200)
        XCTAssertEqual(l.canvas.height, 900 * 2 + 18)
        XCTAssertGreaterThan(l.first.y, l.second.y, "첫 장이 위")
        XCTAssertEqual(l.second.y, 0)
        XCTAssertEqual(l.first.y + l.first.height, l.canvas.height)
    }

    func testPanoramaCrop() {
        XCTAssertEqual(AspectRatio.panorama.label, "파노")
        XCTAssertEqual(AspectRatio.threeTwo.label, "3:2")
        let c = AspectRatio.panorama.centeredCrop(in: Size2(4032, 3024))
        XCTAssertEqual(c.width, 4032)
        XCTAssertEqual(c.width / c.height, 65.0 / 24.0, accuracy: 1e-9)
        let p = AspectRatio.panorama.centeredCrop(in: Size2(3024, 4032))
        XCTAssertEqual(p.height, 4032, "세로로 들면 세로 파노라마")
        XCTAssertEqual(p.height / p.width, 65.0 / 24.0, accuracy: 1e-9)
    }

    // MARK: 벌브

    func testBulbGainFollowsHeldTime() {
        // 1/60초 프레임: 1/60초 누르면 그대로, 1초면 +5.9스톱
        XCTAssertEqual(Bulb.gainEV(heldSeconds: 1.0 / 60, frameShutter: 1.0 / 60, ndStops: 0), 0, accuracy: 1e-9)
        XCTAssertEqual(Bulb.gainEV(heldSeconds: 1, frameShutter: 1.0 / 60, ndStops: 0), log2(60), accuracy: 1e-9)
        // ND1000을 끼우면 약 17초가 적정
        XCTAssertEqual(Bulb.correctSeconds(frameShutter: 1.0 / 60, ndStops: 10), 1024.0 / 60, accuracy: 1e-9)
        XCTAssertEqual(Bulb.gainEV(heldSeconds: 1024.0 / 240, frameShutter: 1.0 / 60, ndStops: 10), -2, accuracy: 1e-9)
        XCTAssertEqual(Bulb.gainEV(heldSeconds: 1e6, frameShutter: 1.0 / 60, ndStops: 0), Bulb.gainRange.upperBound)
        XCTAssertEqual(Bulb.gainEV(heldSeconds: .nan, frameShutter: .nan, ndStops: .nan), 0, accuracy: 1e-9)
        let p = Bulb.plan(frameShutter: 1.0 / 60)
        XCTAssertEqual(p.seconds, Bulb.maxSeconds)
        XCTAssertEqual(p.frameCount, 900)
        XCTAssertTrue(p.isStacked)
        XCTAssertEqual(Bulb.plan(frameShutter: 0.25).frameCount, 120, "셔터가 프레임 간격보다 길면 셔터마다 한 장")
    }

    // MARK: 존 포커스

    func testZoneFocusRoundTripsThroughFocusDistance() {
        for z in ZoneFocus.allCases {
            let lp = z.lensPosition(minimumFocusMM: 120)
            XCTAssert((0...1).contains(lp))
            let d = DepthOfField.focusDistance(lensPosition: lp, minimumFocusMM: 120)
            if z.distance.isFinite {
                XCTAssertEqual(d, z.distance, accuracy: 1e-6, "\(z)")
            } else {
                XCTAssertEqual(lp, 1)
            }
        }
        XCTAssertEqual(DepthOfField.lensPosition(forDistance: 0.05, minimumFocusMM: 120), 0)
        XCTAssertLessThan(ZoneFocus.portrait.lensPosition(minimumFocusMM: 120), ZoneFocus.group.lensPosition(minimumFocusMM: 120))
    }

    func testSelfTimerLabels() {
        XCTAssertEqual(SelfTimer.allCases.map(\.seconds), [0, 2, 10])
        XCTAssertEqual(SelfTimer.ten.label, "10초")
    }
}
