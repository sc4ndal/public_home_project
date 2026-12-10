// 화면 테스트 (anthropics/skills webapp-testing 방식: 서버를 띄우고 networkidle 까지 기다린 뒤 확인)
// 사용법: node tests/e2e.mjs [스크린샷 폴더]
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// 전역 설치된 playwright 도 찾도록 require 로 불러온다 (ESM import 는 NODE_PATH 를 보지 않음)
const { chromium } = createRequire(import.meta.url)('playwright');

const siteDir = fileURLToPath(new URL('../site', import.meta.url));
const shotDir = process.argv[2];

function freePort() {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  const proc = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '-d', siteDir], { stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(url)).ok) return { proc, url };
    } catch { /* 아직 안 뜸 */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error('서버가 뜨지 않음');
}

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

async function texts(page, sel) {
  return page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
}

check('첫 화면: 번호 6개와 보너스, 용지 표시가 맞다', async (page) => {
  const nums = (await texts(page, '#mainBalls .ball')).map(Number);
  assert.equal(nums.length, 6);
  assert.equal(new Set(nums).size, 6);
  const bonus = Number(await page.textContent('#bonusBall'));
  assert.ok(bonus >= 1 && bonus <= 45 && !nums.includes(bonus));
  const marked = (await texts(page, '#slipGrid .cell.is-marked')).map(Number);
  assert.deepEqual(marked, nums);
  assert.equal(await page.locator('#slipGrid .cell').count(), 45);
  const title = await page.textContent('#heroTitle');
  assert.match(title, /^\d+회 추천 번호$/);
});

check('방법을 바꾸면 설명과 번호가 바뀌고, 새로고침해도 기억한다', async (page) => {
  const before = await page.textContent('#methodSummary');
  await page.locator('label[for="m-hot"]').click();
  const after = await page.textContent('#methodSummary');
  assert.notEqual(before, after);
  assert.match(after, /최근 30회/);
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.isChecked('#m-hot'), true);
  await page.locator('label[for="m-ensemble"]').click();
});

check('키보드: Tab 으로 방법 칩에 닿고, 초점 테두리가 보이고, 화살표로 방법을 바꾼다', async (page) => {
  await page.focus('.wordmark');
  let id = '';
  for (let i = 0; i < 6 && !id.startsWith('m-'); i++) {
    await page.keyboard.press('Tab');
    id = await page.evaluate(() => document.activeElement?.id || '');
  }
  assert.ok(id.startsWith('m-'), `Tab 으로 라디오에 닿지 못함: ${id}`);
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement.closest('label')).outlineStyle);
  assert.equal(outline, 'solid');
  const before = await page.textContent('#methodSummary');
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await page.textContent('#methodSummary'), before);
  await page.locator('label[for="m-ensemble"]').click();
});

check('다른 번호 뽑기, 이번 주 번호로 돌아가기', async (page) => {
  const weekly = await texts(page, '#mainBalls .ball');
  assert.equal(await page.isDisabled('#backToWeekly'), true);
  let changed = false;
  for (let i = 0; i < 5 && !changed; i++) {
    await page.click('#reroll');
    changed = (await texts(page, '#mainBalls .ball')).join() !== weekly.join();
  }
  assert.ok(changed, '다시 뽑아도 번호가 그대로');
  assert.equal(await page.isDisabled('#backToWeekly'), false);
  await page.click('#backToWeekly');
  assert.deepEqual(await texts(page, '#mainBalls .ball'), weekly);
});

check('5게임 용지와 근거 표', async (page) => {
  assert.equal(await page.locator('#ticketRows li').count(), 5);
  assert.equal(await page.locator('#whyTable tbody tr').count(), 6);
  assert.equal(await page.locator('#checkList li').count(), 7);
  assert.equal(await page.locator('#checkList li.is-fail').count(), 0);
});

check('출현 횟수: 45칸, 기간과 보너스 토글', async (page) => {
  assert.equal(await page.locator('#freqGrid li').count(), 45);
  const sum = async () => (await texts(page, '#freqGrid .freq-count')).reduce((s, t) => s + Number(t.replace('회', '')), 0);
  const all = await sum();
  assert.equal(all % 6, 0);
  await page.click('#periodControl button[data-period="30"]');
  assert.equal(await sum(), 180);
  await page.check('#withBonus');
  assert.equal(await sum(), 210);
  await page.uncheck('#withBonus');
  await page.click('#periodControl button[data-period="0"]');
  assert.equal(await sum(), all);
  assert.match(await page.textContent('#fairness'), /p = \d\.\d\d/);
});

check('미출현, 조합 모양, 동반 출현', async (page) => {
  assert.equal(await page.locator('#gapsTable tbody tr').count(), 10);
  assert.equal(await page.locator('#shapeGrid figure').count(), 6);
  assert.equal(await page.locator('#shapeGrid li.is-pick').count(), 6);
  assert.equal(await page.locator('#pairsTable tbody tr').count(), 10);
});

check('지난 회차 찾기', async (page) => {
  assert.equal(await page.locator('#historyTable tbody tr').count(), 10);
  await page.fill('#searchNo', '1');
  await page.click('#searchForm button[type="submit"]');
  assert.equal(await page.locator('#historyTable tbody tr').count(), 1);
  assert.match(await page.textContent('#historyTable tbody'), /2002년 12월 7일/);
  await page.fill('#searchNo', '999999');
  await page.click('#searchForm button[type="submit"]');
  assert.match(await page.textContent('#searchState'), /사이의 회차/);
  await page.click('#searchReset');
  assert.equal(await page.locator('#historyTable tbody tr').count(), 10);
});

check('성적표: 워커가 계산을 끝내고 무작위 이론값 줄을 보여 준다', async (page) => {
  await page.locator('.report').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('#reportVerdict').textContent.length > 0, null, { timeout: 120000 });
  assert.equal(await page.locator('#reportTable tbody tr').count(), 7);
  assert.equal(await page.locator('#dotRows li').count(), 6);
  assert.equal(await page.locator('#dotRows li.is-pending').count(), 0);
  assert.match(await page.textContent('#dotCaption'), /\d\.\d\d~\d\.\d\d개/);
  const avgs = (await texts(page, '#reportTable tbody tr td:nth-child(2)')).map(Number);
  for (const a of avgs) assert.ok(a > 0.3 && a < 1.4, `평균 ${a}`);
});

async function noHorizontalScroll(page) {
  const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(sw <= w, `가로 스크롤: ${sw} > ${w}`);
}

const { proc, url } = await startServer();
const browser = await chromium.launch();
let failed = 0;
try {
  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'laptop', width: 1280, height: 800 },
    { name: 'phone', width: 375, height: 812 },
    { name: 'narrow', width: 320, height: 640 },
  ];
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('#mainBalls .ball');

    try {
      await noHorizontalScroll(page);
      console.log(`ok   ${vp.name}: 가로 스크롤 없음`);
    } catch (e) {
      failed += 1;
      console.log(`FAIL ${vp.name}: ${e.message}`);
    }

    if (vp.name === 'laptop') {
      // 첫 화면에 제목, 설명, 번호, 주 버튼, 용지가 스크롤 없이 보여야 한다
      const visible = await page.evaluate(() => ['#heroTitle', '#lede', '#mainBalls', '#reroll', '.slip-grid'].map((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [s, r.bottom <= window.innerHeight && r.top >= 0];
      }));
      for (const [sel, ok] of visible) {
        if (!ok) failed += 1;
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${vp.name}: 첫 화면에 ${sel}`);
      }
    }

    if (vp.name === 'desktop' || vp.name === 'phone') {
      for (const c of checks) {
        try {
          await c.fn(page);
          console.log(`ok   ${vp.name}: ${c.name}`);
        } catch (e) {
          failed += 1;
          console.log(`FAIL ${vp.name}: ${c.name}\n     ${e.message}`);
        }
      }
    }

    if (shotDir) {
      mkdirSync(shotDir, { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${shotDir}/${vp.name}.png`, fullPage: true });
    }
    if (errors.length) {
      failed += 1;
      console.log(`FAIL ${vp.name}: 콘솔 오류\n     ${errors.join('\n     ')}`);
    }
    await page.close();
  }

  // 데이터 파일을 못 받으면 오류 안내를 보여 준다
  const page = await browser.newPage();
  await page.route('**/data/draws.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto(url, { waitUntil: 'networkidle' });
  const msg = await page.textContent('#dataState');
  const ok = /불러오지 못했어요/.test(msg) && (await page.isDisabled('#reroll'));
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} 데이터 파일이 없을 때 안내`);
  await page.close();
} finally {
  await browser.close();
  proc.kill();
}

console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
process.exit(failed ? 1 : 0);
