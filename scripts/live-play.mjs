/**
 * 正式站三引擎對局驗收：從 game.yanchen.app 大廳卡片進詐賭巫師，每個引擎打兩局到最終排名。
 *   連線局：帳號 a 用 1440×900 桌機開房、帳號 b 用 390×844 手機以房號加入，再補 1 位電腦玩家（3 人標準規則）。
 *   電腦局：帳號 b 在手機開房，補 2 位電腦玩家獨自打完。
 * 記錄 console error、pageerror、失敗請求（requestfailed 與 HTTP ≥ 400）、白畫面與手機橫向溢出；截圖前模糊帳號文字。
 *
 *   LIVE_ACCOUNTS_FILE=<帳號 JSON> node scripts/live-play.mjs --out <輸出目錄> [--engines chromium,firefox,webkit]
 *
 * 輸出：<引擎>/*.png 與 report.json（各引擎結果與錯誤清單，不含帳號資料）。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit, expect } from '@playwright/test';

const { values: args } = parseArgs({
  options: { out: { type: 'string' }, engines: { type: 'string', default: 'chromium,firefox,webkit' } },
});
const ACCOUNTS_FILE = process.env.LIVE_ACCOUNTS_FILE;
if (!args.out || !ACCOUNTS_FILE) {
  console.error('用法：LIVE_ACCOUNTS_FILE=<帳號 JSON> node scripts/live-play.mjs --out <輸出目錄> [--engines chromium,firefox,webkit]');
  process.exit(2);
}

const LOBBY = 'https://game.yanchen.app';
const GAME_ORIGIN = 'https://ws.yanchen.app';
const LOGIN_PAGE = /\/login(\.html)?$/;
const ENGINES = { chromium, firefox, webkit };
const accounts = JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf8'));
const SECRETS = [accounts.a.name, accounts.a.email, accounts.b.name, accounts.b.email].filter(Boolean);
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const MATCH_BUDGET_MS = 300_000;

/** 帳號文字所在元素與帳密輸入框一律模糊 */
function maskSetup(secrets) {
  const MASK = 'blur(8px)';
  const scan = () => {
    if (!document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (secrets.some((s) => n.nodeValue.includes(s)) && n.parentElement) n.parentElement.style.filter = MASK;
    }
  };
  window.__leaks = () => {
    scan();
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!secrets.some((s) => n.nodeValue.includes(s))) continue;
      const box = n.parentElement.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      let blurred = false;
      for (let p = n.parentElement; p; p = p.parentElement) if (getComputedStyle(p).filter.includes('blur')) blurred = true;
      if (!blurred) found.push(n.parentElement.tagName);
    }
    const inputs = [...document.querySelectorAll('input')].filter((i) => secrets.some((s) => i.value.includes(s)));
    for (const i of inputs) if (!getComputedStyle(i).filter.includes('blur')) found.push('INPUT');
    return found;
  };
  const install = () => {
    const style = document.createElement('style');
    style.textContent = `input[type=email],input[name=email],input[type=password],input[name=password],#nick{filter:${MASK}!important}`;
    document.head.appendChild(style);
    scan();
    new MutationObserver(scan).observe(document.body, { subtree: true, childList: true, characterData: true });
  };
  if (document.body) install();
  else document.addEventListener('DOMContentLoaded', install);
}

/** 錯誤訊息裡若出現帳號字串，換成遮罩，避免寫進 report.json */
function scrub(text) {
  return SECRETS.reduce((acc, s) => acc.split(s).join('<帳號>'), String(text)).slice(0, 300);
}

function watch(page, player, issues) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.console.push({ player, url: scrub(page.url()), text: scrub(msg.text()) });
  });
  page.on('pageerror', (err) => issues.pageerror.push({ player, text: scrub(err.message) }));
  page.on('requestfailed', (req) => {
    issues.requestfailed.push({ player, url: scrub(req.url()), error: scrub(req.failure()?.errorText ?? '') });
  });
  page.on('response', (res) => {
    if (res.status() >= 400) issues.http.push({ player, url: scrub(res.url()), status: res.status() });
  });
}

/** 手機視窗是否被內容撐寬（isMobile 下 innerWidth 會跟著內容變寬） */
function overflow(page) {
  return page.evaluate((width) => Math.max(window.innerWidth, document.documentElement.scrollWidth) > width, MOBILE.width);
}

/** 白畫面：#root 沒有可見內容 */
function whiteScreen(page) {
  return page.evaluate(() => {
    const root = document.getElementById('root');
    return !root || root.innerText.trim().length === 0 || root.getBoundingClientRect().height < 50;
  });
}

async function capture(page, dir, name, { top = true } = {}) {
  if (top) await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
  const leaks = await page.evaluate(() => window.__leaks());
  if (leaks.length) throw new Error(`${name} 畫面有未模糊的帳號文字`);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

function contextOptions(engine, mobile) {
  if (!mobile) return { viewport: DESKTOP, locale: 'zh-TW' };
  const base = { viewport: MOBILE, locale: 'zh-TW', hasTouch: true, deviceScaleFactor: 2 };
  return engine === 'firefox' ? base : { ...base, isMobile: true };
}

async function loginAndEnter(context, account, dir, suffix, player, issues) {
  const lobby = await context.newPage();
  watch(lobby, `${player}-portal`, issues);
  await lobby.goto(`${LOBBY}/login.html`);
  const form = lobby.locator('#form-login');
  await form.locator('input[name=email]').fill(account.email);
  await form.locator('input[name=password]').fill(account.password);
  await form.locator('button[type=submit]').click();
  await lobby.waitForURL((url) => !LOGIN_PAGE.test(url.pathname));
  if (new URL(lobby.url()).pathname !== '/') await lobby.goto(`${LOBBY}/`);
  const play = lobby.locator('a.btn-play[data-game="cheaty-mages"]').first();
  await expect(play).toBeVisible({ timeout: 20000 });
  await play.scrollIntoViewIfNeeded();
  await capture(lobby, dir, `portal-${suffix}`, { top: false });
  const [game] = await Promise.all([context.waitForEvent('page'), play.click()]);
  watch(game, player, issues);
  await game.waitForLoadState('domcontentloaded');
  if (!game.url().startsWith(GAME_ORIGIN)) throw new Error(`大廳卡片開到非預期網址：${scrub(game.url())}`);
  await expect(game.getByTestId('lobby-account')).toHaveAttribute('data-status', 'verified', { timeout: 20000 });
  await lobby.close();
  return game;
}

async function createRoom(page) {
  await page.getByRole('button', { name: '建立房間' }).click();
  await page.waitForURL(/\/r\/[A-Za-z0-9]{6}$/);
  return page.url().split('/r/')[1];
}

async function seatWithAccount(page) {
  await expect(page.getByTestId('lobby-account')).toHaveAttribute('data-status', 'verified', { timeout: 20000 });
  await page.getByTestId('join-with-account').click();
  await expect(page.getByTestId('seat-identity')).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: '我準備好了' }).click();
  await expect(page.getByRole('button', { name: '取消準備' })).toBeVisible();
}

async function addBots(page, count) {
  for (let i = 0; i < count; i++) {
    const before = await page.locator('[data-testid^="remove-bot-"]').count();
    await page.getByTestId('add-bot').click();
    await expect(page.locator('[data-testid^="remove-bot-"]')).toHaveCount(before + 1);
  }
}

async function startGame(page) {
  await expect(page.getByTestId('start-blocker')).toHaveText('人數與準備都已就緒，可以開始。', { timeout: 15000 });
  await page.getByRole('button', { name: '開始遊戲' }).click();
  await expect(page.locator('main.table')).toBeVisible({ timeout: 15000 });
}

async function mySeat(page) {
  const id = await page.locator('section.seat:has(.tag.me)').getAttribute('data-testid');
  return Number(id?.replace('seat-', ''));
}

/** 輪到誰就下注／PASS／補牌，直到每位真人都看到最終排名；途中在下注階段各截一張牌桌圖。 */
async function playToEnd(players, dir, shots) {
  const deadline = Date.now() + MATCH_BUDGET_MS;
  const taken = new Set();
  let actions = 0;
  while (Date.now() < deadline) {
    const done = await Promise.all(players.map((p) => p.page.getByTestId('ranking').isVisible()));
    if (done.every(Boolean)) return actions;
    let acted = false;
    for (const p of players) {
      const page = p.page;
      if (await page.getByText('輪到你下注').isVisible()) {
        if (!taken.has(p.shot)) {
          await capture(page, dir, `${shots}-table-${p.shot}`);
          taken.add(p.shot);
        }
        await page.getByTestId(`number-${(p.seat % 5) + 1}`).click();
        await page.getByRole('button', { name: '確認下注' }).click();
        await expect(page.getByText('輪到你下注')).toHaveCount(0);
        acted = true;
      } else if (await page.getByTestId('pass').isVisible()) {
        await page.getByTestId('pass').click();
        await expect(page.getByTestId('pass')).toHaveCount(0);
        acted = true;
      } else if (await page.getByTestId('confirm-refresh').isVisible()) {
        const close = page.getByTestId('result-close');
        if (await close.isVisible()) await close.click();
        await page.getByTestId('confirm-refresh').click();
        await expect(page.getByTestId('confirm-refresh')).toHaveCount(0);
        acted = true;
      }
      if (acted) {
        actions += 1;
        break;
      }
    }
    await players[0].page.waitForTimeout(acted ? 150 : 300);
  }
  throw new Error('對局未在時限內結束');
}

async function rankingRows(page) {
  return page.getByTestId('ranking').locator('li').count();
}

async function onlineMatch(browser, engine, dir, issues) {
  const result = { mode: 'online', engine, white: {}, overflow390: {} };
  const ctxA = await browser.newContext(contextOptions(engine, false));
  const ctxB = await browser.newContext(contextOptions(engine, true));
  try {
    for (const ctx of [ctxA, ctxB]) await ctx.addInitScript(maskSetup, SECRETS);
    const a = await loginAndEnter(ctxA, accounts.a, dir, '1440', 'A', issues);
    result.white.homeA = await whiteScreen(a);
    await capture(a, dir, 'home-1440');
    const code = await createRoom(a);
    await seatWithAccount(a);

    const b = await loginAndEnter(ctxB, accounts.b, dir, '390', 'B', issues);
    result.white.homeB = await whiteScreen(b);
    result.overflow390.home = await overflow(b);
    await capture(b, dir, 'home-390');
    await b.locator('#code').fill(code);
    await b.getByRole('button', { name: '加入', exact: true }).click();
    await b.waitForURL(new RegExp(`/r/${code}$`));
    await seatWithAccount(b);
    result.accountShownBoth = (await a.getByTestId('seat-identity').isVisible()) && (await b.getByTestId('seat-identity').isVisible());

    await addBots(a, 1);
    result.overflow390.lobby = await overflow(b);
    await capture(a, dir, 'online-lobby-1440');
    await capture(b, dir, 'online-lobby-390');
    await startGame(a);
    await expect(b.locator('main.table')).toBeVisible({ timeout: 15000 });
    const players = [
      { page: a, seat: await mySeat(a), shot: '1440' },
      { page: b, seat: await mySeat(b), shot: '390' },
    ];
    result.humanActions = await playToEnd(players, dir, 'online');
    result.overflow390.ranking = await overflow(b);
    result.rankingRows = { a: await rankingRows(a), b: await rankingRows(b) };
    result.white.endA = await whiteScreen(a);
    result.white.endB = await whiteScreen(b);
    await capture(a, dir, 'online-ranking-1440');
    await capture(b, dir, 'online-ranking-390');
    result.ok = result.rankingRows.a === 3 && result.rankingRows.b === 3;
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
  return result;
}

async function botMatch(browser, engine, dir, issues) {
  const result = { mode: 'computer', engine, white: {}, overflow390: {} };
  const ctx = await browser.newContext(contextOptions(engine, true));
  try {
    await ctx.addInitScript(maskSetup, SECRETS);
    const b = await loginAndEnter(ctx, accounts.b, dir, '390-bot', 'B', issues);
    await createRoom(b);
    await seatWithAccount(b);
    await addBots(b, 2);
    await capture(b, dir, 'bot-lobby-390');
    await startGame(b);
    result.humanActions = await playToEnd([{ page: b, seat: await mySeat(b), shot: '390' }], dir, 'bot');
    result.overflow390.ranking = await overflow(b);
    result.rankingRows = await rankingRows(b);
    result.white.end = await whiteScreen(b);
    await capture(b, dir, 'bot-ranking-390');
    result.ok = result.rankingRows === 3;
  } finally {
    await ctx.close();
  }
  return result;
}

const report = { startedAt: new Date().toISOString(), lobby: LOBBY, game: GAME_ORIGIN, engines: [] };
for (const engine of args.engines.split(',')) {
  const dir = `${args.out}/${engine}`;
  mkdirSync(dir, { recursive: true });
  const issues = { console: [], pageerror: [], requestfailed: [], http: [] };
  const entry = { engine, matches: [], issues };
  const browser = await ENGINES[engine].launch();
  try {
    for (const run of [onlineMatch, botMatch]) {
      const started = Date.now();
      try {
        entry.matches.push({ ...(await run(browser, engine, dir, issues)), seconds: Math.round((Date.now() - started) / 1000) });
      } catch (err) {
        entry.matches.push({ mode: run.name, ok: false, error: scrub(err.message), seconds: Math.round((Date.now() - started) / 1000) });
      }
      console.log(`${engine} ${entry.matches.at(-1).mode}: ${entry.matches.at(-1).ok ? 'PASS' : 'FAIL'} ${entry.matches.at(-1).error ?? ''}`);
    }
  } finally {
    await browser.close();
  }
  report.engines.push(entry);
  writeFileSync(`${args.out}/report.json`, JSON.stringify(report, null, 2));
}
report.finishedAt = new Date().toISOString();
writeFileSync(`${args.out}/report.json`, JSON.stringify(report, null, 2));
const failed = report.engines.flatMap((e) => e.matches).filter((m) => !m.ok);
console.log(failed.length ? `FAIL ${failed.length} 局` : 'ALL PASS');
process.exit(failed.length ? 1 : 0);
