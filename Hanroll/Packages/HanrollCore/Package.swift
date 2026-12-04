// swift-tools-version:5.9
import PackageDescription

// 플랫폼 독립 로직(노출 계산, 좌표 변환, 저장 트랜잭션, 프리셋, 상태 전이)을 담는 패키지.
// Foundation만 사용하므로 macOS/iOS뿐 아니라 Linux에서도 `swift test`로 검증할 수 있다.
let package = Package(
    name: "HanrollCore",
    platforms: [.iOS("16.4"), .macOS(.v13)],
    products: [
        .library(name: "HanrollCore", targets: ["HanrollCore"]),
    ],
    targets: [
        .target(
            name: "HanrollCore",
            resources: [.copy("Resources/Catalog.json")]
        ),
        .testTarget(
            name: "HanrollCoreTests",
            dependencies: ["HanrollCore"]
        ),
    ]
)
