// 클릭재킹 막기: 다른 사이트의 iframe 안에서는 페이지를 그리지 않고 "새 창에서 열기" 링크만 보여 준다.
// 누를 버튼이 없으면 속여서 누르게 할 수도 없다. GitHub Pages 는 frame-ancestors 응답 헤더를 보낼 수 없고
// meta 로 넣은 CSP 에서는 frame-ancestors 가 동작하지 않아서 이렇게 막는다.
// <head> 에서 다른 스크립트보다 먼저, defer/async 없이 불러온다. 같은 파일이 pages/, lotto/site/js/, retro-camera/site/, dice/site/js/ 에 있다.
(function () {
  var framed;
  try {
    framed = window.self !== window.top;
  } catch (e) {
    framed = true; // 다른 출처라 top 을 못 읽어도 끼워 넣어진 것이다
  }
  if (!framed) return;
  var root = document.documentElement;
  // 페이지 스크립트(로또 app.js 등)는 이 표시를 보고 화면을 그리지 않는다
  root.setAttribute('data-framed', '');
  root.style.visibility = 'hidden';
  document.addEventListener('DOMContentLoaded', function () {
    var box = document.createElement('p');
    box.style.cssText = 'margin:0;padding:24px;font:16px/1.6 system-ui,sans-serif;text-align:center';
    box.textContent = '이 페이지는 다른 사이트 안에서 열 수 없어요. ';
    var link = document.createElement('a');
    link.href = location.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '새 창에서 열기';
    box.appendChild(link);
    document.body.replaceChildren(box);
    root.style.visibility = '';
  });
})();
