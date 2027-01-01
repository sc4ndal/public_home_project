import Foundation

/// 앱 안 앨범(사진·촬영 기록)을 iCloud·기기 백업에서 뺀다.
///
/// 폴더에 표시하면 안의 파일도 함께 빠진다(Apple "Optimizing Your App's Data for iCloud Backup"). 앨범 파일은 계속
/// 새로 쓰이고 바뀌지만 폴더 자체는 그대로라 표시가 남는다. 그래도 켤 때마다 다시 표시한다.
/// Apple은 이 표시를 시스템에 주는 안내라고 설명하므로, 백업에 절대 들어가지 않는다고 약속하지는 않는다.
enum BackupExclusion {
    static func apply(to directory: URL) throws {
        var url = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try url.setResourceValues(values)
    }

    static func isApplied(to directory: URL) -> Bool {
        var url = directory
        url.removeAllCachedResourceValues()
        return (try? url.resourceValues(forKeys: [.isExcludedFromBackupKey]))?.isExcludedFromBackup == true
    }
}
