import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./styles.css";
import { App } from "./App";

const root = document.getElementById("root")!;

/** 다른 사이트의 iframe 안이면 true (다른 출처라 top 을 못 읽어도 true) */
function isFramed() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

if (isFramed()) {
  // 클릭재킹 막기: 남의 사이트 안에서는 앱을 그리지 않는다. 누를 버튼이 없으면 속여서 누르게 할 수도 없다.
  // (GitHub Pages 는 frame-ancestors 헤더를 보낼 수 없어서 이렇게 막는다.)
  const box = document.createElement("p");
  box.style.cssText = "margin:0;padding:24px;font:16px/1.6 system-ui,sans-serif;text-align:center";
  box.textContent = "이 앱은 다른 사이트 안에서 열 수 없어요. ";
  const link = document.createElement("a");
  link.href = location.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "새 창에서 열기";
  box.append(link);
  root.replaceChildren(box);
} else {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
