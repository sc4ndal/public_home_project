import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * 보안 정책(CSP). GitHub Pages 는 응답 헤더를 바꿀 수 없어 빌드한 index.html 에 meta 로 넣는다.
 * meta 로는 frame-ancestors 가 동작하지 않으므로, 다른 사이트 안에 끼워 넣기는 src/main.tsx 에서 막는다.
 * 개발 서버는 인라인 스크립트(React 새로고침)를 쓰므로 빌드에만 넣는다. 화면 테스트는 빌드한 사이트로 돈다.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

function securityMeta(): Plugin {
  return {
    name: "security-meta",
    apply: "build",
    transformIndexHtml(html) {
      const charset = '<meta charset="UTF-8" />';
      if (!html.includes(charset)) throw new Error("index.html 에 charset meta 가 없습니다");
      return html.replace(
        charset,
        `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`,
      );
    },
  };
}

export default defineConfig({
  // GitHub Pages 의 하위 경로(/public_home_project/floorplan/)에서도 열리도록 상대 경로로 빌드한다
  base: "./",
  plugins: [react(), tailwindcss(), securityMeta()],
  build: {
    // three.js 가 커서 별도 조각으로 나눈다. 첫 화면(목록)은 three 없이 뜬다.
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
