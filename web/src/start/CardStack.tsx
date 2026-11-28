import type { DeckCard } from '../twin/deck.ts';
import { cardOrigin, printedLine, punchesOf, PUNCH_ROWS, type HeroLayout } from './token-lines.ts';

const KIND_WORDS: Readonly<Record<string, string>> = { L: 'LEVEL', R: 'RATE', A: 'AUXILIARY', C: 'CONSTANT', N: 'INITIAL VALUE', T: 'TABLE' };

/**
 * The Hero's punched cards, drawn in the Hero's SVG: each prints one equation line of `delivery.dyn` across its top, and
 * the card in front is punched with that line in the IBM 026 code, one column per character. No text here is the stack's
 * own: every printed line is a line of the file.
 */
export function CardStack({ cards, layout }: { readonly cards: readonly DeckCard[]; readonly layout: HeroLayout }) {
  const { width, height, font, advance, padX, lineY } = layout.card;
  const column = font * advance;
  const front = cards.length - 1;
  const top = lineY + font * 0.9;
  const pitch = (height - top - 10) / PUNCH_ROWS;
  return (
    <g className="card-stack">
      {cards.map((card, index) => {
        const origin = cardOrigin(layout, index);
        const text = printedLine(card);
        return (
          <g key={card.id} transform={`translate(${origin.x} ${origin.y})`} className={index === front ? 'punch-card is-front' : 'punch-card'} data-card={card.id}>
            <path d={`M10 0H${width}V${height}H0V10z`} className="punch-card-face" />
            <text x={padX} y={lineY} className="punch-card-line" fontSize={font} xmlSpace="preserve">
              {text}
            </text>
            {index !== front ? null : (
              <g className="punch-holes" aria-hidden="true">
                {[...text].flatMap((char, at) =>
                  punchesOf(char).map((row) => (
                    <rect key={`${at}-${row}`} x={padX + at * column + column * 0.2} y={top + row * pitch} width={column * 0.6} height={pitch * 0.62} rx="0.6" />
                  )),
                )}
              </g>
            )}
          </g>
        );
      })}
      {cards[front] === undefined ? null : (
        <text x={cardOrigin(layout, front).x + 4} y={cardOrigin(layout, front).y + height + font * 1.4} className="punch-card-label" fontSize={font * 0.78}>
          {`${KIND_WORDS[cards[front].kind]} EQUATION, LINE ${cards[front].line} OF DELIVERY.DYN`}
        </text>
      )}
    </g>
  );
}
