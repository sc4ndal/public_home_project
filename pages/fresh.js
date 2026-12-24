// 폰이 저장해 둔 옛 페이지를 보여 주면 새 파일을 받아 다시 연다.
// 처음 열 때와 화면으로 돌아올 때, 지금 쓰는 파일과 서버의 파일을 비교한다.
(() => {
  const seen = new Map(); // 주소 → 지금 화면이 쓰는 내용
  let last = 0;
  const files = () => {
    const mine = performance.getEntriesByType('resource').filter((r) => ['script', 'link', 'other'].includes(r.initiatorType)).map((r) => r.name)
      .filter((u) => u.startsWith(location.origin) && /\.(js|css)$/.test(u));
    return [...new Set([location.origin + location.pathname + location.search, ...mine])];
  };
  const read = async (url, cache) => {
    const res = await fetch(url, { cache });
    if (!res.ok) throw new Error(res.status);
    return res.text();
  };
  async function check() {
    if (Date.now() - last < 30000) return;
    last = Date.now();
    try {
      const list = files();
      for (const u of list) if (!seen.has(u)) seen.set(u, await read(u, 'force-cache'));
      const now = await Promise.all(list.map((u) => read(u, 'no-cache')));
      if (!list.some((u, i) => now[i] !== seen.get(u))) return;
      // 저장이 막힌 곳에서도 새로고침이 되풀이되지 않게 1분에 한 번만 한다
      if (Date.now() - Number(sessionStorage.getItem('fresh') || 0) < 60000) return;
      sessionStorage.setItem('fresh', Date.now());
      location.reload();
    } catch { /* 인터넷이 없으면 지금 화면을 그대로 쓴다 */ }
  }
  window.addEventListener('load', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
