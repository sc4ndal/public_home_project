# 한롤(Hanroll) 진행 상황

`../ios카메라개발.md` 지시에 따라 만드는 오리지널 레트로 필름 카메라 iOS 앱. 대상 폴더(`SubP/retro-camera/`)에 기존 파일이 있어 새 하위 폴더 `Hanroll/`에서 작업한다.

## 상태: 작업 중 (빌드 미검증)

- 이 환경은 Linux이고 Xcode/`xcodebuild`가 없다. iOS 앱(`App/`) 빌드·테스트는 실행하지 못했다(`빌드 미검증`).
- `HanrollCore` 패키지는 Linux용 Swift 5.10.1로 빌드하고 단위 테스트를 실행했다(아래 결과). iOS/macOS에서의 실행은 아직 확인하지 않았다.

## 완료

- `Presets.md`: 프리셋 허용 범위, 시작 카탈로그(바디 3·렌즈 4·필름 8), 합성 규칙, 프리뷰/결과 차이
- `Packages/HanrollCore` (Foundation만 사용)
  - 프리셋·카탈로그 JSON·검증, 단조 톤 커브, 3D LUT 생성
  - 노출 계산(Auto/Av(가상)/Tv/M, 기기 범위 제한, 한계 표시, 가상 조리개 밝기 계수, 노출계, 손떨림 경고)
  - 화면 비율 크롭, 터치 좌표 ↔ 관심 지점 변환(AspectFill·회전·미러링), 렌즈 mm → 줌 환산, 사진 크기 정책
  - 기기 방향 추정, EXIF 방향, GPS 등 위치 메타데이터 제거
  - 필터 레시피 합성(결정적 시드), 촬영 설정 스냅샷
  - 앱 내부 앨범 저장 트랜잭션(단계별 강제 종료 복구), 36컷 롤 카운터, Photos 저장 상태 머신
  - 단위 테스트: 카탈로그·문서 일치, 레시피 결정성, 노출 변환(비유한 값 포함), 기기 지원 매트릭스, 좌표 변환, 방향, GPS 제거, 롤 카운터, 저장 단계별 중단 복구, Photos 상태 전이·재시작 복구
- (여기부터 iOS 전용, 빌드 미검증) `App/Sources/Camera/CameraService.swift`: 카메라 서비스 프로토콜과 타입
- `App/Sources/Camera/AVCameraService.swift`: AVFoundation 실기기 구현(세션, 프리뷰 출력, 사진 촬영, 노출·초점·줌, 중단 처리)

## 미완료(다음 작업)

1. 시뮬레이터용 가짜 카메라 서비스(샘플 이미지, 노출에 따른 밝기 변화)
2. Core Image 필터 파이프라인(바디→렌즈→필름), MTKView 프리뷰 렌더러, 사진 처리·인코딩(HEIC/JPEG)
3. Photos add-only 저장, 앱 모델(촬영 큐, 저장 상태 처리, 권한 흐름)
4. SwiftUI 화면(카메라, 선택 패널, 노출 패널, 앨범, 권한 안내), 햅틱·효과음
5. Info.plist, PrivacyInfo.xcprivacy, XcodeGen `project.yml`, 앱 테스트 타깃, README(실행 절차), docs/DESIGN.md(관찰된 사실 vs 구현 가정)

## 빌드·테스트 결과

- `HanrollCore` (Linux, Swift 5.10.1, `swift test`): **68개 테스트 모두 통과**, 경고 없이 빌드됨.
  - 테스트가 실제로 오류를 잡는지 확인하려고 일부러 버그 2개(Presets.md 수치 1개 변경, 저장 복구 단계 1줄 삭제)를 넣고 돌렸더니 4개가 실패했고, 되돌린 뒤 다시 68개 모두 통과했다.
  - 툴체인은 Ubuntu 25.04 패키지 `swiftlang 5.10.1`을 압축만 풀어 썼다. 재현 방법: macOS에서 `cd Packages/HanrollCore && swift test`.
- iOS 앱(`App/`): 빌드·테스트 미실행(Xcode 없음).

## 실기기에서 확인할 항목

- 아직 실기기에서 확인한 항목 없음. 영상 모드는 별도 승인 전까지 만들지 않는다.
