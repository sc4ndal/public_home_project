import Foundation

/// 점으로 나뉜 버전("0.3.1"). 빠진 자리는 0으로 본다("0.3" == "0.3.0").
public struct AppVersion: Comparable, CustomStringConvertible {
    public let parts: [Int]

    public init?(_ text: String) {
        let pieces = text.trimmingCharacters(in: .whitespaces).split(separator: ".", omittingEmptySubsequences: false)
        let numbers = pieces.map { Int($0) }
        guard !numbers.isEmpty, !numbers.contains(where: { $0 == nil || $0! < 0 }) else { return nil }
        parts = numbers.map { $0! }
    }

    public var description: String { parts.map(String.init).joined(separator: ".") }

    private func padded(_ n: Int) -> [Int] { parts + Array(repeating: 0, count: max(0, n - parts.count)) }

    public static func == (a: AppVersion, b: AppVersion) -> Bool {
        let n = max(a.parts.count, b.parts.count)
        return a.padded(n) == b.padded(n)
    }

    public static func < (a: AppVersion, b: AppVersion) -> Bool {
        let n = max(a.parts.count, b.parts.count)
        return a.padded(n).lexicographicallyPrecedes(b.padded(n))
    }
}

/// SideStore 소스에 올라온 최신 버전
public struct AvailableUpdate: Equatable {
    public var version: String
    public var build: String?
    public var date: String?
    public var downloadURL: URL?

    public init(version: String, build: String? = nil, date: String? = nil, downloadURL: URL? = nil) {
        self.version = version
        self.build = build
        self.date = date
        self.downloadURL = downloadURL
    }

    /// 같은 버전을 두 번 알리지 않기 위한 키
    public var key: String { build.map { "\(version)(\($0))" } ?? version }
}

/// 앱 안 새 버전 알림. 한롤 사이트의 SideStore 소스(tools/make_sidestore_source.py가 만듦)를 읽는다.
public enum UpdateCheck {
    public static let sourceURL = URL(string: "https://sc4ndal.github.io/public_home_project/hanroll/source.json")!
    /// 릴리스 목록 페이지(SideStore를 열 수 없을 때)
    public static let releasesURL = URL(string: "https://github.com/sc4ndal/public_home_project/releases/latest")!
    /// 소스에 적힌 원래 번들 ID. SideStore는 설치할 때 번들 ID를 바꿀 수 있어 기기의 값과 비교하지 않는다.
    public static let bundleIdentifier = "com.example.hanroll.app"
    /// 확인 간격(포그라운드로 돌아올 때마다 받지 않도록)
    public static let minimumInterval: TimeInterval = 6 * 3600

    private struct Source: Decodable {
        struct App: Decodable {
            var bundleIdentifier: String?
            var versions: [Version]?
            // 예전 형식
            var version: String?
            var downloadURL: String?
        }
        struct Version: Decodable {
            var version: String
            var buildVersion: String?
            var date: String?
            var downloadURL: String?
        }
        var apps: [App]
    }

    /// 소스 JSON에서 한롤의 최신 버전을 고른다. 한롤이 없거나 형식이 틀리면 nil.
    public static func latest(fromSource data: Data, bundleIdentifier: String = UpdateCheck.bundleIdentifier) -> AvailableUpdate? {
        guard let source = try? JSONDecoder().decode(Source.self, from: data) else { return nil }
        guard let app = source.apps.first(where: { $0.bundleIdentifier == bundleIdentifier })
                ?? (source.apps.count == 1 ? source.apps.first : nil) else { return nil }
        let candidates: [AvailableUpdate] = (app.versions ?? []).compactMap { v in
            guard AppVersion(v.version) != nil else { return nil }
            return AvailableUpdate(version: v.version, build: v.buildVersion, date: v.date,
                                   downloadURL: v.downloadURL.flatMap(URL.init(string:)))
        }
        if let best = candidates.max(by: { isNewer($1, thanVersion: $0.version, build: $0.build) }) {
            return best
        }
        if let v = app.version, AppVersion(v) != nil {
            return AvailableUpdate(version: v, downloadURL: app.downloadURL.flatMap(URL.init(string:)))
        }
        return nil
    }

    /// update가 설치된 버전보다 새것인가. 버전이 같으면 양쪽 빌드 번호가 모두 숫자일 때만 비교한다.
    public static func isNewer(_ update: AvailableUpdate, thanVersion installed: String, build installedBuild: String?) -> Bool {
        guard let new = AppVersion(update.version), let old = AppVersion(installed) else { return false }
        if new != old { return new > old }
        guard let nb = update.build.flatMap({ Int($0) }), let ob = installedBuild.flatMap({ Int($0) }) else { return false }
        return nb > ob
    }

    /// 마지막 확인 뒤 충분히 지났는가
    public static func shouldCheck(now: Date, lastCheck: Date?) -> Bool {
        guard let lastCheck else { return true }
        // 시계를 되돌린 경우에도 다시 확인한다
        return now.timeIntervalSince(lastCheck) >= minimumInterval || now < lastCheck
    }

    /// 알림을 띄울지: 새 버전이고, 이 버전을 아직 알리지 않았을 때
    public static func updateToAnnounce(sourceData: Data, installedVersion: String, installedBuild: String?,
                                        alreadyAnnounced: String?) -> AvailableUpdate? {
        guard let update = latest(fromSource: sourceData),
              isNewer(update, thanVersion: installedVersion, build: installedBuild),
              update.key != alreadyAnnounced else { return nil }
        return update
    }
}
