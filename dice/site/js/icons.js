// 소장품과 엠블럼 아이콘. 게임 그림을 쓰지 않고 이름에 맞춰 새로 그렸다 (24×24).
const B = '#3b4a8c', G = '#d99a1c', R = '#d2483f', K = '#2f9c74', V = '#8152c9', C = '#4aa3d8', S = '#8b95a7';
const line = (d, c, w = 2) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d, c) => `<path d="${d}" fill="${c}"/>`;
const dot = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const ring = (x, y, r, c, w = 2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
const badge = (inner, c) => fill('M12 1.5 21 6.7v10.6L12 22.5 3 17.3V6.7z', c) + inner;
const W = '#fff';
export const ICONS = {
  mech: fill('M7 3h10v7H7zM5 12h14v7H5zM7 20h4v2H7zM13 20h4v2h-4z', B) + dot(10, 6.5, 1.2, W) + dot(14, 6.5, 1.2, W) + fill('M9 14h6v3H9z', G),
  sword: line('M19.5 3.5 9 14', S, 3) + line('M6.5 11.5l6 6M8.5 15.5 4 20', G, 2.4),
  bike: ring(6, 16, 4, K) + ring(18, 16, 4, K) + line('M6 16l4-8h6l2 8M10 8l3 8 3-8M8.5 6h3M16 8l-.8-2.500h2.300', K, 1.7),
  alarm: ring(12, 13.5, 7, G, 2.4) + line('M12 9.500V14l3 1.500M4 6l3-3M20 6l-3-3M7.500 19.500 6 21.500M16.500 19.500l1.500 2', G),
  crystal: fill('M12 2l4.500 3v5L12 13 7.500 10V5z', C) + fill('M6.500 11.500l4.500 3v5l-4.500 3-4.500-3v-5zM17.500 11.500l4.500 3v5l-4.500 3-4.500-3v-5z', B),
  key: ring(8, 8, 4.5, R, 2.6) + line('M11.500 11.500 20 20M17 17l2.500-2.500M14 14l2-2', R, 2.6),
  hand: fill('M7 11V6a1.500 1.500 0 013 0V4a1.500 1.500 0 013 0v2a1.500 1.500 0 013 0v2a1.500 1.500 0 013 0v7a7 7 0 01-7 7c-4 0-5.500-2.500-8.500-7.500-.8-1.500 1.200-2.700 2.300-1.500z', G),
  energy: fill('M12 1.500 18 9l-6 13.500L6 9z', C) + fill('M13 6l-4 6.500h2.500L11 17l4-6.500h-2.500z', W),
  horn: fill('M3 9c5 1 10-1 14-6l4 12c-5-1-9 0-12 3l-1.500 3-2.500-1 .5-4C3.500 15 2.500 12 3 9z', G) + line('M17 3.500l3.700 11.300', R, 2),
  rhythm: line('M2 12h3.500l2-6 3.500 13 3-10 2 5 1.500-2H22', V, 2.2),
  pearl: fill('M12 4c6 0 10 4 10 8l-4 6H6l-4-6c0-4 4-8 10-8z', V) + line('M12 5v9M7 6.500l2.500 7.500M17 6.500 14.500 14', W, 1.2) + dot(12, 16, 3, '#f6f1e4'),
  rift: fill('M4 4h16v16H4z', V) + line('M15 3l-4 6 3 3-5 9', W, 2.4),
  starlight: fill('M15 3l1.700 4.300L21 9l-4.300 1.700L15 15l-1.700-4.300L9 9l4.300-1.700z', G) + line('M9 14l-5 5M12 17l-3 3.500M6 11l-3 3', V, 1.8),
  shell: line('M12 12a2 2 0 112-2c0 3-2.500 5-5.500 5S4 12.500 4 10c0-4 3.500-7 8-7s8 3.500 8 8.500S16 21 10 21', V, 2.4),
  candy: fill('M8 8l-1-5-5 5 5 1zM16 16l1 5 5-5-5-1z', R) + dot(12, 12, 5.5, G) + line('M9 9.500c3 0 5 2 5.500 5.500M12 7c2.500.5 4 2 4.700 4.500', K, 1.800),
  amber: fill('M12 2c5 0 8 5 8 10s-3 10-8 10-8-5-8-10 3-10 8-10z', G) + line('M12 8v8M12 10 9 8M12 10l3-2M12 12.500H8.500M12 12.500h3.500M12 15l-2.500 2M12 15l2.500 2', '#6b3d0a', 1.4),
  prism: fill('M9 2.500 19 5l-1 10-9 6-4.500-8z', C) + fill('M9 2.500l3 9.500-7.500 1z', '#a9c9ee') + fill('M12 12l6 3-9 6z', B) + fill('M18 18.500l4 .5-2.500 2.500z', V),
  pan: line('M13 11l8.500-8', S, 3) + dot(8.500, 15, 7, '#4b5563') + dot(8.500, 15, 4.800, S),
  tube: ring(13, 16, 5.500, C, 4) + line('M7.500 15V7a2.500 2.500 0 00-5 0v1', C, 2.600) + dot(4.500, 6, .8, '#1f2937'),
  scout: line('M7 13l-4 3v5M17 13l4 3v5M10 14l-1 7M14 14l1 7', S) + fill('M4 13a8 7 0 0116 0z', R) + dot(12, 9.500, 1.500, W),
  cook: fill('M6 10h12v9H6z', S) + fill('M4 8h16v2.500H4zM7 19h2.500v3H7zM14.500 19H17v3h-2.500z', B) + fill('M12 11.500c2.500 2 3 3.500 2.500 5a2.600 2.600 0 01-5 0c-.3-1.200.5-2 1-2.500.4.8 1 .8 1.200.3.300-1 0-1.800.3-2.800z', G) + line('M9 5.500c-1-1.500 1-2 0-3.500M14 5.500c-1-1.500 1-2 0-3.500', S, 1.500),
  mini: ring(12, 10, 7.500, '#c0588f', 2) + fill('M5 11c3-2.500 5 2 8 0s4-1 6-.5a7 7 0 01-14 .5z', '#e08ab8') + fill('M8 18h8l1.500 4h-11z', S),
  ship: fill('M2.500 15h19l-3 6H6z', '#8a5a2b') + line('M12 15V2.500', '#8a5a2b', 1.800) + fill('M11 4v9.500H4.500zM13 5l6.500 8.500H13z', S),
  flare: badge(fill('M12.500 5c.5 3 4.500 4.500 4.500 8.500a5 5 0 01-10 0c0-2 1-3 1.800-4.200.4 1.200 1 1.700 1.700 1.700.3-2 .5-4 2-6z', W), '#c8452f'),
  bubble: ring(11, 13, 8, C) + line('M6.500 12c.3-2.300 1.700-3.800 3.500-4.300', C, 1.8) + ring(20, 4, 2, V, 1.6),
  star: fill('M12 1.500l2.800 6.700 7.200.6-5.500 4.700 1.700 7L12 16.700l-6.200 3.800 1.700-7L2 8.800l7.200-.6z', C),
  bedrock: badge(fill('M6 16l4-7 2.500 4 1.500-2 4 5z', W), B),
  resound: badge(line('M9 10v4M12 7.500v9M15 10v4', W, 2.200), R),
  elixir: badge(line('M10 6.500h4M11 6.500V10l-3.500 6h9L13 10V6.500', W, 1.700), V),
  ensemble: badge(line('M7 15.500l3.300-3 3.300-1.500L17 8', W, 1.3) + dot(7, 15.500, 1.6, W) + dot(11.500, 12, 1.6, W) + dot(17, 8, 1.6, W), G),
};
export function icon(id) {
  const box = document.createElement('span');
  box.className = 'icon';
  box.setAttribute('aria-hidden', 'true');
  if (ICONS[id]) box.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`;
  return box;
}
