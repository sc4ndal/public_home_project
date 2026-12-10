import XCTest
@testable import HanrollCore

final class DepthOfFieldTests: XCTestCase {
    /// 얇은 렌즈 공식 손계산과 비교: 85mm f/1.8, 초점 1.5m, 배경 6m → 약 2.13mm
    func testBlurDiameterMatchesThinLensFormula() {
        let c = DepthOfField.blurDiameterMM(focalMM: 85, fNumber: 1.8, focus: 1.5, object: 6)
        let f = 0.085
        let expected = (f * f / 1.8) * 4.5 / (6 * (1.5 - f)) * 1000
        XCTAssertEqual(c, expected, accuracy: 1e-9)
        XCTAssertEqual(c, 2.127, accuracy: 0.01)
        // 초점이 맞은 거리에서는 흐림이 없다
        XCTAssertEqual(DepthOfField.blurDiameterMM(focalMM: 50, fNumber: 1.4, focus: 2, object: 2), 0, accuracy: 1e-12)
    }

    /// 조리개를 열수록, 초점거리가 길수록, 피사체가 가까울수록 배경이 더 흐려진다.
    func testBlurGrowsWithApertureFocalLengthAndCloseness() {
        func bg(_ focal: Double, _ n: Double, _ subject: Double) -> Double {
            DepthOfField.plan(focal35: focal, fNumber: n, subjectDistance: subject, focusDistance: nil, subjectFromFace: true).backgroundBlur
        }
        XCTAssertGreaterThan(bg(50, 1.4, 2), bg(50, 2.8, 2))
        XCTAssertEqual(bg(50, 1.4, 2) / bg(50, 2.8, 2), 2, accuracy: 1e-9)   // f값 2배 → 흐림 절반
        XCTAssertGreaterThan(bg(85, 2, 2), bg(28, 2, 2))
        XCTAssertGreaterThan(bg(50, 2, 1), bg(50, 2, 4))
        // 일회용(30mm f/10)은 1.5m에서 거의 흐려지지 않는다(대각선의 0.2% 미만)
        XCTAssertLessThan(bg(30, 10, 1.5), 0.002)
        // 상한
        XCTAssertLessThanOrEqual(bg(200, 1.0, 0.5), DepthOfField.maxBlurFraction)
    }

    func testFocusOnSubjectKeepsSubjectSharpFocusBehindBlursSubject() {
        let onSubject = DepthOfField.plan(focal35: 50, fNumber: 1.4, subjectDistance: 1.5, focusDistance: nil, subjectFromFace: true)
        XCTAssertEqual(onSubject.subjectBlur, 0, accuracy: 1e-12)
        XCTAssertEqual(onSubject.focusDistance, 1.5, accuracy: 1e-12)
        XCTAssertEqual(onSubject.backgroundDistance, 6, accuracy: 1e-12)
        XCTAssertGreaterThan(onSubject.backgroundBlur, 0.01)
        let onBackground = DepthOfField.plan(focal35: 50, fNumber: 1.4, subjectDistance: 1.5, focusDistance: 6, subjectFromFace: true)
        XCTAssertEqual(onBackground.backgroundBlur, 0, accuracy: 1e-12)
        XCTAssertGreaterThan(onBackground.subjectBlur, 0.01)
    }

    /// 얼굴 크기 → 거리: 50mm에서 얼굴 폭이 대각선의 10%면 약 1.85m
    func testSubjectDistanceFromFaceSize() {
        let d = DepthOfField.subjectDistance(faceWidthFraction: 0.1, focal35: 50)!
        XCTAssertEqual(d, 50 * 0.16 / (0.1 * 43.27), accuracy: 1e-9)
        XCTAssertEqual(d, 1.85, accuracy: 0.01)
        // 얼굴이 두 배 크면 거리는 절반
        XCTAssertEqual(DepthOfField.subjectDistance(faceWidthFraction: 0.2, focal35: 50)!, d / 2, accuracy: 1e-9)
        XCTAssertNil(DepthOfField.subjectDistance(faceWidthFraction: 0, focal35: 50))
        XCTAssertNil(DepthOfField.subjectDistance(faceWidthFraction: .nan, focal35: 50))
    }

    func testFocusDistanceFromLensPosition() {
        // 렌즈 위치 0 = 최소 초점 거리, 1 = 무한대
        XCTAssertEqual(DepthOfField.focusDistance(lensPosition: 0, minimumFocusMM: 200), 0.2, accuracy: 1e-9)
        XCTAssertEqual(DepthOfField.focusDistance(lensPosition: 1, minimumFocusMM: 200), DepthOfField.farDistance)
        XCTAssertEqual(DepthOfField.focusDistance(lensPosition: 0.5, minimumFocusMM: 200), 0.4, accuracy: 1e-9)
        XCTAssertEqual(DepthOfField.focusDistance(lensPosition: .nan, minimumFocusMM: nil), DepthOfField.farDistance)
    }

    /// 얼굴이 있으면 얼굴로, 없으면 초점 위치로 피사체 거리를 정하고, 수동 초점이면 그 위치가 초점 거리가 된다.
    func testPlanFromCaptureInputs() {
        let face = DepthOfField.plan(focal35: 50, fNumber: 2, faceWidthFraction: 0.1, lensPosition: 0.9,
                                     manualFocus: false, minimumFocusMM: 200)
        XCTAssertTrue(face.subjectFromFace)
        XCTAssertEqual(face.subjectDistance, 1.85, accuracy: 0.01)
        XCTAssertEqual(face.subjectBlur, 0, accuracy: 1e-12)

        let af = DepthOfField.plan(focal35: 50, fNumber: 2, faceWidthFraction: nil, lensPosition: 0.5,
                                   manualFocus: false, minimumFocusMM: 200)
        XCTAssertFalse(af.subjectFromFace)
        XCTAssertEqual(af.subjectDistance, 0.4, accuracy: 1e-9)
        XCTAssertEqual(af.subjectBlur, 0, accuracy: 1e-12)

        let manualFar = DepthOfField.plan(focal35: 50, fNumber: 2, faceWidthFraction: 0.1, lensPosition: 1,
                                          manualFocus: true, minimumFocusMM: 200)
        XCTAssertEqual(manualFar.focusDistance, DepthOfField.farDistance)
        XCTAssertGreaterThan(manualFar.subjectBlur, manualFar.backgroundBlur)   // 먼 곳에 맞추면 가까운 피사체가 더 흐리다

        let unknown = DepthOfField.plan(focal35: 50, fNumber: 2, faceWidthFraction: nil, lensPosition: nil,
                                        manualFocus: false, minimumFocusMM: nil)
        XCTAssertEqual(unknown.subjectDistance, DepthOfField.defaultSubjectDistance)
    }

    func testPlanIsCodableAndRadiiScaleWithImage() throws {
        let p = DepthOfField.plan(focal35: 85, fNumber: 2, subjectDistance: 2, focusDistance: nil, subjectFromFace: false)
        let back = try JSONDecoder().decode(DepthOfField.Plan.self, from: JSONEncoder().encode(p))
        XCTAssertEqual(back, p)
        let small = p.radii(diagonalPx: 1000), large = p.radii(diagonalPx: 5000)
        XCTAssertEqual(large.background / small.background, 5, accuracy: 1e-9)
        XCTAssertTrue(DepthOfField.describe(p).contains("배경 흐림"))
    }

    func testFarFocusIsEncodable() throws {
        let p = DepthOfField.plan(focal35: 28, fNumber: 2.8, subjectDistance: 3, focusDistance: DepthOfField.farDistance, subjectFromFace: false)
        XCTAssertNoThrow(try JSONEncoder().encode(p))
        XCTAssertTrue(DepthOfField.describe(p).contains("∞"))
    }
}

final class LensFilterTests: XCTestCase {
    func testPointsAndLines() {
        XCTAssertEqual(LensFilter.none.points, 0)
        for f in LensFilter.allCases where f != .none {
            XCTAssertEqual(f.lineAnglesDegrees.count * 2, f.points, f.rawValue)
            // 직선끼리 같은 간격(180° / 직선 수)
            let sorted = f.lineAnglesDegrees.sorted()
            let step = 180 / Double(sorted.count)
            for (a, b) in zip(sorted, sorted.dropFirst()) { XCTAssertEqual(b - a, step, accuracy: 1e-9) }
        }
    }

    func testCycleOrder() {
        XCTAssertEqual(LensFilter.none.next, .star4)
        XCTAssertEqual(LensFilter.star4.next, .star6)
        XCTAssertEqual(LensFilter.star6.next, .star8)
        XCTAssertEqual(LensFilter.star8.next, .none)
    }

    /// 예전 사진 기록에는 렌즈 필터·광원·심도 값이 없다. 그대로 읽히고 필터 없음으로 처리한다.
    func testOldSnapshotWithoutNewFieldsDecodes() throws {
        var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(Fixtures.snapshot())) as! [String: Any]
        for key in ["lensFilter", "sceneKelvin", "lensPosition", "manualFocus", "minimumFocusMM", "depthOfField",
                    "ndFilter", "stackedFrames", "frameShutter"] {
            json.removeValue(forKey: key)
        }
        let data = try JSONSerialization.data(withJSONObject: json)
        let snap = try JSONDecoder().decode(CaptureSnapshot.self, from: data)
        XCTAssertNil(snap.lensFilter)
        XCTAssertNil(snap.ndFilter)
        XCTAssertNil(snap.stackedFrames)
        XCTAssertEqual(FilterRecipe.compose(snapshot: snap, shortSidePx: 1000).starLineAngles, [])
    }
}
