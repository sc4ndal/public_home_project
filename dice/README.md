# 주사위 덱 비교

주사위 6개로 점수를 내는 게임의 덱을 골라 턴당 기대 점수, 순위, 쓰는 법을 비교하는 정적 웹사이트.
주소: https://sc4ndal.github.io/public_home_project/dice/

- `site/js/dice.js` 주사위 효과·확률과 첫 굴림 계산
- `site/js/decks.js` 덱 538가지의 기대 점수와 꽝 확률, 장비 하나마다 늘어나는 점수 (`tools/decks.cpp` 가 만든 파일)
- `site/js/extra.js` 흑금색·주황을 더한 값 (`tools/decks.cpp extra`), `site/js/rows.js` 가 둘을 합쳐 덱 값을 만든다
- `site/js/lime.js` 연두를 더한 값 (`tools/decks.cpp lime x`)
- `site/js/strategy.js` 덱마다 전략
- `site/js/gear.js` 엠블럼과 소장품
- 프리셋과 마지막 덱은 브라우저 저장소에 `dice:` 로 시작하는 이름으로 남는다
- `decks.js`·`extra.js` 의 울림의 휘장 값 중 노랑·주황 덱과 소장품 효과는 옛 추정 페어 점수로 낸 차이를 옮긴 근삿값이다. `tools/decks.cpp` 를 다시 돌리면 정확해진다
- 덱은 주소 뒤 `#mgernd` 처럼 글자 6개로 남아서 그대로 공유할 수 있다

## 주사위 더하기

1. `site/js/dice.js` 의 `DICE`, `ORDER`, `owned` 와 `site/styles.css` 의 `.die-글자` 에 더한다.
2. `tools/decks.cpp` 에 확률과 효과를 넣고, 파일 맨 위에 적힌 명령으로 `decks.js` 를 다시 만든다.
3. `node --test tests/*.test.mjs`

`site/js/laurel.js` 는 월계관을 더한 값과 영약의 휘장 점수다. 영약의 휘장은 일부 덱만 정확히 계산했다 (`tools/decks.cpp` 의 `ELIXIR`).

격려의 손부터 흐르는 별빛까지의 소장품 점수와 비취는 일부 덱을 계산해 평균 낸 근삿값이고 `site/js/rows.js` 에 적혀 있다.

`site/js/level2.js` 는 휘장 레벨 2에서 늘어나는 점수다. 계산하지 않은 덱은 계산한 덱에 맞춘 식을 쓴다(오차 평균 약 2점).
폰에 저장된 옛 페이지는 `pages/fresh.js` 가 알아채고 새로고침한다.

갖고 있는 주사위 수는 `dice:have`, 없는 엠블럼과 소장품은 `dice:skip` 에 저장한다. 같은 주사위를 여러 개 넣은 덱은 `rows.js` 의 `TWINS` 말고는 어림값이다.

군무와 불꽃의 휘장 점수는 `site/js/ensemble.js` 에 있다. 불꽃은 고열 에너지가 다음 턴으로 이어져서 여러 턴의 평균을 구했다.
