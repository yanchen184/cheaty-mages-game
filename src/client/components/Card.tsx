import type { HTMLAttributes } from 'react';
import { getFighter, getSpell, TYPE_LABEL } from '../../shared/cards';
import type { SpellView } from '../../shared/view';
import { CardInfoButton } from './CardDetail';
import { nameFitStyle } from '../nameFit';

const SEAT_HUES = ['#d9534f', '#3b82c4', '#3aa76d', '#c08a1e'];

export function seatColor(seat: number): string {
  return SEAT_HUES[seat % SEAT_HUES.length];
}

type DivProps = HTMLAttributes<HTMLDivElement>;

/** 卡面插畫層，疊在文字之下；圖檔位於 public/art。 */
function CardArt({ src }: { src: string }) {
  return <div className="card-art" style={{ backgroundImage: `url(${src})` }} aria-hidden />;
}

export function SpellFace({ defId, className = '', ...rest }: { defId: string } & DivProps) {
  const def = getSpell(defId);
  return (
    <div className={`card spell type-${def.type} ${def.forbidden ? 'forbidden' : ''} ${className}`} {...rest}>
      <CardArt src={`/art/spells/${defId}.webp`} />
      <div className="card-head">
        <span className="mana" title="魔力">
          {def.mana}
        </span>
        <span className="type">{TYPE_LABEL[def.type]}</span>
      </div>
      <div className="card-name">{def.name}</div>
      <div className="card-text">{def.text}</div>
      <div className="card-foot">
        {def.forbidden && <span className="badge danger">禁咒</span>}
        {def.enduring && <span className="badge">持續</span>}
      </div>
    </div>
  );
}

export function CardBack({ ownerSeat, className = '', ...rest }: { ownerSeat?: number } & DivProps) {
  return (
    <div
      className={`card back ${className}`}
      style={ownerSeat === undefined ? undefined : { borderColor: seatColor(ownerSeat) }}
      aria-label="覆蓋的咒語"
      {...rest}
    />
  );
}

/** 鬥士區、裁判區、玩家咒語區裡的一張咒語。 */
export function PlacedSpell({ spell, names, focusable = false }: { spell: SpellView; names: (seat: number) => string; focusable?: boolean }) {
  return (
    <div className="placed-slot">
      <PlacedCard spell={spell} names={names} focusable={focusable} />
      <PlacedInfo spell={spell} owner={names(spell.ownerSeat)} />
    </div>
  );
}

function PlacedCard({ spell, names, focusable }: { spell: SpellView; names: (seat: number) => string; focusable: boolean }) {
  const owner = names(spell.ownerSeat);
  if (spell.faceDown && !('mine' in spell)) {
    return <CardBack ownerSeat={spell.ownerSeat} className="placed" title={`${owner} 覆蓋的咒語`} />;
  }
  if (spell.faceDown) {
    return (
      <SpellFace
        defId={spell.defId}
        className="placed mine-hidden"
        style={{ borderColor: seatColor(spell.ownerSeat) }}
        title={`你覆蓋的咒語（其他人看不到內容）：${getSpell(spell.defId).text}`}
      />
    );
  }
  return (
    <SpellFace
      defId={spell.defId}
      className={`placed ${spell.foul ? 'foul' : ''}`}
      style={{ borderColor: seatColor(spell.ownerSeat) }}
      data-spell-uid={spell.uid}
      tabIndex={focusable ? 0 : undefined}
      aria-label={focusable ? `${getSpell(spell.defId).name}（${owner} 施放）` : undefined}
      title={`${owner} 施放${spell.foul ? '（違規）' : ''}：${getSpell(spell.defId).text}`}
    />
  );
}

/** 已打出咒語的詳情鈕。他人的覆蓋牌只帶施放者，不帶牌的 id。 */
function PlacedInfo({ spell, owner }: { spell: SpellView; owner: string }) {
  if (spell.faceDown && !('mine' in spell)) {
    return <CardInfoButton kind="hidden" context={`${owner} 覆蓋`} className="placed-info" />;
  }
  if (spell.faceDown) {
    return (
      <CardInfoButton
        kind="spell"
        defId={spell.defId}
        context="你覆蓋的咒語，其他玩家看不到內容"
        className="placed-info"
      />
    );
  }
  return (
    <CardInfoButton
      kind="spell"
      defId={spell.defId}
      context={`${owner} 施放${spell.foul ? '（違規）' : ''}`}
      className="placed-info"
    />
  );
}

export function FighterFace({ defId, ejected }: { defId: string; ejected: boolean }) {
  const f = getFighter(defId);
  return (
    <div className={`card fighter ${ejected ? 'ejected' : ''}`}>
      <CardArt src={`/art/fighters/${defId}.webp`} />
      <div className="card-head">
        <span className="power" title="基礎戰力">
          {f.power}
        </span>
        <span className="prize" title="獎金倍率基數">
          ¥{f.prize}
        </span>
      </div>
      <div className="card-name" style={nameFitStyle(f.name)}>
        {f.name}
      </div>
      <div className="card-text">{f.ability || ' '}</div>
      {ejected && <div className="stamp">退場</div>}
    </div>
  );
}

export function NumberCard({ n, selected, onClick, disabled }: { n: number; selected: boolean; onClick?: () => void; disabled?: boolean }) {
  if (disabled) {
    return (
      <div className={`card number ${selected ? 'selected' : ''}`} data-testid={`number-${n}`}>
        {n}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`card number ${selected ? 'selected' : ''}`}
      aria-pressed={selected}
      aria-label={`號碼 ${n}`}
      onClick={onClick}
      data-testid={`number-${n}`}
    >
      {n}
    </button>
  );
}
