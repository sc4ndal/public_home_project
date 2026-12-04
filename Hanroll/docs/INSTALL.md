# Mac 없이 빌드하고 내 아이폰에 설치하기 (무료)

## 1. 빌드: GitHub Actions (자동)

`SubP/retro-camera/Hanroll/` 아래 코드가 바뀌어 푸시되면 `.github/workflows/hanroll-ios.yml`이 GitHub의 macOS 러너에서 자동으로 돈다(1회 약 3분).

1. HanrollCore 단위 테스트
2. 시뮬레이터 빌드 + 앱 테스트(AppTests)
3. 서명 없는 기기용 `Hanroll-unsigned.ipa`
4. 시뮬레이터용 `Hanroll-simulator.zip`

**받는 법:** GitHub 저장소 → Actions → `Hanroll iOS` → 최근 실행 → 맨 아래 Artifacts의 `Hanroll-builds` 다운로드(14일 보관) → 압축 풀기.

> 비공개 저장소라 macOS 실행 시간은 무료 Actions 할당량에서 차감된다(macOS는 Linux보다 비쌈). 문서(`*.md`)만 바꾼 푸시는 빌드하지 않는다.

## 2. 내 아이폰에 설치 (무료 Apple ID)

앱스토어 없이 설치하려면 **내 Apple ID로 서명**해야 한다. 무료 Apple ID의 제한:

- 서명 유효기간 **7일** → 7일마다 다시 서명(재설치 아님, 앱 안 사진은 유지)
- 동시에 설치할 수 있는 직접 서명 앱 **3개**, 일주일에 새 App ID **10개**
- 처음 한 번 PC와 USB 연결 필요

보조 Apple ID를 하나 만들어 쓰는 것을 권장한다(비밀번호를 서드파티 도구에 입력하기 때문).

### 방법 A. Sideloadly (Windows PC) — 가장 간단

1. Windows PC에 **Apple 웹사이트판** iTunes·iCloud 설치(Microsoft Store판은 호환 안 됨), [Sideloadly](https://sideloadly.io/) 설치
2. 아이폰을 USB로 연결 → 아이폰에서 "이 컴퓨터를 신뢰" 
3. Sideloadly에 `Hanroll-unsigned.ipa`를 끌어다 놓고 Apple ID 입력 → Start
4. 아이폰: 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기(재시동)
5. 아이폰: 설정 → 일반 → VPN 및 기기 관리 → 내 Apple ID 개발자 → **신뢰**
6. 7일마다: 같은 PC에서 다시 Start(같은 Apple ID). PC가 켜져 있으면 Sideloadly의 자동 갱신 옵션도 쓸 수 있다.

"App ID를 쓸 수 없음" 오류가 나면 Sideloadly 고급 옵션에서 번들 ID를 바꿔 서명한다(기본값 `com.example.hanroll.app`).

### 방법 B. iloader + SideStore (Windows·Mac·Linux) — PC 없이 갱신

1. PC에 [iloader](https://iloader.app/) 설치(Linux는 `usbmuxd` 실행 필요), 아이폰 USB 연결·신뢰
2. iloader에서 Apple ID 로그인 → SideStore 설치 → 위 4·5단계(개발자 모드, 신뢰)
3. 아이폰에서 LocalDevVPN을 켜고 SideStore에서 `Hanroll-unsigned.ipa`를 열어 설치
4. 이후 7일 갱신은 아이폰 안 SideStore에서(Wi-Fi + LocalDevVPN 연결 상태)
5. 주의: SideStore 자체가 3개 중 1개를 차지한다. iOS 26.4 이상에서 갱신 문제가 있었다는 보고가 있으니 SideStore 문서를 먼저 확인한다.

### 피해야 할 것

- 돈을 받고 "인증서"로 설치해 주는 서비스·기업 인증서: Apple이 수시로 취소하고 보안 위험이 있다.

## 3. 시뮬레이터로 화면 보기 (선택)

시뮬레이터는 macOS에서만 돈다. 빌드·테스트는 위 GitHub Actions가 시뮬레이터에서 자동으로 한다. 화면을 직접 만져 보려면:

- [Appetize.io](https://appetize.io/)에 `Hanroll-simulator.zip`을 올리면 브라우저에서 실행된다. 무료 플랜은 월 사용 시간이 짧다(가입 시 최신 한도 확인).
- 시뮬레이터에는 카메라가 없어 **샘플 장면**이 나온다. 실제 카메라·플래시·초점은 아이폰에서 확인해야 한다.

## 4. 유료 대안 (참고)

Apple Developer Program($99/년)에 가입하면 GitHub Actions에서 서명·TestFlight 업로드까지 자동화할 수 있다. 서명은 1년(TestFlight 빌드 90일) 유효하고 PC 없이 TestFlight 앱으로 설치한다. 필요해지면 워크플로를 추가한다.
