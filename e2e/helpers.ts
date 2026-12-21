import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { getJudge, getSpell, isBanned, type TargetKind } from '../src/shared/cards';

export const SHOTS = 'docs/images';
export const NAMES = ['艾琳', '博爾', '卡司', '黛安'];

export interface Player {
  ctx: BrowserContext;
  page: Page;
  name: string;
  seat: number;
  frames: string[];
}

export async function openPlayer(
  browser: Browser,
  url: string,
  name: string,
  viewport?: { width: number; height: number },
  device: { hasTouch?: boolean } = {},
): Promise<Player> {
  const ctx = await browser.newContext({ viewport: viewport ?? { width: 1440, height: 960 }, ...device });
  const page = await ctx.newPage();
  const frames: string[] = [];
  page.on('websocket', (ws) => ws.on('framereceived', (f) => typeof f.payload === 'string' && frames.push(f.payload)));
  await page.goto(url);
  return { ctx, page, name, seat: -1, frames };
}

export async function sit(p: Player): Promise<void> {
  await p.page.locator('#nick').fill(p.name);
  await p.page.getByRole('button', { name: '入座' }).click();
  await expect(p.page.getByRole('button', { name: '我準備好了' })).toBeVisible();
}

export async function createRoom(page: Page): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: '建立房間' }).click();
  await page.waitForURL(/\/r\/[A-Za-z0-9]{6}$/);
  return page.url();
}

export async function mySeat(page: Page): Promise<number> {
  const id = await page.locator('section.seat:has(.tag.me)').getAttribute('data-testid');
  return Number(id?.replace('seat-', ''));
}

export function phaseOf(page: Page): Promise<string | null> {
  return page.locator('main.table').getAttribute('data-phase');
}

/** 找出畫面上顯示「輪到你」的玩家。 */
export async function whoseTurn(players: Player[], marker: (p: Page) => Promise<boolean>): Promise<Player> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    for (const p of players) if (await marker(p.page)) return p;
    await players[0].page.waitForTimeout(100);
  }
  throw new Error('沒有任何玩家輪到行動');
}

export const canBet = (page: Page) => page.getByText('輪到你下注').isVisible();
export const canCast = (page: Page) => page.getByTestId('pass').isVisible();

/** 解析某頁收到的所有 state 訊息。 */
export function stateViews(p: Player): Array<Record<string, unknown>> {
  return p.frames
    .map((f) => {
      try {
        return JSON.parse(f) as { t: string; view?: Record<string, unknown> };
      } catch {
        return null;
      }
    })
    .filter((m): m is { t: string; view: Record<string, unknown> } => m?.t === 'state' && !!m.view)
    .map((m) => m.view);
}

/** 結算對話框開著時按「前往補牌」關掉它。 */
export async function closeResult(page: Page): Promise<void> {
  const close = page.getByTestId('result-close');
  if (await close.isVisible()) {
    await close.click();
    await expect(page.getByTestId('round-result')).toHaveCount(0);
  }
}

/** 自動推進：輪到誰就 PASS／下注／補牌，直到出現排名。 */
export async function playToEnd(players: Player[], budgetMs = 150_000): Promise<void> {
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    if (await players[0].page.getByTestId('ranking').isVisible()) return;
    let acted = false;
    for (const p of players) {
      const page = p.page;
      if (await canBet(page)) {
        await page.getByTestId(`number-${(p.seat % 5) + 1}`).click();
        await page.getByRole('button', { name: '確認下注' }).click();
        await expect(page.getByText('輪到你下注')).toHaveCount(0);
        acted = true;
      } else if (await canCast(page)) {
        await page.getByTestId('pass').click();
        await expect(page.getByTestId('pass')).toHaveCount(0);
        acted = true;
      } else if (await page.getByTestId('confirm-refresh').isVisible()) {
        await closeResult(page);
        await page.getByTestId('confirm-refresh').click();
        await expect(page.getByTestId('confirm-refresh')).toHaveCount(0);
        acted = true;
      }
      if (acted) {
        await expect(page.getByTestId('toast')).toHaveCount(0);
        break;
      }
    }
    await players[0].page.waitForTimeout(acted ? 120 : 200);
  }
  throw new Error('對局未在時限內結束');
}

/** 依最新狀態的裁判判斷這張咒語能否不違規施放到指定種類的目標。 */
export function castableOn(p: Player, defId: string, target: TargetKind): boolean {
  const judgeId = (stateViews(p).at(-1)?.judge as { defId: string } | null | undefined)?.defId;
  const spell = getSpell(defId);
  return spell.target === target && (judgeId === undefined || !isBanned(spell, getJudge(judgeId)));
}

/** 關掉玩家分頁後用同一個瀏覽器環境重開房間網址，等連線恢復。 */
export async function reopen(p: Player, url: string): Promise<void> {
  p.page = await p.ctx.newPage();
  p.frames = [];
  const frames = p.frames;
  p.page.on('websocket', (ws) => ws.on('framereceived', (f) => typeof f.payload === 'string' && frames.push(f.payload)));
  await p.page.goto(url);
  await expect(p.page.getByTestId('conn')).toHaveAttribute('data-status', 'open');
}

/** 元素中心點最上層是自己時回傳 null，否則回傳蓋住它的元素描述。 */
export function coveredBy(l: Locator): Promise<string | null> {
  return l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (hit && (hit === el || el.contains(hit))) return null;
    if (!hit) return 'nothing';
    const hr = hit.getBoundingClientRect();
    return `<${hit.tagName.toLowerCase()} class="${hit.className}"> at y=${Math.round(hr.y)} h=${Math.round(hr.height)}; self y=${Math.round(r.y)} h=${Math.round(r.height)}`;
  });
}

/**
 * 手機第一屏（捲動在頂端）：五欄號碼卡、鬥士卡與魔力列都在底部托盤上方且沒被蓋住，
 * 自己的座位、行動面板與手牌在視窗內。回傳量到的數值供報告註記。
 */
export async function expectMobileFirstView(page: Page, tag: string): Promise<string> {
  const vh = page.viewportSize()!.height;
  await page.evaluate(() => window.scrollTo(0, 0));
  const trayTop = (await page.locator('.me-area').boundingBox())!.y;
  let lowest = 0;
  for (let i = 0; i < 5; i++) {
    const col = page.getByTestId(`fighter-${i}`);
    for (const part of [col.locator('.card.number'), col.locator('.card.fighter'), col.locator('.mana-line')]) {
      const box = (await part.boundingBox())!;
      lowest = Math.max(lowest, box.y + box.height);
      expect(box.y + box.height, `${tag} ${i + 1} 號欄下緣 vs 托盤上緣 ${trayTop}`).toBeLessThanOrEqual(trayTop);
      expect(await coveredBy(part), `${tag} ${i + 1} 號欄被蓋住`).toBeNull();
    }
  }
  const bottoms = await page.locator('.me-area > .seat, [data-testid=action], .me-tray .hand-slot:first-child .hand-card').evaluateAll((els) =>
    els.map((e) => e.getBoundingClientRect().bottom),
  );
  for (const b of bottoms) expect(b, `${tag} 自己的座位、行動面板與手牌在視窗內`).toBeLessThanOrEqual(vh);
  return `${tag}：鬥士欄最低 ${Math.round(lowest)}px，托盤上緣 ${Math.round(trayTop)}px`;
}
