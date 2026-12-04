import Foundation

/// 앱 내부 앨범의 사진 한 장.
public struct PhotoRecord: Codable, Equatable, Identifiable {
    public var id: UUID
    public var roll: Int
    public var cut: Int
    public var fileName: String
    public var createdAt: Date
    public var pixelWidth: Int
    public var pixelHeight: Int
    public var snapshot: CaptureSnapshot
    public var photosState: PhotosSaveState
    public var photosLocalIdentifier: String?

    public init(id: UUID, roll: Int, cut: Int, fileName: String, createdAt: Date, pixelWidth: Int, pixelHeight: Int,
                snapshot: CaptureSnapshot, photosState: PhotosSaveState, photosLocalIdentifier: String? = nil) {
        self.id = id
        self.roll = roll
        self.cut = cut
        self.fileName = fileName
        self.createdAt = createdAt
        self.pixelWidth = pixelWidth
        self.pixelHeight = pixelHeight
        self.snapshot = snapshot
        self.photosState = photosState
        self.photosLocalIdentifier = photosLocalIdentifier
    }
}

/// 저장 중 확정 전 단계에 남기는 기록. 강제 종료 후 복구에 쓴다.
struct CommitJournal: Codable {
    var id: UUID
    var fileName: String
    var createdAt: Date
    var pixelWidth: Int
    var pixelHeight: Int
    var snapshot: CaptureSnapshot
    var photosState: PhotosSaveState
}

public enum CommitStage: String, CaseIterable {
    case afterStagingImage, afterJournal, afterMove, afterRecord
}

public struct SimulatedCrash: Error {
    public let stage: CommitStage
    public init(stage: CommitStage) { self.stage = stage }
}

public enum AlbumStoreError: Error, Equatable {
    case recordNotFound
    case writeFailed(String)
}

public struct RecoveryReport: Equatable {
    /// 사진 파일은 확정됐지만 기록이 없던 컷을 마저 확정한 수
    public var completedCommits = 0
    /// 확정 전에 중단된 임시 파일을 지운 수 (컷 소모 없음)
    public var discardedStaging = 0
    /// 기록 없는 사진 파일/깨진 기록을 orphans 폴더로 옮긴 수
    public var movedToOrphans = 0
    /// 기록은 있지만 사진 파일이 없는 항목 id
    public var missingFiles: [UUID] = []
    /// 저장 중 종료돼 결과를 알 수 없게 된 Photos 저장 수
    public var outcomeUnknown = 0

    public var hasIssues: Bool { movedToOrphans > 0 || !missingFiles.isEmpty }
}

/// 앱 전용 저장소의 파일과 메타데이터로 앨범을 관리한다. Photos 권한이 필요 없다.
///
/// 저장 순서(각 단계 뒤 강제 종료돼도 복구 가능):
/// 1. `staging/<id>.<ext>` 에 사진을 원자적으로 쓴다
/// 2. `staging/<id>.json` 에 저널(촬영 설정)을 원자적으로 쓴다
/// 3. 사진을 `photos/` 로 원자적 이동(같은 파일시스템 rename)
/// 4. `records/<id>.json` 에 롤·컷이 포함된 기록을 원자적으로 쓴다 ← 이 순간 컷이 소모된다
/// 5. 저널을 지운다
///
/// 롤 카운터는 따로 저장하지 않고 확정된 기록에서 계산하므로, 기록과 카운터가 어긋날 수 없다.
public final class AlbumStore {
    public let root: URL
    let photosDir: URL
    let stagingDir: URL
    let recordsDir: URL
    let orphansDir: URL
    let settingsURL: URL
    private let fm = FileManager.default
    private let lock = NSLock()
    private var recordsByID: [UUID: PhotoRecord] = [:]
    private var minimumRoll = 1
    private var missing = Set<UUID>()

    /// 테스트용: 지정 단계에서 에러를 던져 강제 종료를 흉내 낸다.
    public var faultInjection: ((CommitStage) throws -> Void)?

    private let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys]
        return e
    }()
    private let decoder = JSONDecoder()

    private struct StoreSettings: Codable { var minimumRoll: Int }

    public init(root: URL) throws {
        self.root = root
        photosDir = root.appendingPathComponent("photos", isDirectory: true)
        stagingDir = root.appendingPathComponent("staging", isDirectory: true)
        recordsDir = root.appendingPathComponent("records", isDirectory: true)
        orphansDir = root.appendingPathComponent("orphans", isDirectory: true)
        settingsURL = root.appendingPathComponent("store-settings.json")
        for dir in [photosDir, stagingDir, recordsDir, orphansDir] {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        if let data = try? Data(contentsOf: settingsURL),
           let s = try? decoder.decode(StoreSettings.self, from: data) {
            minimumRoll = max(1, s.minimumRoll)
        }
    }

    // MARK: 조회

    public var records: [PhotoRecord] {
        lock.lock(); defer { lock.unlock() }
        return sortedRecords()
    }

    public var counter: RollCounter {
        lock.lock(); defer { lock.unlock() }
        return currentCounter()
    }

    public func record(id: UUID) -> PhotoRecord? {
        lock.lock(); defer { lock.unlock() }
        return recordsByID[id]
    }

    public func fileURL(for record: PhotoRecord) -> URL {
        photosDir.appendingPathComponent(record.fileName)
    }

    public func isFileMissing(_ id: UUID) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return missing.contains(id)
    }

    private func sortedRecords() -> [PhotoRecord] {
        recordsByID.values.sorted { ($0.roll, $0.cut, $0.createdAt) < ($1.roll, $1.cut, $1.createdAt) }
    }

    private func currentCounter() -> RollCounter {
        guard let last = sortedRecords().last else { return RollCounter(roll: minimumRoll, nextCut: 1) }
        var c = RollCounter(roll: last.roll, nextCut: last.cut)
        _ = c.advance()
        if c.roll < minimumRoll { return RollCounter(roll: minimumRoll, nextCut: 1) }
        return c
    }

    // MARK: 실행 시 복구

    /// 앱 실행 직후 한 번 호출한다. 기록을 읽고 중단된 저장을 정리한다.
    @discardableResult
    public func loadAndRecover() -> RecoveryReport {
        lock.lock(); defer { lock.unlock() }
        var report = RecoveryReport()
        recordsByID = [:]
        missing = []

        // 1) 확정된 기록 읽기 (깨진 기록은 orphans로)
        for url in listFiles(recordsDir) where url.pathExtension == "json" {
            if let data = try? Data(contentsOf: url), var rec = try? decoder.decode(PhotoRecord.self, from: data) {
                if rec.photosState == .saving {
                    // Photos 저장 도중 종료: 결과를 알 수 없음. 자동 재시도하지 않는다.
                    rec.photosState = .outcomeUnknown
                    if (try? writeRecord(rec)) != nil { report.outcomeUnknown += 1 }
                }
                recordsByID[rec.id] = rec
            } else {
                moveToOrphans(url)
                report.movedToOrphans += 1
            }
        }

        // 2) 저널 처리
        for journalURL in listFiles(stagingDir) where journalURL.pathExtension == "json" {
            guard let data = try? Data(contentsOf: journalURL),
                  let j = try? decoder.decode(CommitJournal.self, from: data) else {
                try? fm.removeItem(at: journalURL)
                continue
            }
            let staged = stagingDir.appendingPathComponent(j.fileName)
            let final = photosDir.appendingPathComponent(j.fileName)
            if recordsByID[j.id] != nil {
                // 4단계까지 끝남: 저널만 정리
                try? fm.removeItem(at: journalURL)
                try? fm.removeItem(at: staged)
                continue
            }
            if !fm.fileExists(atPath: final.path), fm.fileExists(atPath: staged.path) {
                // 2단계 뒤 중단: 이동부터 마저 한다
                try? fm.moveItem(at: staged, to: final)
            }
            if fm.fileExists(atPath: final.path) {
                let c = currentCounter()
                let rec = PhotoRecord(id: j.id, roll: c.roll, cut: c.nextCut, fileName: j.fileName,
                                      createdAt: j.createdAt, pixelWidth: j.pixelWidth, pixelHeight: j.pixelHeight,
                                      snapshot: j.snapshot, photosState: j.photosState)
                if (try? writeRecord(rec)) != nil {
                    recordsByID[rec.id] = rec
                    report.completedCommits += 1
                    try? fm.removeItem(at: journalURL)
                }
            } else {
                try? fm.removeItem(at: journalURL)
                report.discardedStaging += 1
            }
        }

        // 3) 저널 없는 임시 사진: 확정 전 중단 → 삭제(컷 소모 없음)
        for url in listFiles(stagingDir) where url.pathExtension != "json" {
            try? fm.removeItem(at: url)
            report.discardedStaging += 1
        }

        // 4) 기록 없는 사진 파일 → orphans (사용자 데이터이므로 지우지 않는다)
        let known = Set(recordsByID.values.map { $0.fileName })
        for url in listFiles(photosDir) where !known.contains(url.lastPathComponent) {
            moveToOrphans(url)
            report.movedToOrphans += 1
        }

        // 5) 기록은 있는데 파일이 없는 항목
        for rec in recordsByID.values where !fm.fileExists(atPath: photosDir.appendingPathComponent(rec.fileName).path) {
            missing.insert(rec.id)
            report.missingFiles.append(rec.id)
        }
        report.missingFiles.sort { $0.uuidString < $1.uuidString }
        return report
    }

    // MARK: 저장

    /// 사진을 앱 내부 앨범에 확정한다. 성공해야만 컷이 소모된다.
    public func commit(id: UUID = UUID(), imageData: Data, fileExtension: String, createdAt: Date,
                       pixelWidth: Int, pixelHeight: Int, snapshot: CaptureSnapshot,
                       requestPhotosSave: Bool) throws -> PhotoRecord {
        lock.lock(); defer { lock.unlock() }
        let fileName = "\(id.uuidString).\(fileExtension)"
        let staged = stagingDir.appendingPathComponent(fileName)
        let journalURL = stagingDir.appendingPathComponent("\(id.uuidString).json")
        let final = photosDir.appendingPathComponent(fileName)
        let photosState: PhotosSaveState = requestPhotosSave ? .pending : .notRequested

        do {
            try imageData.write(to: staged, options: .atomic)
        } catch {
            throw AlbumStoreError.writeFailed("사진 임시 파일을 쓰지 못했어요: \(error.localizedDescription)")
        }
        try faultInjection?(.afterStagingImage)

        let journal = CommitJournal(id: id, fileName: fileName, createdAt: createdAt, pixelWidth: pixelWidth,
                                    pixelHeight: pixelHeight, snapshot: snapshot, photosState: photosState)
        do {
            try encoder.encode(journal).write(to: journalURL, options: .atomic)
        } catch {
            try? fm.removeItem(at: staged)
            throw AlbumStoreError.writeFailed("저장 기록을 쓰지 못했어요: \(error.localizedDescription)")
        }
        try faultInjection?(.afterJournal)

        do {
            try fm.moveItem(at: staged, to: final)
        } catch {
            try? fm.removeItem(at: staged)
            try? fm.removeItem(at: journalURL)
            throw AlbumStoreError.writeFailed("사진 파일을 확정하지 못했어요: \(error.localizedDescription)")
        }
        try faultInjection?(.afterMove)

        let c = currentCounter()
        let rec = PhotoRecord(id: id, roll: c.roll, cut: c.nextCut, fileName: fileName, createdAt: createdAt,
                              pixelWidth: pixelWidth, pixelHeight: pixelHeight, snapshot: snapshot,
                              photosState: photosState)
        do {
            try writeRecord(rec)
        } catch {
            // 기록을 못 썼으면 컷을 소모하지 않는다. 사진 파일도 되돌린다.
            try? fm.removeItem(at: final)
            try? fm.removeItem(at: journalURL)
            throw AlbumStoreError.writeFailed("앨범 기록을 쓰지 못했어요: \(error.localizedDescription)")
        }
        recordsByID[id] = rec
        try faultInjection?(.afterRecord)
        try? fm.removeItem(at: journalURL)
        return rec
    }

    /// Photos 저장 상태를 전이하고 영속 저장한다. 상태와 localIdentifier는 한 파일에 원자적으로 함께 기록된다.
    @discardableResult
    public func applyPhotosEvent(_ event: PhotosSaveEvent, to id: UUID) throws -> PhotoRecord {
        lock.lock(); defer { lock.unlock() }
        guard var rec = recordsByID[id] else { throw AlbumStoreError.recordNotFound }
        rec.photosState = try PhotosSaveMachine.next(rec.photosState, event)
        if case .succeeded(let localID) = event { rec.photosLocalIdentifier = localID }
        try writeRecord(rec)
        recordsByID[id] = rec
        return rec
    }

    /// 자동 처리 대상(pending) 목록
    public var pendingPhotosSaves: [PhotoRecord] {
        lock.lock(); defer { lock.unlock() }
        return sortedRecords().filter { PhotosSaveMachine.isAutoProcessable($0.photosState) }
    }

    /// 개발용: 다음 컷부터 새 롤로 시작한다. 앱에서는 #if DEBUG 화면에서만 호출한다.
    public func startNewRollForDebug() throws {
        lock.lock(); defer { lock.unlock() }
        let c = currentCounter()
        let next = c.nextCut == 1 ? c.roll : c.roll + 1
        try encoder.encode(StoreSettings(minimumRoll: next)).write(to: settingsURL, options: .atomic)
        minimumRoll = next
    }

    // MARK: 내부

    private func writeRecord(_ rec: PhotoRecord) throws {
        let url = recordsDir.appendingPathComponent("\(rec.id.uuidString).json")
        try encoder.encode(rec).write(to: url, options: .atomic)
    }

    private func listFiles(_ dir: URL) -> [URL] {
        let names = (try? fm.contentsOfDirectory(atPath: dir.path)) ?? []
        return names.filter { !$0.hasPrefix(".") }.sorted().map { dir.appendingPathComponent($0) }
    }

    private func moveToOrphans(_ url: URL) {
        var dest = orphansDir.appendingPathComponent(url.lastPathComponent)
        if fm.fileExists(atPath: dest.path) {
            dest = orphansDir.appendingPathComponent("\(UUID().uuidString)-\(url.lastPathComponent)")
        }
        try? fm.moveItem(at: url, to: dest)
    }
}
