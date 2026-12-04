import XCTest
@testable import HanrollCore

final class RollCounterTests: XCTestCase {
    func test36CutsThenNewRoll() {
        var c = RollCounter()
        for i in 1...36 {
            let r = c.advance()
            XCTAssertEqual(r.roll, 1)
            XCTAssertEqual(r.cut, i)
        }
        XCTAssertEqual(c.roll, 2)
        XCTAssertEqual(c.nextCut, 1)
        XCTAssertEqual(c.advance().cut, 1)
        XCTAssertEqual(c.remainingInRoll, 35)
    }

    func testInitClampsBadValues() {
        let c = RollCounter(roll: 0, nextCut: 99)
        XCTAssertEqual(c.roll, 1)
        XCTAssertEqual(c.nextCut, 36)
    }
}

final class PhotosSaveStateTests: XCTestCase {
    func testHappyPath() throws {
        var s = PhotosSaveState.notRequested
        s = try PhotosSaveMachine.next(s, .userRequestedSave)
        XCTAssertEqual(s, .pending)
        XCTAssertTrue(PhotosSaveMachine.isAutoProcessable(s))
        s = try PhotosSaveMachine.next(s, .beginSaving)
        XCTAssertEqual(s, .saving)
        s = try PhotosSaveMachine.next(s, .succeeded(localIdentifier: "x"))
        XCTAssertEqual(s, .saved)
    }

    func testOnlyPendingIsAutoProcessable() {
        for state in PhotosSaveState.allCases {
            XCTAssertEqual(PhotosSaveMachine.isAutoProcessable(state), state == .pending, state.rawValue)
        }
    }

    func testFailuresAndRetries() throws {
        XCTAssertEqual(try PhotosSaveMachine.next(.saving, .failedRetryable), .retryableFailure)
        XCTAssertEqual(try PhotosSaveMachine.next(.saving, .failedPermissionDenied), .permissionDenied)
        XCTAssertEqual(try PhotosSaveMachine.next(.retryableFailure, .userRetry(permissionNowAuthorized: false)), .pending)
        XCTAssertEqual(try PhotosSaveMachine.next(.outcomeUnknown, .userRetry(permissionNowAuthorized: true)), .pending)
        XCTAssertEqual(try PhotosSaveMachine.next(.permissionDenied, .userRetry(permissionNowAuthorized: true)), .pending)
        // 권한이 아직 없으면 거부 상태 유지
        XCTAssertThrowsError(try PhotosSaveMachine.next(.permissionDenied, .userRetry(permissionNowAuthorized: false)))
        XCTAssertEqual(try PhotosSaveMachine.next(.saving, .appRelaunchedWhileSaving), .outcomeUnknown)
    }

    func testInvalidTransitionsAreRejected() {
        XCTAssertThrowsError(try PhotosSaveMachine.next(.saved, .beginSaving))
        XCTAssertThrowsError(try PhotosSaveMachine.next(.notRequested, .beginSaving))
        XCTAssertThrowsError(try PhotosSaveMachine.next(.pending, .succeeded(localIdentifier: "x")))
        XCTAssertThrowsError(try PhotosSaveMachine.next(.saved, .userRetry(permissionNowAuthorized: true)))
        XCTAssertThrowsError(try PhotosSaveMachine.next(.outcomeUnknown, .beginSaving)) // 자동 재시도 금지
    }
}

final class AlbumStoreTests: XCTestCase {
    var dir: URL!

    override func setUp() {
        dir = Fixtures.tempDir()
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: dir)
    }

    func commit(_ store: AlbumStore, photos: Bool = false, id: UUID = UUID()) throws -> PhotoRecord {
        try store.commit(id: id, imageData: Data("fake-image-\(id)".utf8), fileExtension: "heic", createdAt: Date(),
                         pixelWidth: 100, pixelHeight: 150, snapshot: Fixtures.snapshot(), requestPhotosSave: photos)
    }

    func testCommitConsumesCutAndPersists() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        let a = try commit(store)
        let b = try commit(store)
        XCTAssertEqual([a.roll, a.cut, b.roll, b.cut], [1, 1, 1, 2])
        XCTAssertEqual(store.counter, RollCounter(roll: 1, nextCut: 3))
        XCTAssertTrue(FileManager.default.fileExists(atPath: store.fileURL(for: a).path))

        let reopened = try AlbumStore(root: dir)
        let report = reopened.loadAndRecover()
        XCTAssertEqual(report, RecoveryReport())
        XCTAssertEqual(reopened.records.map(\.id), [a.id, b.id])
        XCTAssertEqual(reopened.counter, RollCounter(roll: 1, nextCut: 3))
        XCTAssertEqual(reopened.records[0].snapshot, Fixtures.snapshot())
    }

    func testRollAdvancesAfter36() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        for _ in 0..<36 { _ = try commit(store) }
        XCTAssertEqual(store.counter, RollCounter(roll: 2, nextCut: 1))
        let next = try commit(store)
        XCTAssertEqual([next.roll, next.cut], [2, 1])
    }

    func testFailedWriteDoesNotConsumeCut() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        _ = try commit(store)
        // records 폴더를 파일로 바꿔 기록 쓰기를 실패시킨다
        try FileManager.default.removeItem(at: store.recordsDir)
        try Data().write(to: store.recordsDir)
        XCTAssertThrowsError(try commit(store))
        XCTAssertEqual(store.counter, RollCounter(roll: 1, nextCut: 2))
        // 실패한 컷의 사진 파일은 남지 않는다
        let photos = try FileManager.default.contentsOfDirectory(atPath: store.photosDir.path)
        XCTAssertEqual(photos.count, 1)
    }

    /// 각 저장 단계에서 강제 종료 → 재실행 복구. 컷은 정확히 0번 또는 1번 소모돼야 한다.
    func testCrashAtEveryStageRecoversWithoutLossOrDuplication() throws {
        let expectations: [CommitStage: (records: Int, nextCut: Int)] = [
            .afterStagingImage: (1, 2),  // 확정 전: 버림, 컷 소모 없음
            .afterJournal: (2, 3),       // 저널 있음: 마저 확정
            .afterMove: (2, 3),          // 파일 확정됨: 기록 마저 씀
            .afterRecord: (2, 3),        // 이미 확정: 저널만 정리
        ]
        for stage in CommitStage.allCases {
            let root = dir.appendingPathComponent(stage.rawValue)
            let store = try AlbumStore(root: root)
            store.loadAndRecover()
            _ = try commit(store)
            store.faultInjection = { s in if s == stage { throw SimulatedCrash(stage: s) } }
            XCTAssertThrowsError(try commit(store))

            // "재실행"
            let relaunched = try AlbumStore(root: root)
            let report = relaunched.loadAndRecover()
            let exp = expectations[stage]!
            XCTAssertEqual(relaunched.records.count, exp.records, stage.rawValue)
            XCTAssertEqual(relaunched.counter.nextCut, exp.nextCut, stage.rawValue)
            XCTAssertFalse(report.hasIssues, stage.rawValue)
            XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: relaunched.stagingDir.path), [], stage.rawValue)
            // 기록된 사진은 모두 파일이 있다
            for r in relaunched.records {
                XCTAssertTrue(FileManager.default.fileExists(atPath: relaunched.fileURL(for: r).path), stage.rawValue)
            }
            // 두 번째 복구는 아무것도 바꾸지 않는다(멱등)
            let again = try AlbumStore(root: root)
            XCTAssertEqual(again.loadAndRecover(), RecoveryReport(), stage.rawValue)
            XCTAssertEqual(again.records.count, exp.records, stage.rawValue)
            // 컷 번호 중복 없음
            let cuts = again.records.map { "\($0.roll)-\($0.cut)" }
            XCTAssertEqual(Set(cuts).count, cuts.count, stage.rawValue)
        }
    }

    func testMismatchDetection() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        let a = try commit(store)
        // 메타데이터만 있음(파일 삭제)
        try FileManager.default.removeItem(at: store.fileURL(for: a))
        // 파일만 있음(기록·저널 없음)
        try Data("stray".utf8).write(to: store.photosDir.appendingPathComponent("stray.heic"))
        // 깨진 기록
        try Data("{not json".utf8).write(to: store.recordsDir.appendingPathComponent("broken.json"))

        let relaunched = try AlbumStore(root: dir)
        let report = relaunched.loadAndRecover()
        XCTAssertEqual(report.missingFiles, [a.id])
        XCTAssertEqual(report.movedToOrphans, 2)
        XCTAssertTrue(report.hasIssues)
        XCTAssertTrue(relaunched.isFileMissing(a.id))
        // 사용자 데이터는 지우지 않고 orphans에 보관
        let orphans = try FileManager.default.contentsOfDirectory(atPath: relaunched.orphansDir.path)
        XCTAssertTrue(orphans.contains("stray.heic"))
    }

    func testPhotosStatePersistsAndSavingBecomesOutcomeUnknownOnRelaunch() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        let a = try commit(store, photos: true)
        let b = try commit(store, photos: true)
        let c = try commit(store, photos: false)
        XCTAssertEqual(store.pendingPhotosSaves.map(\.id), [a.id, b.id])
        XCTAssertEqual(c.photosState, .notRequested)

        try store.applyPhotosEvent(.beginSaving, to: a.id)
        let saved = try store.applyPhotosEvent(.succeeded(localIdentifier: "LOCAL-1"), to: a.id)
        XCTAssertEqual(saved.photosState, .saved)
        XCTAssertEqual(saved.photosLocalIdentifier, "LOCAL-1")
        try store.applyPhotosEvent(.beginSaving, to: b.id)
        // b 저장 중 강제 종료

        let relaunched = try AlbumStore(root: dir)
        let report = relaunched.loadAndRecover()
        XCTAssertEqual(report.outcomeUnknown, 1)
        XCTAssertEqual(relaunched.record(id: a.id)?.photosState, .saved)
        XCTAssertEqual(relaunched.record(id: a.id)?.photosLocalIdentifier, "LOCAL-1")
        XCTAssertEqual(relaunched.record(id: b.id)?.photosState, .outcomeUnknown)
        // outcomeUnknown은 자동 처리 대상이 아니다(중복 방지)
        XCTAssertEqual(relaunched.pendingPhotosSaves, [])
        // Photos 실패는 컷 수에 영향 없음
        XCTAssertEqual(relaunched.counter.nextCut, 4)
        // 사용자가 다시 저장을 고른 경우에만 pending
        try relaunched.applyPhotosEvent(.userRetry(permissionNowAuthorized: true), to: b.id)
        XCTAssertEqual(relaunched.pendingPhotosSaves.map(\.id), [b.id])
    }

    func testPhotosFailureDoesNotTouchAlbum() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        let a = try commit(store, photos: true)
        try store.applyPhotosEvent(.beginSaving, to: a.id)
        try store.applyPhotosEvent(.failedPermissionDenied, to: a.id)
        XCTAssertEqual(store.records.count, 1)
        XCTAssertEqual(store.counter.nextCut, 2)
        XCTAssertTrue(FileManager.default.fileExists(atPath: store.fileURL(for: a).path))
        XCTAssertThrowsError(try store.applyPhotosEvent(.beginSaving, to: a.id))
        XCTAssertThrowsError(try store.applyPhotosEvent(.beginSaving, to: UUID()))
    }

    func testDebugNewRoll() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        _ = try commit(store)
        try store.startNewRollForDebug()
        XCTAssertEqual(store.counter, RollCounter(roll: 2, nextCut: 1))
        let r = try commit(store)
        XCTAssertEqual([r.roll, r.cut], [2, 1])
        let reopened = try AlbumStore(root: dir)
        reopened.loadAndRecover()
        XCTAssertEqual(reopened.counter, RollCounter(roll: 2, nextCut: 2))
    }

    func testStoredMetadataHasNoLocation() throws {
        let store = try AlbumStore(root: dir)
        store.loadAndRecover()
        let a = try commit(store)
        let json = try String(contentsOf: store.recordsDir.appendingPathComponent("\(a.id.uuidString).json"), encoding: .utf8)
        for key in ["GPS", "Latitude", "Longitude", "location"] {
            XCTAssertFalse(json.contains(key), key)
        }
    }
}
