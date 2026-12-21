import { useEffect, useMemo, useState } from 'react';
import { getJudge, getSpell, isBanned } from '../../shared/cards';
import { FOUL_COST, HAND_LIMIT, REFRESH_DRAW, TOTAL_ROUNDS, type CardInst, type ShuffleEvent, type Target } from '../../shared/types';
import type { GameView, SeatView } from '../../shared/view';
import type { RoomApi } from '../useRoom';
import { FighterColumn, JudgePanel, SeatPanel } from './Board';
import { Hand } from './Hand';
import { LogPanel } from './Panels';
import { resultKey, SettlementSheet } from './SettlementSheet';
import { ShuffleFx } from './ShuffleFx';
import { TableProps } from './TableProps';
import { IDLE, TARGET_HINT, targetFor, zoneOf, type Mode } from './selection';

const POSITIONS = ['bottom', 'left', 'top', 'right'] as const;
const PHASE_LABEL: Record<GameView['phase'], string> = {
  lobby: '等待開局',
  betting: '下注',
  casting: '施法',
  refresh: '補牌',
  finished: '結束',
};
const MAX_BET = 3;

interface Props {
  view: GameView;
  room: RoomApi;
  sound: boolean;
  shuffle: ShuffleEvent | null;
}

function targetLabel(view: GameView, t: Target, names: (s: number) => string): string {
  switch (t.kind) {
    case 'fighter':
      return `${t.index + 1} 號鬥士`;
    case 'player':
      return `玩家 ${names(t.seat)}`;
    case 'judge':
      return '裁判';
    case 'none':
      return '不需目標';
    case 'boardSpell': {
      const all = [...view.fighters.flatMap((f) => f.spells), ...(view.judge?.spells ?? []), ...view.seats.flatMap((s) => s?.zone ?? [])];
      const hit = all.find((s) => 'uid' in s && s.uid === t.uid);
      return hit && 'defId' in hit ? `場上的「${getSpell(hit.defId).name}」` : '場上咒語';
    }
  }
}

export function Table({ view, room, sound, shuffle }: Props) {
  const [mode, setMode] = useState<Mode>(IDLE);
  const [betPicks, setBetPicks] = useState<number[]>([]);
  const [refreshPicks, setRefreshPicks] = useState<ReadonlySet<string>>(new Set());
  const [dragZone, setDragZone] = useState<string | null>(null);
  /** 按了「窺視」、等玩家點一張要棄的手牌。 */
  const [peekPick, setPeekPick] = useState(false);

  const me = view.mySeat === null ? null : view.seats[view.mySeat];
  const names = useMemo(() => {
    const map = new Map(view.seats.flatMap((s) => (s ? [[s.seat, s.name] as const] : [])));
    return (seat: number) => map.get(seat) ?? `座位 ${seat + 1}`;
  }, [view.seats]);

  const settled = view.lastResult !== null && (view.phase === 'refresh' || view.phase === 'finished') ? view.lastResult : null;
  const settledKey = settled ? resultKey(settled) : null;
  /** 玩家關掉的那一場結算；新的一場結算出來會自動再開。 */
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const sheetOpen = settledKey !== null && dismissedKey !== settledKey;

  const myTurn = me !== null && view.turnSeat === me.seat;
  const canBet = view.phase === 'betting' && myTurn && view.myBet === null;
  const canCast = view.phase === 'casting' && myTurn && me !== null && !me.passed;
  const canRefresh = view.phase === 'refresh' && me !== null && !me.refreshed;

  useEffect(() => {
    setMode(IDLE);
    setPeekPick(false);
    setBetPicks([]);
    setRefreshPicks(new Set());
  }, [view.phase, view.round, view.turnSeat]);

  useEffect(() => {
    if (mode.kind !== 'idle' && !view.myHand.some((c) => c.uid === mode.uid)) setMode(IDLE);
  }, [view.myHand, mode]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMode(IDLE);
        setPeekPick(false);
        setBetPicks([]);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const judgeDef = view.judge ? getJudge(view.judge.defId) : null;
  const foulAllowed =
    mode.kind === 'cast' &&
    judgeDef !== null &&
    isBanned(getSpell(mode.defId), judgeDef) &&
    view.round === TOTAL_ROUNDS &&
    me !== null &&
    !me.foulUsed &&
    me.gold >= FOUL_COST;
  const banned = mode.kind === 'cast' && judgeDef !== null && isBanned(getSpell(mode.defId), judgeDef);

  function startCast(card: CardInst, zone: string | null = null, spellUid: string | null = null) {
    const def = getSpell(card.defId);
    const target = def.target === 'none' ? { kind: 'none' as const } : targetFor(card.defId, zone, spellUid);
    setPeekPick(false);
    setMode({ kind: 'cast', uid: card.uid, defId: card.defId, target, payFoul: false });
  }

  function selectCard(card: CardInst) {
    if (canCast && peekPick) {
      setPeekPick(false);
      setMode({ kind: 'peek', uid: card.uid, fighter: null });
    } else if (canCast) {
      if (mode.kind !== 'idle' && mode.uid === card.uid) setMode(IDLE);
      else startCast(card);
    } else if (canRefresh) {
      setRefreshPicks((prev) => {
        const next = new Set(prev);
        if (next.has(card.uid)) next.delete(card.uid);
        else next.add(card.uid);
        return next;
      });
    }
  }

  function pickZone(zone: string, spellUid: string | null) {
    if (mode.kind === 'cast') {
      const t = targetFor(mode.defId, zone, spellUid);
      if (t) setMode({ ...mode, target: t });
    } else if (mode.kind === 'peek') {
      const m = zone.match(/^fighter-(\d)$/);
      if (m) setMode({ ...mode, fighter: Number(m[1]) });
    }
  }

  function toggleBet(index: number) {
    setBetPicks((prev) => (prev.includes(index) ? prev.filter((n) => n !== index) : prev.length >= MAX_BET ? prev : [...prev, index]));
  }

  function confirm() {
    if (mode.kind === 'cast' && mode.target) {
      room.act({ type: 'cast', cardUid: mode.uid, target: mode.target, ...(mode.payFoul ? { payFoul: true } : {}) });
      setMode(IDLE);
    } else if (mode.kind === 'peek' && mode.fighter !== null) {
      room.act({ type: 'peek', discardUid: mode.uid, fighter: mode.fighter });
      setMode(IDLE);
    }
  }

  /** 下方座位：玩家看自己；觀戰者看座號最小的玩家。 */
  const bottom = me ?? view.seats.find((s): s is SeatView => s !== null) ?? null;
  const base = bottom?.seat ?? 0;
  const relative = (seat: number) => (seat - base + 4) % 4;
  const others = view.seats
    .filter((s): s is SeatView => s !== null && s.seat !== base)
    .sort((a, b) => relative(a.seat) - relative(b.seat));
  const positionOf = (seat: number) => (seat !== base && others.length === 1 ? 'top' : POSITIONS[relative(seat)]);
  const hint = room.dragHint && room.dragHint.seat !== view.mySeat && (room.dragHint.phase === 'lift' || room.dragHint.phase === 'move') ? room.dragHint : null;
  const highlight = dragZone ?? (mode.kind === 'cast' ? zoneOf(mode.target) : mode.kind === 'peek' && mode.fighter !== null ? `fighter-${mode.fighter}` : null);
  const zoneProps = { highlight, hint: hint?.zone ?? null, picking: mode.kind === 'cast' || mode.kind === 'peek', onPick: pickZone };
  const selected: ReadonlySet<string> = mode.kind !== 'idle' ? new Set([mode.uid]) : refreshPicks;
  const turnName = names(view.turnSeat);

  const seatPanel = (s: SeatView) => (
    <SeatPanel
      key={s.seat}
      seat={s}
      view={view}
      names={names}
      isTurn={(view.phase === 'betting' || view.phase === 'casting') && view.turnSeat === s.seat}
      position={positionOf(s.seat)}
      dragging={hint?.seat === s.seat}
      {...zoneProps}
    />
  );
  const refreshDraw = me ? Math.min(REFRESH_DRAW, HAND_LIMIT - (view.myHand.length - refreshPicks.size), view.deckCounts.spells) : 0;

  return (
    <main className="table" data-phase={view.phase}>
      <div className="tabletop">
        <div className="table-hud">
          <p className="hud-chip" data-testid="table-status">
            <b>
              第 {view.round}/{view.totalRounds} 場
            </b>
            <span className="round-dots" aria-hidden="true">
              {Array.from({ length: view.totalRounds }, (_, i) => (
                <i key={i} className={i < view.round ? 'on' : undefined} />
              ))}
            </span>
            <span>{PHASE_LABEL[view.phase]}</span>
            {(view.phase === 'betting' || view.phase === 'casting') && <span>輪到 {turnName}</span>}
          </p>
          <p className="hud-chip" data-testid="deck-status">
            <span>咒語牌庫 {view.deckCounts.spells}</span>
            <span>棄牌 {view.discard.length}</span>
          </p>
        </div>
        {shuffle && <ShuffleFx key={shuffle.seq} event={shuffle} />}
        <div className="opponents">{others.map(seatPanel)}</div>

        <div className="board">
          <JudgePanel view={view} names={names} {...zoneProps} />
          <div className="fighters" role="group" aria-label="五位鬥士">
            {view.fighters.map((f, i) => (
              <FighterColumn
                key={i}
                index={i}
                fighter={f}
                view={view}
                names={names}
                peek={view.myPeeks.find((p) => p.fighter === i)}
                betSelected={betPicks.includes(i)}
                betEnabled={canBet}
                onBetToggle={() => toggleBet(i)}
                {...zoneProps}
              />
            ))}
          </div>
        </div>
        <TableProps sound={sound} />

        <section className="me-area">
          {bottom && seatPanel(bottom)}
          <div className="me-tray">
            <div className="action panel" data-testid="action" aria-live="polite">
              {view.phase === 'betting' &&
                (canBet ? (
                  <>
                    <p>
                      <b>輪到你下注</b>：點鬥士上方的號碼卡，選 1–{MAX_BET} 個（單押 ×2、雙押 ×1、三押 ×½）。
                    </p>
                    <div className="row">
                      <span data-testid="bet-picks">{betPicks.length ? betPicks.map((n) => `#${n + 1}`).join(' ') : '尚未選號'}</span>
                      <button className="btn primary" disabled={betPicks.length === 0} onClick={() => room.act({ type: 'bet', fighters: betPicks })}>
                        確認下注
                      </button>
                    </div>
                  </>
                ) : view.myBet ? (
                  <p data-testid="my-bet">
                    你押了 {view.myBet.map((n) => `#${n + 1}`).join(' ')}（對手只看到數量）。等待 {turnName} 下注。
                  </p>
                ) : (
                  <p>等待 {turnName} 下注。</p>
                ))}

              {view.phase === 'casting' && (
                <>
                  {view.myBet && <p className="fine muted bet-recap">你押了 {view.myBet.map((n) => `#${n + 1}`).join(' ')}</p>}
                  {!canCast ? (
                    <p>{me?.passed ? '你已 PASS，等待其他人。' : `等待 ${turnName} 行動。`}</p>
                  ) : mode.kind === 'idle' ? (
                    <>
                      <p>
                        {peekPick ? (
                          <>
                            <b>窺視</b>：點一張要棄掉的手牌，再選一位鬥士。
                          </>
                        ) : (
                          <>
                            <b>輪到你</b>：點一張手牌，或直接拖到目標上。
                          </>
                        )}
                      </p>
                      <div className="action-buttons">
                        <button className="btn pass-btn" onClick={() => room.act({ type: 'pass' })} data-testid="pass">
                          略過<small>PASS</small>
                        </button>
                        <button
                          className="btn peek-btn"
                          aria-pressed={peekPick}
                          disabled={view.myHand.length === 0}
                          onClick={() => setPeekPick((v) => !v)}
                          data-testid="peek"
                        >
                          {peekPick ? '取消窺視' : '窺視'}
                          <small>{peekPick ? '改回施法' : '棄一張手牌'}</small>
                        </button>
                      </div>
                    </>
                  ) : mode.kind === 'cast' ? (
                    <>
                      <p>
                        施放「{getSpell(mode.defId).name}」→{' '}
                        <b data-testid="cast-target">{mode.target ? targetLabel(view, mode.target, names) : TARGET_HINT[getSpell(mode.defId).target]}</b>
                      </p>
                      {banned && (
                        <label className="toggle">
                          <input
                            type="checkbox"
                            checked={mode.payFoul}
                            disabled={!foulAllowed}
                            onChange={(e) => setMode({ ...mode, payFoul: e.target.checked })}
                          />
                          裁判禁止此咒語{foulAllowed ? `：付 ${FOUL_COST} 金幣違規使用` : '（第三場、每人一次、需 2 金幣才可違規）'}
                        </label>
                      )}
                      <div className="row">
                        <button className="btn primary" disabled={!mode.target || (banned && !mode.payFoul)} onClick={confirm} data-testid="confirm-cast">
                          確認施放
                        </button>
                        <button className="btn" onClick={() => setMode({ kind: 'peek', uid: mode.uid, fighter: null })}>
                          改為窺視（棄這張）
                        </button>
                        <button className="btn" onClick={() => setMode(IDLE)}>
                          取消
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>
                        棄「{getSpell(view.myHand.find((c) => c.uid === mode.uid)?.defId ?? '').name}」窺視 →{' '}
                        <b>{mode.fighter === null ? '選一位鬥士' : `${mode.fighter + 1} 號鬥士`}</b>
                      </p>
                      <div className="row">
                        <button className="btn primary" disabled={mode.fighter === null} onClick={confirm} data-testid="confirm-peek">
                          確認窺視
                        </button>
                        <button className="btn" onClick={() => setMode(IDLE)}>
                          取消
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              {view.phase === 'refresh' &&
                (canRefresh ? (
                  <>
                    <p>
                      <b>補牌</b>：點選要棄的手牌（可不棄），之後補至多 {REFRESH_DRAW} 張，手牌上限 {HAND_LIMIT}。
                    </p>
                    <button
                      className="btn primary"
                      data-testid="confirm-refresh"
                      onClick={() => room.act({ type: 'refresh', discardUids: [...refreshPicks] })}
                    >
                      棄 {refreshPicks.size} 張、補 {Math.max(0, refreshDraw)} 張
                    </button>
                  </>
                ) : (
                  <p>等待其他人補牌。</p>
                ))}

              {view.phase === 'finished' && <p>遊戲結束。</p>}
              {settled && !sheetOpen && (
                <button className="btn" data-testid="result-open" onClick={() => setDismissedKey(null)}>
                  {view.phase === 'finished' ? '查看最終結果' : `查看第 ${settled.round} 場結算`}
                </button>
              )}
            </div>

            {me && (
              <Hand
                cards={view.myHand}
                selected={selected}
                draggable={canCast}
                onSelect={selectCard}
                onDragStart={() => room.drag('lift', null)}
                onDragZone={(zone) => {
                  setDragZone(zone);
                  room.drag('move', zone);
                }}
                onDrop={(card, zone, spellUid) => {
                  setDragZone(null);
                  room.drag('drop', zone);
                  startCast(card, zone, spellUid);
                }}
                onDragCancel={() => {
                  setDragZone(null);
                  room.drag('cancel', null);
                }}
              />
            )}
          </div>
        </section>
      </div>

      <aside className="side">
        <LogPanel view={view} />
      </aside>
      {settled && sheetOpen && <SettlementSheet result={settled} view={view} names={names} onClose={() => setDismissedKey(settledKey)} onRematch={room.rematch} />}
    </main>
  );
}
