# public_home_project

공개해도 되는 사이드 프로젝트 모음.

| 폴더 | 내용 | 웹 주소 |
|---|---|---|
| [`retro-camera/`](retro-camera/) | 한롤(Hanroll) — 36컷 롤 감성의 오리지널 레트로 필름 카메라 iOS 앱 (Swift/SwiftUI). 소개·설치 안내 페이지는 `retro-camera/site/` | [/hanroll/](https://sc4ndal.github.io/public_home_project/hanroll/) |
| [`lotto/`](lotto/) | 로또 6/45 번호 연구소: 동행복권 역대 당첨번호 통계와 다음 회차 번호 추천 웹사이트 | [/lotto/](https://sc4ndal.github.io/public_home_project/lotto/) |
| [`floorplan/`](floorplan/README.md) | 평면도 꾸미기: 평면도 사진으로 벽·창문을 세우고 가구를 놓아 3D로 둘러보는 웹앱 (Vite + React + three.js, 서버 없음) | [/floorplan/](https://sc4ndal.github.io/public_home_project/floorplan/) |
| [`dice/`](dice/README.md) | 주사위 덱 비교: 주사위 6개를 골라 덱의 기대 점수, 순위, 쓰는 법을 비교하는 웹사이트 | [/dice/](https://sc4ndal.github.io/public_home_project/dice/) |
| [`pages/`](pages/) | 위 사이트들로 가는 목록 페이지 | [/](https://sc4ndal.github.io/public_home_project/) |

## 웹사이트 배포 (GitHub Pages)

GitHub Pages 는 저장소당 사이트 하나라서, `.github/workflows/pages.yml` 이 여러 폴더를 한 사이트로 모아 한 번에 배포합니다.
워크플로를 따로 만들어 배포하면 나중 것이 앞의 것을 통째로 덮어쓰므로, 새 사이트는 이 워크플로의 "사이트 모으기" 단계에 한 줄 더하고 `on.push.paths` 에 폴더를 추가합니다.
사이트 안의 링크와 파일 경로는 상대 경로(`styles.css`, `../`)로 씁니다.

`floorplan/` 은 빌드가 필요한 앱이라 `pages.yml` 이 `npm run build` 로 만든 `floorplan/dist/` 를 `/floorplan/` 에 넣습니다.
floorplan 테스트는 `.github/workflows/floorplan.yml` 이 맡습니다.

기본 브랜치로 가는 PR 은 함께 도는 검사(`pages.yml` 빌드·로또 테스트, `floorplan.yml` 테스트)가 모두 통과하면
자동으로 스쿼시 병합되고(`.github/scripts/automerge.sh`), 이어서 `pages.yml` 이 기본 브랜치에서 배포합니다.

## 보안

- 모든 페이지의 `index.html` 에 보안 정책(CSP) meta 를 넣습니다. 스크립트는 같은 사이트 파일만, 외부 연결은 Google Fonts 만 허용합니다.
  GitHub Pages 는 응답 헤더를 바꿀 수 없어서 meta 로 넣고, `pages.yml` 은 CSP 가 빠진 페이지가 있으면 배포하지 않습니다.
- 다른 사이트가 iframe 으로 끼워 넣으면(클릭재킹) 페이지 대신 "새 창에서 열기" 링크만 보여 줍니다.
  meta CSP 로는 `frame-ancestors` 가 동작하지 않아 `frame-guard.js` 로 막습니다. 같은 파일이 `pages/`, `lotto/site/js/`,
  `retro-camera/site/`, `dice/site/js/` 에 있고(floorplan 은 `src/main.tsx`), 고칠 때는 네 곳을 같이 고칩니다 (다르면 배포하지 않음).
- 모든 사이트가 같은 출처(`sc4ndal.github.io`)라 브라우저 저장소를 함께 씁니다. 외부 스크립트를 넣지 않고,
  화면에 데이터를 넣을 때는 HTML 이 아닌 글자(`textContent`)로 넣습니다.
