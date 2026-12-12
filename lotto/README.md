# 로또 6/45 번호 연구소

동행복권 로또 6/45의 역대 당첨번호를 모아 통계를 보여 주고, 몇 가지 알고리즘으로 다음 회차 번호 6개와 보너스 번호 1개를 골라 주는 정적 웹사이트입니다.

> 로또는 매 회차 45개 중 6개를 무작위로 뽑습니다. 어떤 알고리즘도 당첨 확률(1등 8,145,060분의 1)을 올리지 못합니다. 사이트의 "알고리즘 성적표"가 그 사실을 지난 회차로 직접 보여 줍니다.

## 구성

```
lotto/
  scripts/fetch_draws.py   동행복권에서 당첨번호를 받아 site/data/draws.json 에 저장 (표준 라이브러리만 사용)
  site/                    GitHub Pages 의 /lotto/ 로 그대로 배포되는 정적 사이트 (빌드 단계 없음)
    index.html, styles.css
    js/stats.js            통계 계산 (출현 횟수, 미출현, 동반 출현, 조합 모양, 카이제곱 검정)
    js/predict.js          번호 고르기 알고리즘 6가지
    js/backtest.js         지난 회차로 알고리즘 시험 (워커에서 실행)
    js/frame-guard.js      다른 사이트 안(iframe)에서는 화면을 그리지 않음 (클릭재킹 방지, 저장소 README 보안 참고)
    data/draws.json        1회부터 최신 회차까지 당첨번호
  tests/                   Node 내장 테스트, Python unittest, Playwright 화면 테스트
```

## 데이터

- 출처: [동행복권 당첨결과](https://www.dhlottery.co.kr/lt645/result)가 쓰는 JSON 엔드포인트
  - `selectLt645History.do`: 최신 회차
  - `selectPstLt645InfoNew.do?srchDir=center&srchLtEpsd=N`: N 주변 10개 회차
- 검증: 받은 번호로 센 번호별 출현 횟수를 [동행복권 통계](https://www.dhlottery.co.kr/lt645/stats)의 `selectLt645NoStats.do` 결과와 45개 모두 대조합니다. 다르면 저장하지 않습니다.
- 갱신: `.github/workflows/pages.yml` 이 매주 일요일 03:37(KST)에 새 회차를 받아 커밋하고 다시 배포합니다. 급할 때는 Actions 탭에서 Pages 워크플로를 직접 실행(Run workflow)하면 됩니다.
- 주소: https://sc4ndal.github.io/public_home_project/lotto/ (저장소의 다른 사이트와 함께 한 번에 배포)

```bash
python3 scripts/fetch_draws.py          # 빠진 회차만 받는다
```

## 알고리즘

| 방법 | 하는 일 | 참고 |
| --- | --- | --- |
| 종합 점수 | 장기 빈도, 최근 흐름, 미출현 기간을 곱한 가중치로 후보 200개를 뽑고, 지난 당첨 조합과 모양(홀짝, 고저, AC값, 연속번호)이 가장 비슷하고 동반 출현이 많은 조합을 고름 | [LottoProphet](https://github.com/zhaoyangpp/LottoProphet) 기대값 모델 |
| 많이 나온 번호 | 누적 출현 횟수의 세제곱에 비례해 뽑음 | LottoProphet 번호별 확률 |
| 최근 흐름 | 최근 30회 출현에 0.85^나이 가중치 | [lottoery](https://github.com/oahzxd/lottoery) hot/cold |
| 오래 안 나온 번호 | 미출현 기간 / 7.5 에 비례 | lottoery 미출현 분석 |
| 같이 나온 번호 | 첫 번호 뒤로, 이미 고른 번호와 함께 나온 횟수에 비례 | 동행복권 동반 출현 통계 |
| 완전 무작위 | 45개 균등 | 비교 기준 |

- 번호는 비복원 추출에 온도 1.2를 줍니다 (LottoProphet 과 같은 값).
- 무작위를 뺀 방법은 Gail Howard 필터를 통과한 조합만 냅니다.
  - 홀짝 6:0 제외
  - 고저 6:0 제외
  - 합계는 지난 조합의 10~90% 범위
  - 연속번호 3쌍 이상 제외
  - AC값 7 미만 제외
  - 한 색 공 4개 이상 제외
  - 지난 1등 조합 제외
- 보너스 번호는 보너스 출현 횟수와 본번호 가중치로 고릅니다.
- 결과는 시드로 정해집니다. 기본 시드는 다음 회차 번호라서, 같은 주에는 누구나 같은 추천을 봅니다. "다른 번호 뽑기"는 무작위 시드를 씁니다.

## 개발

```bash
cd lotto
python3 -m http.server -d site 8645   # http://localhost:8645
node --test tests/*.test.mjs           # 통계, 알고리즘, 백테스트
python3 -m unittest discover -s tests  # 수집 스크립트
node tests/e2e.mjs                     # 화면 테스트 (Playwright, 서버를 직접 띄움)
```

## 참고한 스킬과 공개 프로젝트

| 부분 | 참고 | 적용한 내용 |
| --- | --- | --- |
| 화면 디자인 | [anthropics/skills](https://github.com/anthropics/skills) `frontend-design` | 디자인 계획을 먼저 세우고 흔한 기본값과 비교한 뒤 구현. 주제의 상징물(마킹 용지, 공 색)로 정체성을 만듦 |
| 디자인 점검 | [Nutlope/hallmark](https://github.com/Nutlope/hallmark) | 접근성과 품질 기준 (대비, 키보드 포커스, 44px 누름 영역, 동작 줄이기, 가로 스크롤 금지, 지어낸 수치 금지). `sloplint.mjs` 정적 점검과 렌더링 점검(375~1920px)을 FAIL 0건으로 통과 |
| 성적표 그림 | Claude Code `dataviz` 스킬 | 축 하나, 한 계열이라 범례 없음, 점 14px에 바탕색 테두리, 값은 옆 표에 두고 그림에는 무작위 범위 띠와 이론값 선만 표시 |
| 화면 테스트 | anthropics/skills `webapp-testing` | 서버를 띄우고 `networkidle` 까지 기다린 뒤 확인하는 Playwright 테스트 |
| 코딩 원칙 | [andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) | 요청 범위만 만들고, 각 단계의 성공 기준을 테스트로 정함 |
| 알고리즘 | [LottoProphet](https://github.com/zhaoyangpp/LottoProphet), [lottoery](https://github.com/oahzxd/lottoery) | 위 표 참고 |
| 통계 화면 | 동행복권 통계 페이지 | 번호별 출현 횟수, 동반 출현 번호 |
