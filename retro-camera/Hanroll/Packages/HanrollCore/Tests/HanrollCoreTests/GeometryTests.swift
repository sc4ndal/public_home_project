import XCTest
@testable import HanrollCore

final class GeometryTests: XCTestCase {
    func assertPoint(_ a: Point2, _ b: Point2, _ acc: Double = 1e-9, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(a.x, b.x, accuracy: acc, file: file, line: line)
        XCTAssertEqual(a.y, b.y, accuracy: acc, file: file, line: line)
    }

    func assertRect(_ a: Rect2, _ b: Rect2, file: StaticString = #filePath, line: UInt = #line) {
        for (x, y) in [(a.x, b.x), (a.y, b.y), (a.width, b.width), (a.height, b.height)] {
            XCTAssertEqual(x, y, accuracy: 1e-6, file: file, line: line)
        }
    }

    // MARK: 화면 비율 크롭

    func testCropKeepsOrientationAndRatio() {
        assertRect(AspectRatio.square.centeredCrop(in: Size2(4032, 3024)), Rect2(x: 504, y: 0, width: 3024, height: 3024))
        let portrait32 = AspectRatio.threeTwo.centeredCrop(in: Size2(3024, 4032))
        XCTAssertEqual(portrait32.width / portrait32.height, 2.0 / 3.0, accuracy: 1e-9)
        XCTAssertEqual(portrait32.height, 4032, accuracy: 1e-9)
        assertRect(AspectRatio.fourThree.centeredCrop(in: Size2(4032, 3024)), Rect2(x: 0, y: 0, width: 4032, height: 3024))
        let land32 = AspectRatio.threeTwo.centeredCrop(in: Size2(4032, 3024))
        XCTAssertEqual(land32.width, 4032, accuracy: 1e-9)
        XCTAssertEqual(land32.height, 2688, accuracy: 1e-9)
    }

    func testPreviewAndPhotoCropSameNormalizedRegionAcrossRotation() {
        // 세로 프리뷰(1080x1920)와 가로로 찍힌 사진(4032x3024 → 같은 센서 영역)
        for aspect in AspectRatio.allCases {
            let preview = aspect.normalizedCrop(in: Size2(1080, 1920))
            let photoLandscape = aspect.normalizedCrop(in: Size2(1920 * 2.1, 1080 * 2.1))
            // 세로 프리뷰의 (x,y,w,h)는 가로 사진의 (y,x,h,w)와 같은 센서 영역
            XCTAssertEqual(preview.x, photoLandscape.y, accuracy: 1e-9)
            XCTAssertEqual(preview.y, photoLandscape.x, accuracy: 1e-9)
            XCTAssertEqual(preview.width, photoLandscape.height, accuracy: 1e-9)
            XCTAssertEqual(preview.height, photoLandscape.width, accuracy: 1e-9)
        }
    }

    func testInvalidSizes() {
        XCTAssertEqual(AspectRatio.square.centeredCrop(in: Size2(0, 100)).width, 0)
        XCTAssertEqual(AspectRatio.square.normalizedCrop(in: Size2(.nan, 100)), Rect2(x: 0, y: 0, width: 1, height: 1))
    }

    // MARK: 터치 좌표 변환

    func testPortraitBackCameraCenterAndCorners() {
        let g = ViewfinderGeometry(viewSize: Size2(390, 585), bufferSize: Size2(1080, 1920),
                                   crop: AspectRatio.threeTwo.normalizedCrop(in: Size2(1080, 1920)),
                                   rotation: .r90, mirrored: false)
        assertPoint(g.devicePoint(fromView: Point2(195, 292.5)), Point2(0.5, 0.5))
        // 화면 왼쪽 위 → 센서 (v, 1-u): 크롭 때문에 u=0, v=crop.y
        let tl = g.devicePoint(fromView: Point2(0, 0))
        XCTAssertEqual(tl.y, 1, accuracy: 1e-6)
    }

    func testKnownPortraitMappingWithoutCrop() {
        // 크롭 없음, 뷰와 버퍼 비율 동일 → 표준 공식 (y/H, 1 - x/W)
        let g = ViewfinderGeometry(viewSize: Size2(100, 200), bufferSize: Size2(1000, 2000),
                                   crop: Rect2(x: 0, y: 0, width: 1, height: 1), rotation: .r90, mirrored: false)
        assertPoint(g.devicePoint(fromView: Point2(25, 50)), Point2(0.25, 0.75))
        // 전면(미러) → (y/H, x/W)
        let m = ViewfinderGeometry(viewSize: Size2(100, 200), bufferSize: Size2(1000, 2000),
                                   crop: Rect2(x: 0, y: 0, width: 1, height: 1), rotation: .r90, mirrored: true)
        assertPoint(m.devicePoint(fromView: Point2(25, 50)), Point2(0.25, 0.25))
    }

    func testAspectFillOverflowIsAccounted() {
        // 콘텐츠 1:1, 뷰 세로로 김 → 좌우가 잘림
        let g = ViewfinderGeometry(viewSize: Size2(100, 200), bufferSize: Size2(1000, 1000),
                                   crop: Rect2(x: 0, y: 0, width: 1, height: 1), rotation: .r0, mirrored: false)
        let f = g.contentFrame
        XCTAssertEqual(f.width, 200, accuracy: 1e-9)
        XCTAssertEqual(f.x, -50, accuracy: 1e-9)
        // 뷰 왼쪽 끝은 콘텐츠의 1/4 지점
        assertPoint(g.devicePoint(fromView: Point2(0, 100)), Point2(0.25, 0.5))
    }

    func testRoundTripAllRotationsAndMirroring() {
        for rotation in DisplayRotation.allCases {
            for mirrored in [false, true] {
                for aspect in AspectRatio.allCases {
                    let buffer = Size2(1080, 1920)
                    let g = ViewfinderGeometry(viewSize: Size2(375, 560), bufferSize: buffer,
                                               crop: aspect.normalizedCrop(in: buffer), rotation: rotation, mirrored: mirrored)
                    for p in [Point2(10, 20), Point2(187.5, 280), Point2(300, 500)] {
                        let d = g.devicePoint(fromView: p)
                        let back = g.viewPoint(fromDevice: d)
                        assertPoint(back, p, 1e-6)
                    }
                }
            }
        }
    }

    func testRotateUnrotateInverse() {
        for r in DisplayRotation.allCases {
            let s = Point2(0.2, 0.7)
            assertPoint(ViewfinderGeometry.unrotate(ViewfinderGeometry.rotate(s, r), r), s)
        }
    }

    func testDevicePointIsClampedAndSafeForBadInput() {
        let g = ViewfinderGeometry(viewSize: Size2(100, 100), bufferSize: Size2(100, 100),
                                   crop: Rect2(x: 0, y: 0, width: 1, height: 1), rotation: .r0, mirrored: false)
        assertPoint(g.devicePoint(fromView: Point2(-50, 500)), Point2(0, 1))
        assertPoint(g.devicePoint(fromView: Point2(.nan, 5)), Point2(0.5, 0.5))
    }

    // MARK: 렌즈 환산

    func testEquivalentFocalLength() {
        // 수평 화각 약 65.5° ≈ 28mm
        let f = LensMapping.equivalentFocalLength(horizontalFOVDegrees: 65.47)!
        XCTAssertEqual(f, 28, accuracy: 0.1)
        XCTAssertNil(LensMapping.equivalentFocalLength(horizontalFOVDegrees: .nan))
    }

    func testZoomPlanOpticalVsDigital() {
        // 줌 1 = 13mm(초광각), 광학 전환 2x(26mm), 6x(78mm)
        let p28 = LensMapping.plan(lensFocal: 28, baseFocal: 13, opticalFactors: [2, 6], minZoom: 1, maxZoom: 30)
        XCTAssertEqual(p28.kind, .digitalCrop)
        let p26 = LensMapping.plan(lensFocal: 26, baseFocal: 13, opticalFactors: [2, 6], minZoom: 1, maxZoom: 30)
        XCTAssertEqual(p26.kind, .optical)
        XCTAssertEqual(p26.zoomFactor, 2, accuracy: 1e-9)
        let wide = LensMapping.plan(lensFocal: 13, baseFocal: 26, opticalFactors: [], minZoom: 1, maxZoom: 10)
        XCTAssertTrue(wide.clamped)
        XCTAssertEqual(wide.zoomFactor, 1)
        XCTAssertEqual(wide.effectiveFocalLength, 26, accuracy: 1e-9)
    }

    func testPhysicalCameraChoice() {
        // 아이폰 16 Pro처럼 13·24·120mm: 28~85mm 렌즈는 모두 24mm 광각 위에서 크롭, 20mm는 초광각
        let pro16 = [13.0, 24, 120]
        for lens in [28.0, 32, 35, 50, 85] {
            XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: lens, cameraFocals: pro16), 1, "\(lens)mm")
        }
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 20, cameraFocals: pro16), 0)
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 130, cameraFocals: pro16), 2)
        // 77mm 망원(3배)이 있으면 85mm는 망원, 50mm는 광각
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 85, cameraFocals: [13, 26, 77]), 2)
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 50, cameraFocals: [13, 26, 77]), 1)
        // 52mm 망원(2배)은 50mm 렌즈에 10% 안이라 망원을 쓴다
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 50, cameraFocals: [26, 52]), 1)
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 50, cameraFocals: [26, 52], tolerance: 0), 0)
        // 모든 카메라가 렌즈보다 길면 가장 짧은 것, 값이 이상하면 건너뜀
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 28, cameraFocals: [52, 77]), 0)
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: 28, cameraFocals: [.nan, 26, -1]), 1)
        XCTAssertEqual(LensMapping.choosePhysicalCamera(lensFocal: .nan, cameraFocals: [77, 26]), 1)
        XCTAssertNil(LensMapping.choosePhysicalCamera(lensFocal: 28, cameraFocals: []))
        XCTAssertNil(LensMapping.choosePhysicalCamera(lensFocal: 28, cameraFocals: [.nan, 0]))
    }

    // MARK: 사진 크기 정책

    func testPhotoDimensionPolicyUsesSupportedListAndBudget() {
        let supported = [Size2(4032, 3024), Size2(8064, 6048), Size2(1920, 1080)]
        let gb: UInt64 = 1 << 30
        XCTAssertEqual(PhotoDimensionPolicy.choose(supported: supported, physicalMemory: 4 * gb), Size2(4032, 3024))
        XCTAssertEqual(PhotoDimensionPolicy.choose(supported: supported, physicalMemory: 12 * gb), Size2(8064, 6048))
        XCTAssertEqual(PhotoDimensionPolicy.choose(supported: supported, physicalMemory: 1), Size2(1920, 1080))
        XCTAssertNil(PhotoDimensionPolicy.choose(supported: [], physicalMemory: 4 * gb))
    }
}

final class OrientationTests: XCTestCase {
    func testEstimatorFromGravity() {
        var e = OrientationEstimator()
        XCTAssertEqual(e.update(gx: 0, gy: -1, gz: 0), .portrait)
        XCTAssertEqual(e.update(gx: -1, gy: 0, gz: 0), .landscapeLeft)
        XCTAssertEqual(e.update(gx: 1, gy: 0, gz: 0), .landscapeRight)
        XCTAssertEqual(e.update(gx: 0, gy: 1, gz: 0), .portraitUpsideDown)
    }

    func testHysteresisAndFlat() {
        var e = OrientationEstimator(initial: .portrait)
        // 45도 근처에서는 바뀌지 않음
        XCTAssertEqual(e.update(gx: -0.7, gy: -0.6, gz: 0), .portrait)
        // 평평하게 놓으면 유지
        XCTAssertEqual(e.update(gx: -0.3, gy: 0, gz: -0.95), .portrait)
        XCTAssertEqual(e.update(gx: .nan, gy: 0, gz: 0), .portrait)
    }

    private static let gravity: [(PhysicalOrientation, gx: Double, gy: Double)] = [
        (.portrait, 0, -1), (.portraitUpsideDown, 0, 1), (.landscapeLeft, -1, 0), (.landscapeRight, 1, 0),
    ]

    /// 화면이 위(faceUp)·아래(faceDown)를 향하거나 값을 모를 때(unknown)는 네 방향 모두 마지막 유효 방향을 지킨다.
    func testEveryOrientationIsHeldWhileFlatOrUnknown() {
        for (o, gx, gy) in Self.gravity {
            var e = OrientationEstimator()
            XCTAssertEqual(e.update(gx: gx, gy: gy, gz: 0), o)
            for other in Self.gravity {
                // 거의 평평한 채 다른 쪽으로 기운다
                XCTAssertEqual(e.update(gx: other.gx * 0.4, gy: other.gy * 0.4, gz: -0.917), o, "faceUp \(o)")
                XCTAssertEqual(e.update(gx: other.gx * 0.4, gy: other.gy * 0.4, gz: 0.917), o, "faceDown \(o)")
            }
            XCTAssertEqual(e.update(gx: 0, gy: 0, gz: 0), o, "자유 낙하처럼 중력이 없을 때")
            for bad in [Double.nan, .infinity, -.infinity] {
                XCTAssertEqual(e.update(gx: bad, gy: 0, gz: 0), o)
                XCTAssertEqual(e.update(gx: 0, gy: bad, gz: 0), o)
                XCTAssertEqual(e.update(gx: 0, gy: -1, gz: bad), o)
            }
        }
    }

    /// 평평하게 두었다가 다시 들면 그때의 방향으로 바뀐다(옛 방향에 갇히지 않는다).
    func testLeavesFlatToAnyOrientation() {
        for (from, fx, fy) in Self.gravity {
            for (to, tx, ty) in Self.gravity {
                var e = OrientationEstimator()
                e.update(gx: fx, gy: fy, gz: 0)
                XCTAssertEqual(e.update(gx: 0, gy: 0, gz: -1), from)
                XCTAssertEqual(e.update(gx: tx * 0.6, gy: ty * 0.6, gz: -0.8), to, "\(from) → 평평 → \(to)")
            }
        }
    }

    /// 대각선 부근에서 손이 떨려도 방향이 왔다 갔다 하지 않는다.
    func testShakeAroundDiagonalDoesNotFlip() {
        for (start, angle) in [(PhysicalOrientation.portrait, 45.0), (.landscapeLeft, 45.0),
                               (.landscapeRight, 135.0), (.portraitUpsideDown, 135.0)] {
            var e = OrientationEstimator(initial: start)
            for i in 0..<200 {
                let wobble = (i % 2 == 0 ? 1.0 : -1.0) * Double(i % 8)   // ±7도
                // 각도 0은 세로, 90은 가로. 부호는 시작 방향이 있는 쪽.
                let a = (angle + wobble) * .pi / 180
                let side: Double = start == .landscapeLeft || start == .portrait ? -1 : 1
                XCTAssertEqual(e.update(gx: side * sin(a), gy: -cos(a), gz: 0.05), start, "\(start) \(angle + wobble)도")
            }
        }
    }

    func testSwitchesOnlyPastHysteresis() {
        var e = OrientationEstimator(initial: .portrait)
        XCTAssertEqual(e.update(gx: -0.69, gy: -0.5, gz: 0), .portrait, "차이 0.19")
        XCTAssertEqual(e.update(gx: -0.71, gy: -0.5, gz: 0), .landscapeLeft, "차이 0.21")
        XCTAssertEqual(e.update(gx: -0.5, gy: -0.69, gz: 0), .landscapeLeft, "돌아올 때도 0.2를 넘어야 한다")
        XCTAssertEqual(e.update(gx: -0.5, gy: -0.71, gz: 0), .portrait)
    }

    func testFirstReadingFlatStartsPortrait() {
        var e = OrientationEstimator()
        XCTAssertEqual(e.update(gx: 0.1, gy: 0, gz: -0.99), .portrait)
        XCTAssertEqual(e.update(gx: 0.95, gy: 0, gz: -0.3), .landscapeRight)
    }

    func testRotationMappings() {
        XCTAssertEqual(PhysicalOrientation.portrait.captureRotationAngle, 90)
        XCTAssertEqual(PhysicalOrientation.landscapeLeft.captureRotationAngle, 0)
        // 기기 landscapeLeft ↔ AVCaptureVideoOrientation.landscapeRight(3)
        XCTAssertEqual(PhysicalOrientation.landscapeLeft.videoOrientationRawValue, 3)
        XCTAssertEqual(PhysicalOrientation.landscapeRight.videoOrientationRawValue, 4)
        XCTAssertEqual(PhysicalOrientation.landscapeLeft.iconRotationDegrees, 90)
    }

    func testEXIFUprightSize() {
        XCTAssertEqual(EXIFOrientation.uprightSize(pixelSize: Size2(4032, 3024), orientation: 6), Size2(3024, 4032))
        XCTAssertEqual(EXIFOrientation.uprightSize(pixelSize: Size2(4032, 3024), orientation: 1), Size2(4032, 3024))
        XCTAssertFalse(EXIFOrientation.isValid(0))
    }
}

final class MetadataTests: XCTestCase {
    func testGPSAndLocationRemovedButOrientationNormalized() {
        let props: [String: Any] = [
            "{GPS}": ["Latitude": 37.5, "Longitude": 127.0],
            "{IPTC}": ["City": "테스트시"],
            "{MakerApple}": ["1": 2],
            "{Exif}": ["ExposureTime": 0.01, "ISOSpeedRatings": [100], "SubjectLocation": [1, 2]],
            "{TIFF}": ["Orientation": 6, "Make": "Apple"],
            "Orientation": 6,
        ]
        let out = MetadataSanitizer.sanitize(props, pixelsAreUpright: true, software: "Hanroll")
        XCTAssertNil(out["{GPS}"])
        XCTAssertNil(out["{IPTC}"])
        XCTAssertNil(out["{MakerApple}"])
        XCTAssertFalse(MetadataSanitizer.containsLocation(out))
        XCTAssertEqual(out["Orientation"] as? Int, 1)
        let tiff = out["{TIFF}"] as! [String: Any]
        XCTAssertEqual(tiff["Orientation"] as? Int, 1)
        XCTAssertEqual(tiff["Make"] as? String, "Apple")
        let exif = out["{Exif}"] as! [String: Any]
        XCTAssertEqual(exif["ExposureTime"] as? Double, 0.01)
        XCTAssertNil(exif["SubjectLocation"])
    }

    func testOrientationKeptWhenPixelsNotRotated() {
        let out = MetadataSanitizer.sanitize(["Orientation": 6], pixelsAreUpright: false, software: "x")
        XCTAssertEqual(out["Orientation"] as? Int, 6)
    }
}
