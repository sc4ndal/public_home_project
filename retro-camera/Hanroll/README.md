# 한롤 (Hanroll)

36컷 롤 감성의 오리지널 레트로 필름 카메라 iOS 앱. 사양은 [`../ios카메라개발.md`](../ios카메라개발.md), 진행 상황은 [`PROGRESS.md`](PROGRESS.md)에 있습니다.

> **현재 상태**: GitHub Actions(macOS 러너)에서 시뮬레이터 빌드와 앱 테스트가 통과했고, 사용자가 아이폰(16 Pro)에 설치해 쓰며 보고한 문제를 고치고 있습니다(`PROGRESS.md`).
>
> **Mac이 없다면**: [`docs/INSTALL.md`](docs/INSTALL.md) — GitHub Actions로 빌드하고 무료 Apple ID로 아이폰에 설치하는 방법.

## 요구 사항

- Xcode 15 이상(iOS 16.4 SDK 포함), macOS 13 이상
- [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`)
- 외부 SDK·패키지 없음(Apple 프레임워크와 로컬 `HanrollCore` 패키지만 사용)

## 실행

```sh
cd retro-camera/Hanroll
xcodegen generate          # Hanroll.xcodeproj 생성
open Hanroll.xcodeproj
```

1. `Hanroll` 타깃 > Signing & Capabilities에서 팀을 고르고, 필요하면 `project.yml`의 번들 ID(`com.example.hanroll.app`)를 바꿉니다.
2. 시뮬레이터: 카메라 대신 움직이는 샘플 장면이 나옵니다(노출·필터·저장 흐름 확인용, 플래시 없음).
3. 실기기: 카메라 권한 → 촬영 → 앱 안 앨범 저장. 사진 앱에도 저장할지는 첫 실행 때 고릅니다(첫 저장 시 '사진 추가' 권한 요청). 앨범 화면 위쪽 "사진 앱에도 저장"에서 바꿀 수 있습니다. 앱 안 앨범은 백업에서 빠지므로 앱을 지우거나 기기를 바꾸면 되살릴 수 없습니다.

## 테스트

```sh
# 순수 로직(노출, 좌표, 메타데이터, 저장 트랜잭션 등) — macOS/Linux
cd Packages/HanrollCore && swift test

# 앱 통합 테스트(사진 처리, GPS 제거, 시뮬레이터 촬영→저장→재실행) — 시뮬레이터 필요
xcodebuild test -project Hanroll.xcodeproj -scheme Hanroll \
  -destination 'platform=iOS Simulator,name=iPhone 15'
```

## 구조

```
Hanroll/
├── App/
│   ├── Info.plist, Resources/PrivacyInfo.xcprivacy
│   └── Sources/
│       ├── App/         앱 진입점, AppModel(상태·흐름)
│       ├── Camera/      CameraService 프로토콜, AVFoundation 구현, 시뮬레이터 가짜 카메라, 방향 추정
│       ├── Processing/  Core Image 필터(톤→렌즈→필름), Vision 피사체 분리(심도), MTKView 프리뷰, 사진 처리·인코딩
│       ├── Photos/      사진 앱 add-only 저장
│       ├── Support/     햅틱·효과음
│       └── UI/          SwiftUI 화면
├── AppTests/            앱 통합 테스트(XCTest)
├── Packages/HanrollCore 플랫폼 독립 로직 + 단위 테스트, 프리셋 카탈로그 JSON
├── Presets.md           프리셋 범위·카탈로그·참고 자료·합성 규칙
├── tools/make_catalog.py 카탈로그 JSON과 Presets.md 표를 함께 만드는 스크립트
├── docs/DESIGN.md       설계 결정, 관찰된 사실 vs 구현 가정
└── project.yml          XcodeGen 정의
```

영상 모드는 만들지 않았습니다(사양상 별도 승인 필요).
