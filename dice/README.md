# 주사위 덱 비교

주사위 6개로 점수를 내는 게임의 덱을 골라 턴당 기대 점수, 순위, 쓰는 법을 비교하는 정적 웹사이트.
주소: https://sc4ndal.github.io/public_home_project/dice/

- `site/js/dice.js` 주사위 효과·확률과 첫 굴림 계산
- `site/js/decks.js` 덱 538가지의 기대 점수와 꽝 확률, 장비 하나마다 늘어나는 점수 (`tools/decks.cpp` 가 만든 파일)
- `site/js/extra.js` 흑금색·주황을 더한 값 (`tools/decks.cpp extra`), `site/js/rows.js` 가 둘을 합쳐 덱 값을 만든다
- `site/js/strategy.js` 덱마다 전략
- `site/js/gear.js` 엠블럼과 소장품
- 프리셋과 마지막 덱은 브라우저 저장소에 `dice:` 로 시작하는 이름으로 남는다
- 울림의 휘장의 페어 점수는 추정값이다. 정확한 값을 알게 되면 `tools/decks.cpp` 의 `PAIR` 를 고쳐 다시 만든다
- 덱은 주소 뒤 `#mgernd` 처럼 글자 6개로 남아서 그대로 공유할 수 있다

## 주사위 더하기

1. `site/js/dice.js` 의 `DICE`, `ORDER`, `owned` 와 `site/styles.css` 의 `.die-글자` 에 더한다.
2. `tools/decks.cpp` 에 확률과 효과를 넣고, 파일 맨 위에 적힌 명령으로 `decks.js` 를 다시 만든다.
3. `node --test tests/*.test.mjs`
