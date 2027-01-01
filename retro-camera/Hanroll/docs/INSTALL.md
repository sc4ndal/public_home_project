# Mac 없이 빌드하고 내 아이폰에 설치하기 (무료)

## 1. 빌드: GitHub Actions (자동)

`retro-camera/Hanroll/` 아래 코드가 바뀌어 푸시되면 `.github/workflows/hanroll-ios.yml`이 GitHub의 macOS 러너에서 자동으로 돈다(1회 약 3분).

1. HanrollCore 단위 테스트
2. 시뮬레이터 빌드 + 앱 테스트(AppTests)
3. 서명 없는 기기용 `Hanroll-unsigned.ipa`
4. 시뮬레이터용 `Hanroll-simulator.zip`

**받는 법 (권장): Releases**
- 최신 버전 바로 받기: <https://github.com/sc4ndal/public_home_project/releases/latest/download/Hanroll.ipa> (로그인 필요 없음, 압축 없이 `.ipa` 그대로)
- 버전 목록과 바뀐 점: <https://github.com/sc4ndal/public_home_project/releases>
- 아래 설치 단계의 `Hanroll-unsigned.ipa`는 Releases에서 받은 `Hanroll.ipa`와 같은 파일이다.

**새 버전 올리기:** `App/Info.plist`의 `CFBundleShortVersionString`을 올려 커밋한 뒤, GitHub → Actions → `Hanroll iOS` → **Run workflow** → "릴리스 버전"에 같은 버전(예: `0.2.0`)을 넣고 실행. 빌드·테스트가 통과하면 `hanroll-v0.2.0` 태그와 Release가 만들어지고 `Hanroll.ipa`가 첨부된다. PC에서 `git tag hanroll-v0.2.0 && git push origin hanroll-v0.2.0`으로 태그를 올려도 같다. 버전이 Info.plist와 다르면 빌드가 멈춘다.
실행이 15분쯤 뒤 "The job was not acquired by Runner"로 실패하면 코드 문제가 아니라 GitHub의 맥(arm64) 대기열이 막힌 것이다. 같은 화면에서 "빌드할 맥"을 `macos-26-intel`로 골라 다시 실행한다(인텔이라 조금 느리고, Xcode 27이 아니라 26으로 빌드된다).

**개발 중 빌드:** 릴리스 전 최신 빌드는 Actions → `Hanroll iOS` → 최근 실행 → 맨 아래 Artifacts의 `Hanroll-builds`(14일 보관, GitHub 로그인 필요) → 압축 풀기.

> 공개 저장소라 GitHub 표준 macOS 러너를 무료로 쓴다. 문서(`*.md`)만 바꾼 푸시는 빌드하지 않는다.

**대안: Codemagic** (GitHub macOS 러너 대기가 길 때 등). 저장소 루트의 `codemagic.yaml`이 같은 `.ipa`를 만든다.
1. [codemagic.io](https://codemagic.io/)에 GitHub로 가입(개인 계정 — 팀 계정은 무료 분이 없음) → 이 저장소 추가
2. 워크플로 `Hanroll unsigned IPA` 선택 → 브랜치 고르고 Start new build(자동 실행 없음)
3. 빌드가 끝나면 Artifacts의 `Hanroll-unsigned.ipa` 다운로드


## 2. 내 아이폰에 설치 (무료 Apple ID)

앱스토어 없이 설치하려면 **내 Apple ID로 서명**해야 한다. 무료 Apple ID의 제한:

- 서명 유효기간 **7일** → 7일마다 다시 서명(재설치 아님, 앱 안 사진은 유지)
- 직접 서명 앱은 **기기당 동시에 3개**(Apple 안내 기준), 계정당 일주일에 새 App ID **10개**
- 처음 한 번 PC와 USB 연결 필요

보조 Apple ID를 하나 만들어 쓰는 것을 권장한다(비밀번호를 서드파티 도구에 입력하기 때문).

### 방법 S. SideStore 단독 + LocalDevVPN — PC 없이 폰에서 갱신

슬롯 2칸(SideStore, 한롤)을 쓴다. 한롤이 일반 앱처럼 설치돼 권한 창에 "한롤"이 뜨고 사진도 한롤 자체에 보관된다.

1. **PC(최초 1회):** iTunes(Apple 웹사이트판) + [iloader](https://iloader.app/) 설치 → 아이폰 USB 연결·"이 컴퓨터 신뢰" → iloader에 Apple ID 로그인 → **SideStore (Stable)** 설치. 페어링 파일은 iloader가 넣어 준다.
2. **아이폰:** 설정 → 일반 → VPN 및 기기 관리 → 내 Apple ID **신뢰** / 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기(재시동, 이때 한 번만) / App Store에서 **LocalDevVPN** 설치 → Connect
3. **SideStore:** iloader와 같은 Apple ID로 로그인 → My Apps → Refresh All 한 번
4. **한롤 설치(소스 추가):** LocalDevVPN 연결 상태에서 SideStore → Sources → `+` → 아래 주소 입력 → 한롤 → GET(FREE)
   `https://sc4ndal.github.io/public_home_project/hanroll/source.json`
   - 소스는 Pages가 배포될 때마다 릴리스 목록으로 다시 만들어진다. 릴리스 워크플로가 끝나면 Pages 배포를 자동으로 실행한다.
   - 소스가 안 열리면: Safari로 [최신 릴리스 Hanroll.ipa](https://github.com/sc4ndal/public_home_project/releases/latest/download/Hanroll.ipa)를 받아 `파일` 앱에서 SideStore로 공유하거나, SideStore → My Apps → `+`로 고른다.
5. **자동 갱신:** LocalDevVPN에서 Connect On Demand 켜기 → 단축어 앱 → 자동화 → 매일(예: 밤 충전 중) SideStore "Refresh All Apps" 실행. 처음 한 번은 단축어를 직접 실행해 권한을 허용한다. SideStore 자신도 함께 갱신된다.
6. **새 버전 설치:** 새 릴리스가 나오면 SideStore → My Apps에 업데이트가 뜬다 → UPDATE(앱 안 사진 유지, 같은 Apple ID 기준). 안 뜨면 Sources 화면을 당겨 새로고침한다.
   - 한롤도 앱을 열 때(6시간에 한 번) 이 소스를 확인해 새 버전이 있으면 "새 버전이 나왔어요" 안내를 한 번 띄운다. "업데이트"를 누르면 SideStore가 열린다(없으면 릴리스 페이지).

주의(iOS 26.4 이상·iOS 27, 2026-12 기준 사용자 보고. 공식 해결책 아님):
- iOS 27에서 단축어의 "Refresh All Apps"가 SideStore가 실행 중이 아니면 "You are not signed in"으로 실패한다는 이슈(SideStore #1584)가 있다. 자동화를 **"앱 열기: SideStore" → "대기 5초" → "Refresh All Apps"** 순서로 만든다.
- LocalDevVPN 1.3에서 터널 IP가 바뀐 뒤 갱신이 실패했고, 터널 IP를 `10.7.0.0/32`로 되돌리고 SideStore를 다시 시작하니 됐다는 보고(SideStore #1460)가 있다. 갱신이 실패할 때만 시도한다.
- iloader의 iOS 27.2 지원은 확인되지 않았고 서명 오류 보고가 있다. 최신 iloader를 쓰고, 안 되면 방법 A(Sideloadly + PC 데몬)로 간다.
- 갱신은 "시작됨"이 아니라 SideStore의 앱 만료일이 실제로 늘어났는지로 확인한다. SideStore까지 만료되면(7일 넘게 갱신 못 함) PC에서 iloader로 다시 설치해야 한다.

### 방법 0. LiveContainer + SideStore — 무료 슬롯 1칸으로 앱 여러 개

LiveContainer는 서명된 앱 하나 안에서 다른 `.ipa`를 실행하는 컨테이너다. 무료 Apple ID의 3앱 제한 중 1칸만 쓰고, 그 안에 한롤 등 직접 만든 앱을 개수 제한 없이 넣는다.

1. **PC(최초 1회):** iTunes(Apple 웹사이트판) + [iloader](https://iloader.app/) 설치 → 아이폰 USB 연결·신뢰 → iloader에 무료 Apple ID 로그인 → **LiveContainer+SideStore** 설치(LiveContainer 안정판 3.8.0은 구버전 경고가 있으니 iloader의 최신 항목 또는 Nightly). 페어링 파일도 iloader가 넣어 준다.
2. **아이폰:** 설정 → 일반 → VPN 및 기기 관리 → 내 Apple ID **신뢰** / 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기(재시동) / App Store에서 **LocalDevVPN** 설치 후 Connect
3. **인증서 연결:** LiveContainer 실행 → 왼쪽 위 SideStore → 같은 Apple ID로 로그인 → My Apps → Refresh All. SideStore를 완전히 닫고 LiveContainer → Settings → **Import Certificate from SideStore** → 버튼이 `Remove Certificate`로 바뀌면 성공
4. **한롤 설치:** Actions 아티팩트 zip을 아이폰 `파일` 앱에 저장 → 탭해서 압축 풀기 → `Hanroll-unsigned.ipa`를 LiveContainer Apps 탭의 `+`로 추가 → 실행
5. **권한:** 카메라·사진 권한 창에는 "한롤"이 아니라 **"LiveContainer"** 이름이 뜬다 → 허용
6. **7일 갱신:** PC 데몬이 아니라 **아이폰 안의 SideStore**가 갱신한다. LocalDevVPN Connect → LiveContainer → SideStore → Refresh All. 단축어 앱 → 자동화로 매일 "Refresh Apps"를 돌리게 할 수 있다(처음 한 번 직접 실행해 권한 허용, LocalDevVPN의 Connect On Demand 켜기). LiveContainer로 넣은 앱이 갱신 성공 표시 뒤에도 만료됐다는 보고가 있으니, 처음 몇 주는 만료일을 직접 확인한다.

**한롤을 LiveContainer로 쓸 때 주의**

- 앱 안 앨범 사진은 LiveContainer의 저장 공간 안에 저장된다. **LiveContainer를 지우면 앱 안 사진도 같이 지워진다.** 앱 안 앨범은 아이폰 백업에도 들어가지 않으니(0.3.3부터) 첫 실행 때 "사진 앱에도 저장"을 고르는 것을 권장한다(나중에 앨범 화면 위쪽에서 바꿀 수 있음).
- 카메라·사진 권한은 LiveContainer 단위로 관리된다(설정 앱에서도 LiveContainer 항목).
- 아래는 아직 확인하지 못한 점이다. 문제가 생기면 방법 A로 단독 설치해 비교한다.
  - LiveContainer의 Info.plist에 카메라·사진 추가 권한 문구가 들어 있는지(없으면 카메라를 켤 때 앱이 종료됨)
  - 프리셋 카탈로그(Swift 패키지 리소스 `Bundle.module`)를 컨테이너 안에서 정상적으로 찾는지(못 찾으면 실행 직후 종료)

### 방법 A. Sideloadly + PC 데몬 (Windows PC) — 현재 선택한 방법

그림으로 된 단계별 안내: https://claude.ai/artifact/NkjNyoCKug6uZkhxsKBANB (소유자 전용 링크)

1. Windows PC에 **Apple 웹사이트판** iTunes·iCloud 설치(Microsoft Store판은 호환 안 됨), [Sideloadly](https://sideloadly.io/) 설치
2. 아이폰을 USB로 연결 → 아이폰에서 "이 컴퓨터를 신뢰" 
3. Sideloadly에 `Hanroll.ipa`(Releases에서 받은 파일)를 끌어다 놓고 Apple ID 입력 → Start 왼쪽 둥근 화살표(자동 갱신)가 파란색인지 확인 → Start
4. 아이폰: 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기(재시동)
5. 아이폰: 설정 → 일반 → VPN 및 기기 관리 → 내 Apple ID 개발자 → **신뢰**
6. **7일 갱신 자동화(Sideloadly 데몬):**
   - 자동 갱신은 Sideloadly 창 왼쪽 아래 **Start 바로 왼쪽의 둥근 화살표 버튼**이다(Advanced options 안에는 없다). 파란색이면 켜진 상태이고 기본값이다. 끈 채로 설치했다면 켜고 다시 설치한다.
   - 이후 갱신은 작업 표시줄 트레이의 **Sideloadly Daemon**이 한다(본 창은 닫아도 됨). 데몬 아이콘 오른쪽 클릭 → **Current Installs**에 한롤이 있으면 등록된 것이다.
   - 데몬이 PC 시작 시 자동 실행되게 둔다. 데몬이 안 떠 있으면 자동 갱신이 멈춘다.
   - 와이파이로 갱신하려면 처음 한 번 USB로 연결한 상태에서 iTunes → 기기 → 요약 → 옵션 → **"Wi-Fi를 통해 이 iPhone과 동기화"** 켜기 → 적용.
   - PC는 켜져 있고 아이폰과 같은 와이파이에 있어야 한다. 아이폰 화면이 꺼져 있으면 와이파이 연결이 끊길 수 있으니, 만료 며칠 전 구간에 화면이 켜진 채로 같은 네트워크에 있는 때가 있어야 한다. 데몬은 만료 며칠 전부터 갱신을 시도한다.
   - 자동 갱신이 실패하면 USB로 연결해 Sideloadly에서 다시 Start.
   - **USB를 빼면 Sideloadly가 폰을 못 찾을 때** 위에서부터 확인한다.
     1. 위의 "Wi-Fi를 통해 이 iPhone과 동기화"를 켰는지 본다. 이 설정은 USB로 연결된 상태에서만 켤 수 있다.
     2. 폰 잠금을 풀고 화면을 켜 둔다. PC와 같은 공유기에 붙어 있어야 한다. 게스트 와이파이는 기기끼리 못 보게 막혀 있는 경우가 많다. PC는 같은 공유기에 유선으로 연결돼 있어도 된다.
     3. 케이블 없이 iTunes를 열어 1분쯤 기다린다. 왼쪽 위에 폰 아이콘이 뜨면 와이파이 인식은 된 것이다. 이때 Sideloadly를 다시 열면 기기 목록에 폰이 나온다.
     4. iTunes에도 안 뜨면 Windows 설정 → 네트워크 및 인터넷 → 지금 쓰는 와이파이·이더넷의 네트워크 프로필을 **개인**으로 바꾼다. "공용"이면 기기 찾기가 막힌다. PC의 VPN도 끈다. 그다음 폰 와이파이를 껐다 켜거나 PC를 다시 시작한다.
     5. 그래도 안 되면 이번 설치는 USB로 한다. USB가 가장 확실하다.
7. **새 버전 설치:** 코드를 고친 것만으로는 폰의 앱이 바뀌지 않는다. Releases에서 새 `Hanroll.ipa`를 받아 3번처럼 Sideloadly에 넣고 같은 Apple ID로 Start(자동 갱신 버튼 파란색 확인)하면 덮어써서 업데이트된다.
   - 이때 폰은 USB로 연결하거나, 와이파이 동기화를 켜 둔 상태로 같은 와이파이에 있어야 한다.
   - 데몬을 새로 설치·등록할 필요는 없다. 설치가 끝나면 데몬의 Current Installs에 한롤이 하나만 있는지 본다. 예전 버전 항목이 따로 남아 있으면 지운다(남겨 두면 갱신 때 옛 버전이 다시 설치될 수 있다).
   - 같은 Apple ID와 같은 번들 ID로 서명해야 덮어써지고 앱 안 사진이 남는다. 예전에 번들 ID를 바꿔 설치했다면 이번에도 같은 값으로 바꾼다. 새 버전 설치는 7일 갱신 기간도 새로 시작한다.

"App ID를 쓸 수 없음" 오류가 나면 Sideloadly 고급 옵션에서 번들 ID를 바꿔 서명한다(기본값 `com.example.hanroll.app`).

### 방법 B. iloader + SideStore (Windows·Mac·Linux) — PC 없이 갱신

1. PC에 [iloader](https://iloader.app/) 설치(Linux는 `usbmuxd` 실행 필요), 아이폰 USB 연결·신뢰
2. iloader에서 Apple ID 로그인 → SideStore 설치 → 위 4·5단계(개발자 모드, 신뢰)
3. 아이폰에서 LocalDevVPN을 켜고 SideStore에서 `Hanroll-unsigned.ipa`를 열어 설치
4. 이후 7일 갱신은 아이폰 안 SideStore에서(Wi-Fi + LocalDevVPN 연결 상태)
5. 주의: SideStore 자체가 3개 중 1개를 차지한다. iOS 26.4 이상에서 갱신 문제가 있었다는 보고가 있으니 SideStore 문서를 먼저 확인한다.

### 나중에 Sideloadly → SideStore로 바꾸기

1. 앨범에서 "사진 앱에 저장"이 안 된 사진이 없는지 확인(상세 화면의 저장 버튼). 바꾸는 과정에서 앱이 따로 깔리면 앱 안 사진은 옛 앱에만 남는다.
2. 방법 S의 1~3단계로 SideStore 설치(**Sideloadly와 같은 Apple ID**).
3. SideStore에서 한롤 설치(방법 S 4번의 소스 추가, 또는 같은 `.ipa`).
   - 번들 ID가 같게 서명되면 기존 한롤을 덮어써서 앱 안 사진이 유지된다.
   - SideStore가 번들 ID를 바꿔 서명하면 한롤이 하나 더 생긴다(슬롯 1칸 추가 사용). 새 앱이 잘 되는 걸 확인한 뒤 옛 앱을 지운다.
   - 어느 쪽이 될지는 미확인이다. 설치 후 홈 화면에 한롤이 1개인지 2개인지로 판단한다.
4. 같은 앱을 두 도구가 번갈아 서명하지 않도록 Sideloadly 데몬의 자동 갱신 대상에서 한롤을 빼거나 데몬을 끈다.
5. 처음 1~2주는 SideStore에서 만료일이 실제로 늘어나는지 확인한다. 안 되면 데몬을 다시 켜면 된다.

### 피해야 할 것

- 돈을 받고 "인증서"로 설치해 주는 서비스·기업 인증서: Apple이 수시로 취소하고 보안 위험이 있다.

## 3. 시뮬레이터로 화면 보기 (선택)

시뮬레이터는 macOS에서만 돈다. 빌드·테스트는 위 GitHub Actions가 시뮬레이터에서 자동으로 한다. 화면을 직접 만져 보려면:

- [Appetize.io](https://appetize.io/)에 `Hanroll-simulator.zip`을 올리면 브라우저에서 실행된다. 무료 플랜은 월 사용 시간이 짧다(가입 시 최신 한도 확인).
- 시뮬레이터에는 카메라가 없어 **샘플 장면**이 나온다. 실제 카메라·플래시·초점은 아이폰에서 확인해야 한다.

## 4. 유료 대안 (참고)

Apple Developer Program($99/년)에 가입하면 GitHub Actions에서 서명·TestFlight 업로드까지 자동화할 수 있다. 서명은 1년(TestFlight 빌드 90일) 유효하고 PC 없이 TestFlight 앱으로 설치한다. 필요해지면 워크플로를 추가한다.
