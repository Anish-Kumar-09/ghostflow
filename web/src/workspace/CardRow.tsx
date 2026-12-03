import type { ParameterSpec } from '@reality-twin/api/shared/parameters';
import { displayNumber, cardRows, type CardChange, type CardKind, type DeckCard } from '../twin/deck.ts';
import type { ScrubRange } from '../twin/scrub.ts';
import { cardLit, useActive } from './active.ts';
import { ScrubChip } from './ScrubChip.tsx';

/** What each type letter of a card stands for, for the badge's tooltip. */
const KIND_NAMES: Readonly<Record<CardKind, string>> = {
  L: 'level',
  R: 'rate',
  A: 'auxiliary',
  C: 'constant',
  N: 'initial value',
  T: 'table',
};

/** The five blanks of columns 2 to 6: an equation starts at column 7, as on a punched card. */
const BLANKS = ' '.repeat(5);

export interface CardRowProps {
  readonly card: DeckCard;
  /** Present for the four Levers: the chip that stands for the value of the constant. */
  readonly chip?: { readonly spec: ParameterSpec; readonly value: number; readonly range: ScrubRange; readonly onChange: (name: string, value: number) => void };
  /** Present when the card differs from the calibrated one. */
  readonly change?: CardChange;
  /** True when lines of the file that the deck does not show lie between this card and the one above. */
  readonly gap?: boolean;
}

function Badge({ kind }: { readonly kind: CardKind }) {
  return (
    <span className="badge" data-kind={kind} title={`${KIND_NAMES[kind]} (${kind})`}>
      {kind}
    </span>
  );
}

/** Who rewrote a card, in the words of the margin note. */
function whoText(change: CardChange): string {
  return change.by === 'ask' ? 'rewritten by your what-if' : 'you changed this';
}

/**
 * One card of the deck, as the file has it: the type letter in the gutter, the equation from column 7 (a long one goes on
 * continuation lines and is never cut), then the description in the margin. In a Lever's card the constant is a Scrub_Chip.
 * A card that differs from the calibrated one shows the old card struck through above it.
 */
export function CardRow({ card, chip, change, gap = false }: CardRowProps) {
  const { active, setActive } = useActive();
  const rows = cardRows(card);
  const lit = cardLit(active, card.name);
  const name = card.equation.slice(0, card.equation.indexOf('=') + 1);
  const note = (
    <>
      <span className="cm">{card.note}</span>
      {card.units === '' ? null : <span className="cm cm-units">{card.units}</span>}
    </>
  );
  return (
    <li className={gap ? 'card-item has-gap' : 'card-item'} data-card={card.name} data-kind={card.kind}>
      {change === undefined ? null : (
        <div className="ln diff-old" aria-label={`Before: ${card.kind} ${card.name}=${displayNumber(change.was)}`}>
          <span className="g" aria-hidden="true">
            -
          </span>
          <del className="src">{`${card.kind}${BLANKS}${name}${displayNumber(change.was)}`}</del>
        </div>
      )}
      <div
        className={`ln${change === undefined ? '' : ' diff-new'}${lit ? ' is-lit' : ''}`}
        onMouseEnter={() => setActive({ kind: 'card', id: card.name })}
        onMouseLeave={() => setActive(null)}
        onFocus={() => setActive({ kind: 'card', id: card.name })}
        onBlur={() => setActive(null)}
      >
        <span className="g">
          <Badge kind={card.kind} />
        </span>
        <span className="src">
          {chip === undefined ? (
            rows[0]?.slice(1)
          ) : (
            <>
              {BLANKS}
              {name}
              <ScrubChip spec={chip.spec} value={chip.value} range={chip.range} onChange={chip.onChange} />
            </>
          )}
          {rows.length > 1 ? null : note}
        </span>
        {change === undefined ? null : (
          <span className="ln-note">
            {whoText(change)} <span className="ln-was">· was {displayNumber(change.was)}</span>
          </span>
        )}
      </div>
      {rows.slice(1).map((row, index) => (
        <div key={index} className={`ln ln-cont${lit ? ' is-lit' : ''}`}>
          <span className="g" aria-hidden="true">
            X
          </span>
          <span className="src">
            {row.slice(1)}
            {index === rows.length - 2 ? note : null}
          </span>
        </div>
      ))}
    </li>
  );
}
