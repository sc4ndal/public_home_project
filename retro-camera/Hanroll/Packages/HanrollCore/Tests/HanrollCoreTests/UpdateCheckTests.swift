import Foundation
import XCTest
@testable import HanrollCore

final class UpdateCheckTests: XCTestCase {
    private func source(_ versions: [(String, String?)], bundle: String = UpdateCheck.bundleIdentifier) -> Data {
        let list = versions.map { v, b -> [String: Any] in
            var d: [String: Any] = ["version": v, "date": "2026-12-21",
                                    "downloadURL": "https://example.com/\(v)/Hanroll.ipa", "size": 1]
            if let b { d["buildVersion"] = b }
            return d
        }
        let json: [String: Any] = ["name": "한롤", "apps": [["name": "한롤", "bundleIdentifier": bundle, "versions": list]]]
        return try! JSONSerialization.data(withJSONObject: json)
    }

    func testVersionComparison() {
        XCTAssertLessThan(AppVersion("0.3.1")!, AppVersion("0.3.2")!)
        XCTAssertLessThan(AppVersion("0.9.9")!, AppVersion("0.10.0")!)
        XCTAssertEqual(AppVersion("0.3")!, AppVersion("0.3.0")!)
        XCTAssertLessThan(AppVersion("0.3")!, AppVersion("0.3.1")!)
        XCTAssertNil(AppVersion("0.3.1-beta"))
        XCTAssertNil(AppVersion(""))
    }

    func testPicksHighestVersionWhateverTheOrder() {
        let data = source([("0.3.0", "20"), ("0.10.0", nil), ("0.3.1", "26")])
        XCTAssertEqual(UpdateCheck.latest(fromSource: data)?.version, "0.10.0")
        XCTAssertEqual(UpdateCheck.latest(fromSource: data)?.downloadURL?.absoluteString,
                       "https://example.com/0.10.0/Hanroll.ipa")
    }

    func testSameVersionUsesBuildOnlyWhenBothKnown() {
        let u = AvailableUpdate(version: "0.3.1", build: "30")
        XCTAssertTrue(UpdateCheck.isNewer(u, thanVersion: "0.3.1", build: "26"))
        XCTAssertFalse(UpdateCheck.isNewer(u, thanVersion: "0.3.1", build: "30"))
        XCTAssertFalse(UpdateCheck.isNewer(AvailableUpdate(version: "0.3.1"), thanVersion: "0.3.1", build: "26"))
        XCTAssertFalse(UpdateCheck.isNewer(u, thanVersion: "0.3.2", build: "1"))
        XCTAssertTrue(UpdateCheck.isNewer(AvailableUpdate(version: "0.3.2"), thanVersion: "0.3.1", build: "99"))
    }

    func testAnnouncesOncePerVersion() {
        let data = source([("0.3.2", "31"), ("0.3.1", "26")])
        let u = UpdateCheck.updateToAnnounce(sourceData: data, installedVersion: "0.3.1", installedBuild: "26", alreadyAnnounced: nil)
        XCTAssertEqual(u?.key, "0.3.2(31)")
        XCTAssertNil(UpdateCheck.updateToAnnounce(sourceData: data, installedVersion: "0.3.1", installedBuild: "26", alreadyAnnounced: "0.3.2(31)"))
        XCTAssertNil(UpdateCheck.updateToAnnounce(sourceData: data, installedVersion: "0.3.2", installedBuild: "31", alreadyAnnounced: nil))
    }

    func testBadOrForeignSourceGivesNothing() {
        XCTAssertNil(UpdateCheck.latest(fromSource: Data("not json".utf8)))
        XCTAssertNil(UpdateCheck.latest(fromSource: Data("{\"apps\": []}".utf8)))
        // 한롤이 아닌 앱이 여러 개면 고르지 않는다
        let json = #"{"apps":[{"bundleIdentifier":"a","versions":[{"version":"9.0"}]},{"bundleIdentifier":"b","versions":[{"version":"9.1"}]}]}"#
        XCTAssertNil(UpdateCheck.latest(fromSource: Data(json.utf8)))
        // 앱이 하나뿐이면 번들 ID가 달라도 그 앱으로 본다
        XCTAssertEqual(UpdateCheck.latest(fromSource: source([("0.4.0", nil)], bundle: "other"))?.version, "0.4.0")
    }

    func testLegacySourceFormat() {
        let json = #"{"apps":[{"bundleIdentifier":"com.example.hanroll.app","version":"0.5.0","downloadURL":"https://example.com/a.ipa"}]}"#
        XCTAssertEqual(UpdateCheck.latest(fromSource: Data(json.utf8))?.version, "0.5.0")
    }

    func testRealGeneratedSourceShape() {
        // tools/make_sidestore_source.py 출력과 같은 모양(추가 키는 무시)
        let json = #"""
        {"name":"한롤","identifier":"io.github.sc4ndal.hanroll","apps":[{"name":"한롤","bundleIdentifier":"com.example.hanroll.app",
        "versions":[{"version":"0.3.1","date":"2026-12-12","localizedDescription":"x","downloadURL":"https://github.com/x/Hanroll.ipa","size":1458988,"minOSVersion":"16.4"}],
        "appPermissions":{"entitlements":[],"privacy":{}},"version":"0.3.1","size":1458988}],"news":[]}
        """#
        XCTAssertEqual(UpdateCheck.latest(fromSource: Data(json.utf8))?.version, "0.3.1")
    }

    func testCheckInterval() {
        let t = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertTrue(UpdateCheck.shouldCheck(now: t, lastCheck: nil))
        XCTAssertFalse(UpdateCheck.shouldCheck(now: t.addingTimeInterval(3600), lastCheck: t))
        XCTAssertTrue(UpdateCheck.shouldCheck(now: t.addingTimeInterval(6 * 3600), lastCheck: t))
        XCTAssertTrue(UpdateCheck.shouldCheck(now: t.addingTimeInterval(-60), lastCheck: t))
    }
}
