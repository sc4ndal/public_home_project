# public_home_project

공개해도 되는 사이드 프로젝트 모음.

| 폴더 | 내용 | 웹 주소 |
|---|---|---|
| [`retro-camera/`](retro-camera/) | 한롤(Hanroll) — 36컷 롤 감성의 오리지널 레트로 필름 카메라 iOS 앱 (Swift/SwiftUI). 소개·설치 안내 페이지는 `retro-camera/site/` | [/hanroll/](https://sc4ndal.github.io/public_home_project/hanroll/) |
| [`lotto/`](lotto/) | 로또 6/45 번호 연구소: 동행복권 역대 당첨번호 통계와 다음 회차 번호 추천 웹사이트 | [/lotto/](https://sc4ndal.github.io/public_home_project/lotto/) |
| [`floorplan/`](floorplan/README.md) | 평면도 꾸미기: 평면도 사진으로 벽·창문을 세우고 가구를 놓아 3D로 둘러보는 웹앱 (Vite + React + three.js, 서버 없음) | [/floorplan/](https://sc4ndal.github.io/public_home_project/floorplan/) |
| [`pages/`](pages/) | 위 사이트들로 가는 목록 페이지 | [/](https://sc4ndal.github.io/public_home_project/) |

## 웹사이트 배포 (GitHub Pages)

GitHub Pages 는 저장소당 사이트 하나라서, `.github/workflows/pages.yml` 이 여러 폴더를 한 사이트로 모아 한 번에 배포합니다.
워크플로를 따로 만들어 배포하면 나중 것이 앞의 것을 통째로 덮어쓰므로, 새 사이트는 이 워크플로의 "사이트 모으기" 단계에 한 줄 더하고 `on.push.paths` 에 폴더를 추가합니다.
사이트 안의 링크와 파일 경로는 상대 경로(`styles.css`, `../`)로 씁니다.

`floorplan/` 은 빌드가 필요한 앱이라 `pages.yml` 이 `npm run build` 로 만든 `floorplan/dist/` 를 `/floorplan/` 에 넣습니다.
테스트와 PR 자동 병합은 `.github/workflows/floorplan.yml` 이 맡고, 병합한 뒤 `pages.yml` 을 실행해 배포합니다.
