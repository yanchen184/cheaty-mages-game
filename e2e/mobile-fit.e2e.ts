import { expect, test, type Page } from '@playwright/test';
import type { ServerMessage } from '../src/shared/protocol';
import type { GameAction, GameState } from '../src/shared/types';
import { viewFor } from '../src/shared/view';
import { act, betAll, newGame, passAll, setHand } from '../tests/helpers';
import { expectMobileFirstView, SHOTS } from './helpers';

/** 玩家名上限 20 字。 */
const LONG_NAME = '超級長的玩家名字測試用超級長的玩家名字';
/** 1 號位放名字最長的鬥士「果凍史萊姆」，裁判用名字最長的「看熱鬧的觀眾代表」。 */
const LINEUP = {
  fighters: ['wyrm', 'slime', 'knight', 'minotaur', 'wolf', 'golem', 'lich', 'archer', 'wisp', 'imp'],
  judges: ['fan', 'iron', 'elder', 'novice', 'warden', 'nun', 'open', 'boss'],
};

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** 自己坐最後一位，其他座位是電腦玩家（名字「電腦 N」並帶「電腦」標籤）。 */
function withBots(s: GameState, me: number): GameState {
  const next = structuredClone(s);
  next.seats.forEach((seat, i) => {
    if (!seat || i === me) return;
    seat.name = `電腦 ${i + 1}`;
    seat.bot = true;
  });
  return next;
}

function renamed(s: GameState, seat: number, name: string): GameState {
  const next = structuredClone(s);
  next.seats[seat]!.name = name;
  return next;
}

/** 下注輪到自己：前面的座位都已下注。 */
function bettingState(players: number): GameState {
  const me = players - 1;
  let s = newGame(players, LINEUP);
  for (let seat = 0; seat < me; seat++) s = act(s, seat, { type: 'bet', fighters: [seat] });
  return withBots(s, me);
}

/** 施法輪到自己（4 人桌坐 3 號）：自己身上兩張咒語、2 號鬥士一張；0 號對手名字 20 字。 */
function castingState(): GameState {
  let s = betAll(newGame(4, LINEUP), {});
  const casts: [number, string, Extract<GameAction, { type: 'cast' }>['target']][] = [
    [0, 'fortune', { kind: 'player', seat: 3 }],
    [1, 'jinx', { kind: 'player', seat: 3 }],
    [2, 'cheer', { kind: 'fighter', index: 1 }],
  ];
  for (const [seat, defId, target] of casts) {
    s = setHand(s, seat, [defId, ...s.seats[seat]!.hand.slice(1).map((c) => c.defId)]);
    s = act(s, seat, { type: 'cast', cardUid: `s${seat}-0`, target });
  }
  return renamed(withBots(s, 3), 0, LONG_NAME);
}

/** 一場結束、結算明細打開：0 號對手名字 20 字。 */
function settleState(): GameState {
  return renamed(withBots(passAll(betAll(newGame(4, LINEUP), { 0: [1], 1: [0], 2: [2], 3: [1, 3] })), 3), 0, LONG_NAME);
}

/** 以 WebSocket 攔截餵入固定的對局狀態，不連真實伺服器。 */
async function openWithState(page: Page, state: GameState, me: number): Promise<void> {
  await page.routeWebSocket(/\/ws\//, (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { t: string };
      if (msg.t !== 'hello') return;
      const welcome: ServerMessage = { t: 'welcome', seat: me, token: null };
      const view: ServerMessage = { t: 'state', view: viewFor(state, me) };
      ws.send(JSON.stringify(welcome));
      ws.send(JSON.stringify(view));
    });
  });
  await page.goto('/r/FTTEST');
  await expect(page.locator('main.table')).toHaveAttribute('data-phase', state.phase);
  await page.getByTestId('hand').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}

interface NameFit {
  text: string;
  /** 文字寬度超出自身方塊（被裁切或省略）。 */
  clipped: boolean;
  /** 以行高計的行數。 */
  lines: number;
  /** 超出所屬座位或卡片的左右邊界。 */
  outside: boolean;
}

async function measureNames(page: Page, selector: string, boxSelector: string): Promise<NameFit[]> {
  return page.locator(selector).evaluateAll(
    (els, boxSel) =>
      els.map((el) => {
        const e = el as HTMLElement;
        const lh = parseFloat(getComputedStyle(e).lineHeight);
        const r = e.getBoundingClientRect();
        const box = e.closest(boxSel)!.getBoundingClientRect();
        return {
          text: e.textContent ?? '',
          clipped: e.scrollWidth > e.clientWidth + 1,
          lines: Math.round(r.height / lh),
          outside: r.left < box.left - 1 || r.right > box.right + 1,
        };
      }),
    boxSelector,
  );
}

/** 鬥士名單行完整；裁判名最多兩行；對手名完整、不超出座位；頁面沒有水平溢出。 */
async function expectNamesFit(page: Page, tag: string, opponents: string[]): Promise<void> {
  for (const f of await measureNames(page, '.card.fighter .card-name', '.fighter-col')) {
    expect(f, `${tag} 鬥士名「${f.text}」單行不裁切`).toMatchObject({ clipped: false, lines: 1, outside: false });
  }
  const [judge] = await measureNames(page, '.judge-card .card-name', '.judge');
  expect(judge!.clipped, `${tag} 裁判名不裁切`).toBe(false);
  expect(judge!.lines, `${tag} 裁判名「${judge!.text}」最多兩行`).toBeLessThanOrEqual(2);
  const seats = await measureNames(page, '.opponents .seat-name-text', '.seat');
  expect(seats.map((s) => s.text)).toEqual(opponents);
  for (const s of seats) expect(s, `${tag} 對手名「${s.text}」完整顯示`).toMatchObject({ clipped: false, outside: false });
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflowX, `${tag} 沒有水平溢出`).toBeLessThanOrEqual(0);
}

test.describe('手機 390 牌桌版面', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  for (const players of [2, 3, 4]) {
    test(`${players} 人桌下注中：自己座位、五欄號碼卡與鬥士卡同在第一屏，長名不折行、對手名完整`, async ({ page }) => {
      const me = players - 1;
      await openWithState(page, bettingState(players), me);
      const note = await expectMobileFirstView(page, `390 ${players} 人下注`);
      for (const id of [`gold-${me}`, `handcount-${me}`, `betcount-${me}`]) {
        await expect(page.getByTestId(id), `${id} 不捲動就看得到`).toBeInViewport({ ratio: 1 });
      }
      await expectNamesFit(
        page,
        `390 ${players} 人`,
        Array.from({ length: me }, (_, i) => `電腦 ${i + 1}`),
      );
      test.info().annotations.push({ type: 'measure', description: note });
      if (players === 4) await page.screenshot({ path: `${SHOTS}/mobile-fit-betting-390.png` });
    });
  }

  test('施法中：自己身上有咒語時座位仍在第一屏，20 字對手名完整顯示', async ({ page }) => {
    await openWithState(page, castingState(), 3);
    await expectMobileFirstView(page, '390 施法');
    await expect(page.getByTestId('seat-3').locator('.seat-zone .card.placed')).toHaveCount(2);
    await expect(page.getByTestId('gold-3')).toBeInViewport({ ratio: 1 });
    await expectNamesFit(page, '390 施法', [LONG_NAME, '電腦 2', '電腦 3']);
    await page.screenshot({ path: `${SHOTS}/mobile-fit-casting-390.png` });
  });

  test('結算明細：鬥士名、裁判名與玩家名不裁切、不水平溢出', async ({ page }) => {
    await openWithState(page, settleState(), 3);
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(LONG_NAME);
    await expect(sheet).toContainText('果凍史萊姆');
    await expect(sheet).toContainText('看熱鬧的觀眾代表');
    const clipped = await sheet.evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>('*')]
        .filter((e) => e.children.length === 0 && (e.textContent ?? '').trim() !== '' && e.scrollWidth > e.clientWidth + 1)
        .filter((e) => getComputedStyle(e).overflowX !== 'visible')
        .map((e) => e.textContent),
    );
    expect(clipped, '結算明細沒有被裁切的文字').toEqual([]);
    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/mobile-fit-settle-390.png` });
  });
});

test.describe('桌機 1440 牌桌版面', () => {
  test.use({ viewport: DESKTOP });

  test('長名同樣單行不截斷、玩家名完整', async ({ page }) => {
    await openWithState(page, castingState(), 3);
    for (const f of await measureNames(page, '.card.fighter .card-name', '.fighter-col')) {
      expect(f, `1440 鬥士名「${f.text}」`).toMatchObject({ clipped: false, lines: 1, outside: false });
    }
    const [judge] = await measureNames(page, '.judge-card .card-name', '.judge');
    expect(judge!.lines).toBeLessThanOrEqual(2);
    const names = await page.locator('.seat .seat-name-text').evaluateAll((els) =>
      els.map((e) => ({ text: e.textContent, clipped: (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1 })),
    );
    expect(names.map((n) => n.text)).toContain(LONG_NAME);
    for (const n of names) expect(n, `1440 玩家名「${n.text}」`).toMatchObject({ clipped: false });
  });
});
