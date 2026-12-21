import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { getJudge, getSpell, JUDGEMENT_LABEL } from '../../shared/cards';
import { HAND_LIMIT, type Peek } from '../../shared/types';
import type { FighterView, GameView, SeatView, SpellView } from '../../shared/view';
import { FighterFace, NumberCard, PlacedSpell, seatColor } from './Card';
import { CardInfoButton } from './CardDetail';
import { nameFitStyle } from '../nameFit';

type Names = (seat: number) => string;

interface ZoneProps {
  zone: string;
  highlight: string | null;
  hint: string | null;
  /** 正在選施法或窺視目標；區域與正面咒語可用鍵盤聚焦與選取。 */
  picking: boolean;
  onPick(zone: string, spellUid: string | null): void;
}

function zoneClass(zone: string, { highlight, hint }: Pick<ZoneProps, 'highlight' | 'hint'>): string {
  return `${highlight === zone ? 'zone-target' : ''} ${hint === zone ? 'drag-hint' : ''}`;
}

function spellUidOf(target: EventTarget): string | null {
  return (target as HTMLElement).closest<HTMLElement>('[data-spell-uid]')?.dataset.spellUid ?? null;
}

/** 點擊區域，或選目標時在區域／正面咒語上按 Enter、空白鍵，回報區域與選到的正面咒語。 */
function pickProps(zone: string, { picking, onPick }: Pick<ZoneProps, 'picking' | 'onPick'>) {
  return {
    onClick: (e: MouseEvent<HTMLElement>) => onPick(zone, spellUidOf(e.target)),
    ...(picking && {
      tabIndex: 0,
      role: 'button',
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        onPick(zone, spellUidOf(e.target));
      },
    }),
  };
}

/** 覆蓋張數＋可見魔力（覆蓋牌的魔力不可見）。 */
function manaSummary(spells: SpellView[]): { visible: number; hidden: number } {
  let visible = 0;
  let hidden = 0;
  for (const s of spells) {
    if (!s.faceDown) visible += getSpell(s.defId).mana;
    else hidden += 1;
  }
  return { visible, hidden };
}

/** 真人用 1–4 號頭像、電腦用 5–6 號，依座號固定。 */
export function avatarOf(seat: Pick<SeatView, 'seat' | 'bot'>): string {
  const n = seat.bot ? 5 + (seat.seat % 2) : 1 + (seat.seat % 4);
  return `/art/avatars/avatar-${n}.webp`;
}

/** 對手手牌只公開張數：畫成同數量的牌背扇形。 */
function CardBacks({ seat, count, lifted }: { seat: number; count: number; lifted: boolean }) {
  const n = Math.min(count, HAND_LIMIT);
  return (
    <div
      className={`mini-backs ${lifted ? 'lifted' : ''}`}
      data-testid={`backs-${seat}`}
      style={{ '--mid': (n - 1) / 2 } as CSSProperties}
      aria-hidden="true"
    >
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="mini-back" style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  );
}

export function SeatPanel({
  seat,
  view,
  names,
  isTurn,
  position,
  dragging,
  ...zp
}: {
  seat: SeatView;
  view: GameView;
  names: Names;
  isTurn: boolean;
  position: 'top' | 'left' | 'right' | 'bottom';
  dragging: boolean;
} & Omit<ZoneProps, 'zone'>) {
  const zone = `player-${seat.seat}`;
  const isMe = seat.seat === view.mySeat;
  return (
    <section
      className={`seat seat-${position} ${isTurn ? 'turn' : ''} ${seat.connected ? '' : 'offline'} ${zoneClass(zone, zp)}`}
      style={{ '--seat': seatColor(seat.seat) } as CSSProperties}
      data-zone={zone}
      data-testid={`seat-${seat.seat}`}
      {...pickProps(zone, zp)}
      aria-label={`${seat.name} 的座位`}
    >
      <div className="seat-id">
        <img className="avatar" src={avatarOf(seat)} alt="" width={64} height={64} draggable={false} />
        <div className="seat-info">
          <header className="seat-head">
            <span className="seat-name" title={seat.name}>
              <span className="seat-name-text" style={nameFitStyle(seat.name)}>
                {seat.name}
              </span>
              {isMe && <span className="tag me">你</span>}
              {seat.bot && <span className="tag bot">電腦</span>}
            </span>
            {isTurn && <span className="tag turn-tag">行動中</span>}
            {seat.bot && !view.paused && !dragging && (isTurn || (view.phase === 'refresh' && !seat.refreshed)) && (
              <span className="tag thinking" data-testid={`thinking-${seat.seat}`}>
                思考中…
              </span>
            )}
            {!seat.connected && <span className="tag off">離線</span>}
            {seat.passed && view.phase === 'casting' && <span className="tag">PASS</span>}
            {view.phase === 'refresh' && seat.refreshed && <span className="tag ok">已補牌</span>}
          </header>
          <dl className="seat-stats">
            <div>
              <dt>金幣</dt>
              <dd data-testid={`gold-${seat.seat}`}>{seat.gold}</dd>
            </div>
            <div>
              <dt>手牌</dt>
              <dd data-testid={`handcount-${seat.seat}`}>{seat.handCount}</dd>
            </div>
            <div>
              <dt>押注</dt>
              <dd data-testid={`betcount-${seat.seat}`}>{seat.betCount === null ? '—' : `${seat.betCount} 個`}</dd>
            </div>
          </dl>
        </div>
      </div>
      {!isMe && <CardBacks seat={seat.seat} count={seat.handCount} lifted={dragging} />}
      {!isMe && seat.zone.length > 1 && (
        <span className="zone-count" data-testid={`zonecount-${seat.seat}`} aria-label={`${seat.name} 身上有 ${seat.zone.length} 張咒語`}>
          咒語 {seat.zone.length}
        </span>
      )}
      {dragging && <p className="drag-note" data-testid={`dragging-${seat.seat}`}>{seat.name} 正在拿牌…</p>}
      <div className={`spell-row seat-zone ${seat.zone.length === 0 ? 'empty' : ''}`}>
        <span className="zone-label">咒語區</span>
        {seat.zone.map((s, i) => (
          <PlacedSpell key={'uid' in s ? s.uid : `h${i}`} spell={s} names={names} focusable={zp.picking} />
        ))}
      </div>
    </section>
  );
}

export function FighterColumn({
  index,
  fighter,
  view,
  names,
  peek,
  betSelected,
  onBetToggle,
  betEnabled,
  ...zp
}: {
  index: number;
  fighter: FighterView;
  view: GameView;
  names: Names;
  peek: Peek | undefined;
  betSelected: boolean;
  betEnabled: boolean;
  onBetToggle(): void;
} & Omit<ZoneProps, 'zone'>) {
  const zone = `fighter-${index}`;
  const { visible, hidden } = manaSummary(fighter.spells);
  const limit = view.judge?.manaLimit;
  const myBetHere = view.myBet?.includes(index) ?? false;
  return (
    <section
      className={`fighter-col ${fighter.ejected ? 'is-ejected' : ''} ${myBetHere ? 'my-bet' : ''} ${zoneClass(zone, zp)}`}
      data-zone={zone}
      data-testid={`fighter-${index}`}
      {...pickProps(zone, zp)}
      aria-label={`${index + 1} 號鬥士`}
    >
      <NumberCard
        n={index + 1}
        selected={betSelected || myBetHere}
        disabled={!betEnabled}
        onClick={betEnabled ? onBetToggle : undefined}
      />
      <div className="card-slot">
        <FighterFace defId={fighter.defId} ejected={fighter.ejected} />
        <CardInfoButton kind="fighter" defId={fighter.defId} />
      </div>
      <p className="mana-line" title="正面咒語魔力合計；覆蓋牌魔力看不到">
        魔力 {visible}
        {hidden > 0 && ` ＋ 覆蓋 ${hidden} 張`}
        {limit !== undefined && <span className="muted"> / <span className="mana-limit-word">上限 </span>{limit}</span>}
      </p>
      {peek && (
        <p className="peek-line" data-testid={`peek-${index}`}>
          你窺視過：{peek.cards.length ? peek.cards.map((id) => getSpell(id).name).join('、') : '沒有覆蓋牌'}
        </p>
      )}
      <div className="spell-stack">
        {fighter.spells.map((s, i) => (
          <PlacedSpell key={'uid' in s ? s.uid : `h${i}`} spell={s} names={names} focusable={zp.picking} />
        ))}
      </div>
    </section>
  );
}

export function JudgePanel({ view, names, ...zp }: { view: GameView; names: Names } & Omit<ZoneProps, 'zone'>) {
  if (!view.judge) return null;
  const j = getJudge(view.judge.defId);
  return (
    <section className={`judge ${zoneClass('judge', zp)}`} data-zone="judge" data-testid="judge" {...pickProps('judge', zp)} aria-label="裁判">
      <div className="card judge-card">
        <img className="judge-art" src={`/art/judges/${view.judge.defId}.webp`} alt="" width={88} height={124} />
        <span className="judge-label">裁判</span>
        <strong className="card-name" style={nameFitStyle(j.name)}>
          {j.name}
        </strong>
      </div>
      <p className="judge-rule">
        魔力上限 <b data-testid="mana-limit">{view.judge.manaLimit}</b>・超過即{JUDGEMENT_LABEL[j.judgement]}
      </p>
      {j.text && <p className="judge-text">{j.text}</p>}
      {view.judge.spells.length > 0 && (
        <div className="spell-row">
          {view.judge.spells.map((s, i) => (
            <PlacedSpell key={'uid' in s ? s.uid : `h${i}`} spell={s} names={names} focusable={zp.picking} />
          ))}
        </div>
      )}
    </section>
  );
}
