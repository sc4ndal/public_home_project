# 한롤(Hanroll) 진행 상황

`../ios카메라개발.md` 지시에 따라 만드는 오리지널 레트로 필름 카메라 iOS 앱. 대상 폴더(`retro-camera/`)에 기존 파일이 있어 새 하위 폴더 `Hanroll/`에서 작업한다. (비공개 저장소 `Home_Project`의 `SubP/retro-camera/`에서 시작해 2026-12-04 이 공개 저장소로 커밋 기록째 옮김)

## 상태: 시뮬레이터 빌드·테스트 통과, 실기기 미검증

- Mac이 없어 GitHub Actions macOS 러너(`.github/workflows/hanroll-ios.yml`)로 빌드한다. 설치 방법은 `docs/INSTALL.md`.
- 시뮬레이터 결과(GitHub Actions, macOS 러너, 2026-12-04): **빌드 성공, 경고 없음, AppTests 6개 모두 통과**, 앱 번들에 권한 문구·PrivacyInfo 포함 확인. 서명 없는 기기용 .ipa 생성 성공.
- 화면을 사람이 직접 본 적은 아직 없다(테스트는 처리·저장 로직만 확인).
- 실기기 결과: 없음(미설치).

## 단계별 상태

| 단계 | 내용 | 상태 |
|---|---|---|
| 1 | 프리셋·노출·좌표·저장 로직(`HanrollCore`) | 완료, Linux 테스트 통과 |
| 2 | 카메라 서비스(실기기·시뮬레이터), 필터 파이프라인, 프리뷰, 사진 처리 | 시뮬레이터 빌드·테스트 통과, 실기기 미검증 |
| 3 | 앱 모델(촬영 큐, 앱 앨범 저장, 사진 앱 저장 상태, 권한 흐름) | 시뮬레이터 빌드 통과, 실기기 미검증 |
| 4 | SwiftUI 화면, 햅틱·효과음, 프로젝트 설정, 문서 | 시뮬레이터 빌드 통과, 화면 육안 확인 전 |
| – | 영상 모드 | 만들지 않음(사양상 별도 승인 필요) |

## 완료

- `Presets.md`: 프리셋 허용 범위, 시작 카탈로그(바디 3·렌즈 4·필름 8), 합성 규칙, 프리뷰/결과 차이
- `Packages/HanrollCore` (Foundation만 사용)
  - 프리셋·카탈로그 JSON·검증, 단조 톤 커브, 3D LUT 생성
  - 노출 계산(Auto/Av(가상)/Tv/M, 기기 범위 제한, 한계 표시, 가상 조리개 밝기 계수, 노출계, 손떨림 경고)
  - 화면 비율 크롭, 터치 좌표 ↔ 관심 지점 변환(AspectFill·회전·미러링), 렌즈 mm → 줌 환산, 사진 크기 정책
  - 기기 방향 추정, EXIF 방향, GPS 등 위치 메타데이터 제거
  - 필터 레시피 합성(결정적 시드), 촬영 설정 스냅샷
  - 앱 내부 앨범 저장 트랜잭션(단계별 강제 종료 복구), 36컷 롤 카운터, Photos 저장 상태 머신
- iOS 앱 (시뮬레이터 빌드·테스트 통과)
  - `Camera/`: `CameraService` 프로토콜, `AVCameraService`(세션·VideoDataOutput 프리뷰·PhotoOutput 촬영·노출·초점·줌·중단 처리), `SimulatedCameraService`(움직이는 샘플 장면, 노출에 따른 밝기, 가짜 GPS·EXIF 방향 6이 들어간 촬영 결과), CoreMotion 방향 추정
  - `Processing/`: 바디→렌즈→필름 Core Image 필터, MTKView 프리뷰(최신 프레임만, FPS 저하 시 무거운 효과 생략), 사진 처리(방향 정규화→크롭→필터→위치 제거→HEIC/JPEG, 저장 전 위치 재확인)
  - `Photos/`: add-only 저장
  - `App/`: `AppModel`(설정 저장, 노출 적용 스로틀, 촬영 최대 2장 동시 처리, 셔터 시점 스냅샷, 저장 성공 시에만 컷 소모, 사진 앱 저장 큐, 권한 변경 감지), 앱 진입점
  - `UI/`: 카메라 화면(상단 표시·노출계·뷰파인더·조작 줄·선택 바·셔터), 프리셋 패널, 노출 패널(EV, 고급: 모드·가상 조리개·셔터·ISO·수동 초점·줌 설명·사진 앱 저장), 앨범(롤별)·사진 상세(정보, 저장 상태별 재시도), 권한 안내, 배너
  - `Support/`: 햅틱, 합성 효과음(무음 모드 존중 `.ambient`)
  - `Info.plist`(권한 문구, 세로 고정), `PrivacyInfo.xcprivacy`, XcodeGen `project.yml`
  - `AppTests/`: GPS 제거·방향 1, 세로 크롭 크기, 같은 시드 결정성/다른 시드 차이, 프리뷰·결과 크롭 일치, 시뮬레이터 촬영→처리→저장→재실행 복구
- 문서: `README.md`(실행 절차), `docs/DESIGN.md`(설계, 관찰된 사실 vs 구현 가정)

## 다음 작업

1. Actions 아티팩트의 .ipa를 무료 Apple ID로 아이폰에 설치(`docs/INSTALL.md`)
2. 실기기에서 아래 확인 항목 점검 후 이 문서에 기록
3. (선택) Appetize.io로 시뮬레이터 화면 확인
4. (선택) 확대 보기(돋보기), 깊이 기반 흐림

## 빌드·테스트 결과

- `HanrollCore` (Linux, Swift 5.10.1, `swift test`): **68개 테스트 모두 통과**, 경고 없이 빌드됨.
  - 테스트가 실제로 오류를 잡는지 확인하려고 일부러 버그 2개(Presets.md 수치 1개 변경, 저장 복구 단계 1줄 삭제)를 넣고 돌렸더니 4개가 실패했고, 되돌린 뒤 다시 68개 모두 통과했다.
  - 툴체인은 Ubuntu 25.04 패키지 `swiftlang 5.10.1`을 압축만 풀어 썼다. 재현 방법: macOS에서 `cd Packages/HanrollCore && swift test`.
- iOS 앱: Linux에서 `swiftc -parse` 문법 검사 통과 후 GitHub Actions(macOS 러너)에서 실제 빌드.
  - 1차: 빌드·테스트 성공. 단 XcodeGen `info:` 키가 Info.plist를 다시 만들어 권한 문구·세로 고정이 빠지는 문제와 switch 경고 2개 발견 → 수정.
  - 2차: 빌드 경고 없음, AppTests 6/6 통과, 번들의 `NSCameraUsageDescription`·`NSPhotoLibraryAddUsageDescription`·표시 이름 `한롤`·PrivacyInfo 확인.

## 실기기·시뮬레이터에서 확인할 항목

아직 확인한 항목 없음. 자세한 이유는 `docs/DESIGN.md` §8.

- [ ] 프리뷰 상하·좌우 방향(MTKView 렌더 대상), 전면 카메라 미러링
- [ ] 바디 색온도 방향(따뜻함/차가움)
- [ ] 탭 초점 위치 정확도(후면·전면, 3:2·4:3·1:1)
- [ ] 가로로 들고 찍은 사진의 방향(iOS 16.4·17 이상 각각)
- [ ] Tv/M에서 실제 셔터·ISO가 유지되는지(사진 정보의 실제 값)
- [ ] 초점 성공/실패 표시가 실제와 맞는지
- [ ] 구형 기기에서 프리뷰 FPS와 효과 생략 동작
- [ ] 할레이션·입자 모양(프리뷰와 결과 차이가 `Presets.md` §4 범위 안인지)
- [ ] 시뮬레이터 HEIC 인코딩 여부(불가 시 JPEG)
- [ ] 사진 앱 저장: 권한 허용·거부·나중에 허용, 저장 중 앱 종료 후 `outcomeUnknown` 표시
- [ ] 저장 결과 파일에 위치 정보 없음(사진 앱 정보 패널)
