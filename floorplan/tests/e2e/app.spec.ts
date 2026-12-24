import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

/** 콘솔 오류, 페이지 오류, CSP 위반을 모은다 */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error(`CSP 위반: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
});

/** 도면 좌표를 화면 좌표로 (PlanCanvas 의 '화면에 맞추기'와 같은 계산) */
async function planToScreen(page: Page, imgW: number, imgH: number, x: number, y: number) {
  const box = (await page.getByTestId("plan").boundingBox())!;
  const scale = Math.min(box.width / imgW, box.height / imgH) * 0.94;
  const ox = (box.width - imgW * scale) / 2;
  const oy = (box.height - imgH * scale) / 2;
  return { x: box.x + ox + x * scale, y: box.y + oy + y * scale };
}

/** 벽과 창문 칸 수 */
async function wallCells(page: Page) {
  return Number(await page.getByTestId("plan").getAttribute("data-wall-cells"));
}

async function windowCells(page: Page) {
  return Number(await page.getByTestId("plan").getAttribute("data-window-cells"));
}

/** 도면 위에서 a 에서 b 까지 끈다 */
async function dragOnPlan(page: Page, a: [number, number], b: [number, number]) {
  const s = await planToScreen(page, 1000, 800, ...a);
  const e = await planToScreen(page, 1000, 800, ...b);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(e.x, e.y, { steps: 6 });
  await page.mouse.up();
}

/** 방 두 개짜리 간단한 평면도 PNG (1px = 1cm) */
async function makePlanPng(page: Page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1000;
    c.height = 800;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 1000, 800);
    ctx.fillStyle = "#f3ead9";
    ctx.fillRect(100, 100, 800, 600);
    ctx.fillStyle = "#4a4a4a";
    ctx.fillRect(90, 90, 510, 20); // 위 (창문 틈 600~800)
    ctx.fillRect(800, 90, 110, 20);
    ctx.fillRect(90, 690, 820, 20); // 아래
    ctx.fillRect(90, 90, 20, 620); // 왼쪽
    ctx.fillRect(890, 90, 20, 620); // 오른쪽
    ctx.fillRect(494, 100, 12, 250); // 가운데 벽 (문 틈 350~450)
    ctx.fillRect(494, 450, 12, 250);
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(500, 350, 100, 0, Math.PI / 2);
    ctx.moveTo(600, 96); // 창문 유리 선 두 줄
    ctx.lineTo(800, 96);
    ctx.moveTo(600, 104);
    ctx.lineTo(800, 104);
    ctx.stroke();
    ctx.fillStyle = "#222";
    ctx.font = "24px sans-serif";
    ctx.fillText("거실", 280, 400);
    ctx.fillText("침실", 680, 400);
    return c.toDataURL("image/png").split(",")[1];
  });
  return Buffer.from(b64, "base64");
}

test("샘플: 가구가 놓인 도면을 3D로 보고 걸어 본다", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.getByRole("button", { name: "샘플로 해보기" }).click();
  await expect(page).toHaveURL(/#\/p\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: /가구/, exact: false }).and(page.locator("[aria-current=step]"))).toBeVisible();
  await expect.poll(() => wallCells(page)).toBeGreaterThan(10000);
  await expect(page.getByText(/놓은 가구 51개/)).toBeVisible();
  await expect(page.getByText(/겹침/)).toHaveCount(0);

  await page.getByRole("button", { name: "3D로 보기" }).click();
  await expect(page.getByTestId("viewer-3d").locator("canvas")).toBeVisible();
  await page.waitForTimeout(2200); // 벽이 솟는 시작 장면

  // 문 9개: F 로 모두 열고 다시 닫는다. 버튼으로도 연다
  await expect(page.getByText("문 9개 · 열림 0")).toBeVisible();
  await page.keyboard.press("f");
  await expect(page.getByText("문 9개 · 열림 9")).toBeVisible();
  await page.keyboard.press("f");
  await expect(page.getByText("문 9개 · 열림 0")).toBeVisible();
  await page.getByRole("button", { name: "모든 문 열기" }).click();
  await expect(page.getByText("문 9개 · 열림 9")).toBeVisible();

  // 문을 다 닫아도 걸어보기를 시작하면 현관 중문은 열려 있다
  await page.keyboard.press("f");
  await expect(page.getByText("문 9개 · 열림 0")).toBeVisible();
  await page.getByRole("radio", { name: "걸어보기" }).click();
  await expect(page.getByText("문 9개 · 열림 1")).toBeVisible();
  await page.getByRole("radio", { name: "둘러보기" }).click();
  await page.getByRole("button", { name: "모든 문 열기" }).click();
  await expect(page.getByText("문 9개 · 열림 9")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "사진 저장" }).click();
  const file = await (await download).path();
  const png = await readFile(file!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.length).toBeGreaterThan(30_000); // 빈 화면이면 훨씬 작다

  await page.getByRole("radio", { name: "걸어보기" }).click();
  // 왼쪽 위 미니맵에 지금 자리가 찍히고, 걸으면 따라간다
  const map = page.getByTestId("walk-map");
  await expect(map).toBeVisible();
  const host = page.getByTestId("viewer-3d");
  await expect(host).toHaveAttribute("data-walk-pos", /^\d+,\d+$/);
  const before = await host.getAttribute("data-walk-pos");
  const stick = page.getByRole("application", { name: "걷기 조이스틱" });
  await expect(stick).toBeVisible();
  const sb = (await stick.boundingBox())!;
  // 작은 미니맵은 조이스틱 위에서 끝난다 (휴대폰처럼 낮은 화면에서도)
  const mb0 = (await map.boundingBox())!;
  expect(mb0.y + mb0.height).toBeLessThanOrEqual(sb.y);
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 5, { steps: 5 });
  await page.waitForTimeout(600);
  await page.mouse.up();
  await expect(host).not.toHaveAttribute("data-walk-pos", before!);
  const mb = (await map.boundingBox())!;
  await map.click();
  await expect.poll(async () => (await map.boundingBox())!.width).toBeGreaterThan(mb.width);

  await page.getByRole("button", { name: "위에서 보기" }).click();
  await expect(map).toHaveCount(0);
  await page.getByRole("button", { name: "낮은 벽으로 보기" }).click();
  await expect(page.getByRole("button", { name: "낮은 벽으로 보기" })).toHaveAttribute("aria-pressed", "true");

  // 샘플에는 창문이 있어 창문 아래 벽 높이를 바꿀 수 있다
  const sill = page.getByRole("slider", { name: "창문 아래 벽 높이" });
  await expect(sill).toHaveValue("90");
  await sill.focus();
  await page.keyboard.press("Home");
  await expect(sill).toHaveValue("0");
  expect(errors).toEqual([]);
});

test("3D 화면에서 가구를 끌어 옮기고 고리를 끌어 돌린다", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.getByRole("button", { name: "샘플로 해보기" }).click();
  await expect(page.getByText(/놓은 가구 51개/)).toBeVisible();
  // 가구 단계에서 고른 가구는 3D 로 가도 선택된 채로 남는다
  await page.locator("ul button", { hasText: "싱글 침대" }).first().click();
  await page.getByRole("navigation", { name: "단계" }).getByRole("button", { name: /3D/ }).click();
  const host = page.getByTestId("viewer-3d");
  await expect(host.locator("canvas")).toBeVisible();
  const label = page.getByTestId("selection-label");
  // 시작 장면(1.6초)이 끝나면 선택 표시가 나온다. CI 의 소프트웨어 렌더링은 첫 프레임까지 느려 넉넉히 기다린다.
  await expect(label).toBeVisible({ timeout: 15_000 });
  await expect(label).toHaveText("싱글 침대 · 0°");

  const hb = (await host.boundingBox())!;
  /** 뷰어가 매 프레임 적어 두는 선택 가구의 화면 위치 */
  const screenPoint = async (attr: string) => {
    const [x, y] = (await host.getAttribute(attr))!.split(",").map(Number);
    return { x: hb.x + x, y: hb.y + y };
  };
  const start = await screenPoint("data-sel-center");

  // 가구를 끌어 옮긴다
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 50, start.y + 25, { steps: 6 });
  await page.mouse.move(start.x + 100, start.y + 50, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await screenPoint("data-sel-center")).x - start.x).toBeGreaterThan(40);

  // 앞쪽 손잡이를 가구 둘레로 끌어 돌린다
  const c = await screenPoint("data-sel-center");
  const k = await screenPoint("data-sel-knob");
  const r = Math.hypot(k.x - c.x, k.y - c.y);
  const a0 = Math.atan2(k.y - c.y, k.x - c.x);
  await page.mouse.move(k.x, k.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const a = a0 + (Math.PI / 2) * (i / 10);
    await page.mouse.move(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r);
  }
  await page.mouse.up();
  await expect(label).not.toHaveText(/ 0°/);

  // 아래 도구 막대로도 돌린다
  const angle = async () => Number((await label.textContent())!.match(/(\d+)°/)![1]);
  const before = await angle();
  await page.getByRole("button", { name: "오른쪽으로 15도 돌리기" }).click();
  await expect.poll(angle).toBe((before + 15) % 360);

  // 되돌리기 세 번이면 처음 자리와 방향으로 돌아온다
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  await expect(label).toHaveText("싱글 침대 · 0°");
  await expect.poll(async () => Math.abs((await screenPoint("data-sel-center")).x - start.x)).toBeLessThan(3);

  // 빈 곳을 끌면 카메라만 돌고, 톡 누르면 선택이 풀린다
  await page.mouse.move(hb.x + 15, hb.y + 15);
  await page.mouse.down();
  await page.mouse.move(hb.x + 90, hb.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect(label).toBeVisible();
  await page.mouse.click(hb.x + 15, hb.y + 15);
  await expect(label).toBeHidden();
  await expect(page.getByRole("toolbar", { name: "선택한 가구" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("사진 올리기 → 축척 → 벽 고치기 → 가구 → 되돌리기 → 새로고침해도 남는다", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const png = await makePlanPng(page);
  await page.locator('input[type=file][accept*="image/png"]').setInputFiles({ name: "우리집.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("heading", { name: "축척 맞추기" })).toBeVisible();
  await expect(page.getByRole("button", { name: /벽/ }).first()).toBeDisabled();

  // 거실 가운데에서 침실 가운데까지 400px = 4,000mm
  const a = await planToScreen(page, 1000, 800, 300, 500);
  const b = await planToScreen(page, 1000, 800, 700, 500);
  // 스페이스바를 누른 채 끌면 점을 찍지 않고 도면만 옮긴다
  const shift = { x: 80, y: 40 };
  await page.mouse.move(a.x, a.y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(a.x + shift.x, a.y + shift.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(page.getByText("도면을 눌러 찍기")).toHaveCount(2);
  // 옮긴 만큼 비켜서 찍으면 같은 자리에 찍힌다
  await page.mouse.click(a.x + shift.x, a.y + shift.y);
  await page.mouse.click(b.x + shift.x, b.y + shift.y);
  await page.getByLabel("두 점 사이 실제 길이").fill("4000");
  await expect(page.getByText("1px = 1.00cm")).toBeVisible();
  // 찍은 점 위에서 시작해도 스페이스바를 누르면 점이 아니라 도면이 움직인다. 처음 자리로 되돌린다
  await page.mouse.move(b.x + shift.x, b.y + shift.y);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(page.getByText("1px = 1.00cm")).toBeVisible();

  await page.getByRole("button", { name: "다음: 벽 확인" }).click();
  await expect(page.getByRole("heading", { name: "벽 확인하고 고치기" })).toBeVisible();
  await expect.poll(() => wallCells(page)).toBeGreaterThan(50_000);
  const detected = await wallCells(page);
  // 문 궤적(얇은 선)과 글자는 벽이 아니다: 벽+창문 칸 수가 그린 벽 넓이(58,000)+창문 자리(200×20)와 거의 같다
  expect(detected).toBeGreaterThan(60_500);
  expect(detected).toBeLessThan(63_500);
  // 유리 선이 그어진 위쪽 벽 틈은 창문으로 잡힌다. 문 틈은 창문이 아니다
  const windows = await windowCells(page);
  expect(windows).toBeGreaterThan(3_500);
  expect(windows).toBeLessThan(4_500);
  // 열림 궤적이 그려진 가운데 벽 틈은 문으로 잡힌다
  await expect(page.getByTestId("plan")).toHaveAttribute("data-door-count", "1");

  // 문 틈을 벽으로 막는다
  await page.getByRole("radio", { name: "벽" }).click();
  await dragOnPlan(page, [500, 340], [500, 460]);
  await expect.poll(() => wallCells(page)).toBeGreaterThan(detected + 500);
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect.poll(() => wallCells(page)).toBe(detected);

  // 왼쪽 벽 일부를 창문으로 바꾼다
  await page.getByRole("radio", { name: "창문" }).click();
  await dragOnPlan(page, [100, 300], [100, 500]);
  await expect.poll(() => windowCells(page)).toBeGreaterThan(windows + 1_500);
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect.poll(() => windowCells(page)).toBe(windows);

  // 집 밖 도구: 침실을 눌러 집 밖으로, 다시 눌러 집 안으로. 자동으로 되돌리기
  const plan = page.getByTestId("plan");
  const outside = async () => Number(await plan.getAttribute("data-outside-cells"));
  await page.getByRole("radio", { name: "집 밖" }).click();
  await expect(page.getByText(/마루색/)).toBeVisible();
  await expect(plan).toHaveAttribute("data-outside-cells", /\d+/);
  const before = await outside();
  const bedroom = await planToScreen(page, 1000, 800, 700, 560);
  await page.mouse.click(bedroom.x, bedroom.y);
  await expect(plan).toHaveAttribute("data-area-marks", "1");
  await expect.poll(outside).toBeGreaterThan(before + 150_000);
  await expect(page.getByText("손으로 바꾼 칸 1개")).toBeVisible();
  await page.mouse.click(bedroom.x, bedroom.y);
  await expect.poll(outside).toBe(before);
  await expect(plan).toHaveAttribute("data-area-marks", "1");
  await page.getByRole("button", { name: "자동으로 되돌리기" }).click();
  await expect(plan).toHaveAttribute("data-area-marks", "0");
  await page.mouse.click(bedroom.x, bedroom.y);
  await expect.poll(outside).toBeGreaterThan(before + 150_000);

  await page.getByRole("button", { name: "다음: 가구 놓기" }).click();
  await page.getByRole("button", { name: /퀸 침대/ }).click();
  const name = page.getByLabel("가구 이름");
  await expect(name).toHaveValue("퀸 침대");
  await page.getByLabel("가로").fill("160");
  await page.getByRole("button", { name: "90° 돌리기" }).click();
  await expect(page.getByText("90°", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect(page.getByText("0°", { exact: true })).toBeVisible();
  await expect(page.getByLabel("가로")).toHaveValue("160");
  await page.getByRole("button", { name: "완료" }).click();
  await expect(page.getByText("놓은 가구 1개")).toBeVisible();

  await page.waitForTimeout(900); // 자동 저장
  await page.reload();
  await expect(page.getByText("놓은 가구 1개")).toBeVisible();
  await expect.poll(() => wallCells(page)).toBe(detected);
  expect(await windowCells(page)).toBe(windows);
  await expect(page.getByTestId("plan")).toHaveAttribute("data-area-marks", "1");

  await page.getByRole("button", { name: "목록으로" }).click();
  await expect(page.getByText("우리집")).toBeVisible();
  await expect(page.getByText(/가구 1개/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("파일로 내보내고 다시 가져온다. 형식이 틀리거나 SVG 이미지가 든 파일은 거절한다", async ({ page }, testInfo) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.getByRole("button", { name: "샘플로 해보기" }).click();
  await expect(page.getByText(/놓은 가구 51개/)).toBeVisible();

  await page.getByRole("button", { name: "더보기" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "파일로 내보내기" }).click();
  const exported = await readFile((await (await download).path())!, "utf8");
  const json = JSON.parse(exported);
  expect(json.app).toBe("floorplan");
  expect(json.furniture).toHaveLength(51);
  expect(json.doors).toHaveLength(9); // 샘플의 문도 함께 나간다
  expect(typeof json.windows).toBe("string"); // 샘플의 창문도 함께 나간다
  expect(json.windowSill).toBe(90);

  await page.getByRole("button", { name: "목록으로" }).click();
  const input = page.locator('input[type=file][accept*="json"]');

  await input.setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from('{"app":"floorplan","version":1}') });
  await expect(page.getByText("평면도 파일 내용이 올바르지 않아요.")).toBeVisible();

  const svg = { ...json, image: `data:image/svg+xml;base64,${Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>").toString("base64")}` };
  await input.setInputFiles({ name: "svg.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(svg)) });
  await expect(page.getByText("평면도 파일 내용이 올바르지 않아요.")).toBeVisible();

  await input.setInputFiles({ name: "ok.floorplan.json", mimeType: "application/json", buffer: Buffer.from(exported) });
  await expect(page).toHaveURL(/#\/p\//);
  await expect(page.getByText(/놓은 가구 51개/)).toBeVisible();
  await page.getByRole("button", { name: "목록으로" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "샘플 아파트" })).toHaveCount(2);
  testInfo.annotations.push({ type: "note", description: "export/import ok" });
  expect(errors).toEqual([]);
});

test("보안 정책이 들어 있고, 다른 사이트 안에 끼워 넣으면 앱을 그리지 않는다", async ({ page, request }) => {
  // GitHub Pages 는 응답 헤더를 못 바꾸므로 CSP 는 빌드한 index.html 의 meta 에 있다
  const html = await (await request.get("/")).text();
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(html).toContain('<meta name="referrer" content="no-referrer" />');
  // 상대 경로로 빌드해 하위 경로(/public_home_project/floorplan/)에서도 열린다
  expect(html).not.toMatch(/(src|href)="\/(?!\/)/);

  // 클릭재킹: 다른 출처의 페이지가 iframe 으로 넣으면 안내만 보이고 앱 버튼은 없다
  await page.setContent(`<iframe src="${test.info().project.use.baseURL}/" style="width:800px;height:600px"></iframe>`);
  const frame = page.frameLocator("iframe");
  await expect(frame.getByText("이 앱은 다른 사이트 안에서 열 수 없어요.")).toBeVisible();
  await expect(frame.getByRole("link", { name: "새 창에서 열기" })).toHaveAttribute("target", "_blank");
  await expect(frame.getByRole("button", { name: "샘플로 해보기" })).toHaveCount(0);
});
