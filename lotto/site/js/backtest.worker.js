// 성적표 계산은 수 초가 걸려서 화면이 멈추지 않도록 워커에서 돌린다.
import { backtestAll } from './backtest.js';

self.onmessage = (event) => {
  const { draws, lastN } = event.data;
  let last = 0;
  const result = backtestAll(draws, lastN, (p) => {
    if (p - last >= 0.05 || p === 1) {
      last = p;
      self.postMessage({ progress: p });
    }
  });
  self.postMessage({ result });
};
