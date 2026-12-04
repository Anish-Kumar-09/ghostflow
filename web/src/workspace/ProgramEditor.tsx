import { useId, useMemo, useState } from 'react';
import type { ParameterSpec } from '@reality-twin/api/shared/parameters';
import { leverRange, type Controls } from '../twin/controls.ts';
import { CARD_COLUMNS, diffCards, type DeckCard } from '../twin/deck.ts';
import { CardRow } from './CardRow.tsx';

export interface ProgramEditorProps {
  /** Every card of the file, in file order (`deckOf`). */
  readonly cards: readonly DeckCard[];
  readonly parameters: readonly ParameterSpec[];
  readonly controls: Controls;
  readonly calibrated: Controls;
  /** Who last changed each Lever, for the margin note. */
  readonly changedBy: Readonly<Partial<Record<string, 'user' | 'ask'>>>;
  /** The repository the constants were calibrated from. */
  readonly repo: string;
  readonly onChange: (name: string, value: number) => void;
  readonly onReset: () => void;
}

/** Columns 2 to 72 of the ruler; column 1 is over the gutter. */
const RULER = Array.from({ length: CARD_COLUMNS - 1 }, (_, index) => (index + 2) % 10).join('');

/**
 * The program `delivery.dyn` as an editor: its cards in file order, with the four Levers' constants as Scrub_Chips and
 * nothing else to type into. Changing a chip is what drives the engine; this component only shows the file and the
 * differences from the calibrated values.
 */
export function ProgramEditor({ cards, parameters, controls, calibrated, changedBy, repo, onChange, onReset }: ProgramEditorProps) {
  const [showAll, setShowAll] = useState(false);
  const listId = useId();
  const changes = useMemo(() => diffCards(cards, controls, calibrated, changedBy), [cards, controls, calibrated, changedBy]);
  const shown = showAll ? cards : cards.filter((card) => card.inDeck);
  const levers = cards.filter((card) => card.lever !== null).length;
  const sections = shown.map((card, index) => {
    const spec = card.lever === null ? undefined : parameters.find((parameter) => parameter.name === card.lever);
    const value = card.lever === null ? undefined : controls[card.lever];
    const previous = shown[index - 1];
    return {
      card,
      gap: previous !== undefined && card.line - previous.line > 1,
      chip: spec === undefined || value === undefined ? undefined : { spec, value, range: leverRange(spec, calibrated), onChange },
      change: changes.find((entry) => entry.name === card.lever),
    };
  });

  return (
    <section className="editor" id="program-editor" tabIndex={-1} aria-labelledby={`${listId}-title`}>
      <div className="editor-tab">
        <h2 id={`${listId}-title`}>
          delivery.dyn <span className="editor-from">- calibrated from {repo}</span>
        </h2>
        <span className="editor-live">
          <i className="live-dot" aria-hidden="true" />
          LIVE · RE-RUNS ON EDIT
        </span>
      </div>
      <div className="editor-bar">
        <span>
          {shown.length} cards, {levers} you can change: <strong className="editor-hint">drag or tap a green number</strong>
        </span>
        <button type="button" className="link-button" onClick={() => setShowAll(!showAll)} aria-expanded={showAll} aria-controls={listId}>
          {showAll ? 'Show fewer cards' : `Show all ${cards.length} cards`}
        </button>
        <button type="button" className="link-button" onClick={onReset} disabled={changes.length === 0}>
          reset to baseline
        </button>
      </div>
      <div className="ruler" aria-hidden="true">
        <span className="g">1</span>
        <span className="src">{RULER}</span>
      </div>
      <div className="editor-scroll" role="region" aria-label="Cards of delivery.dyn" tabIndex={0}>
        <ol className="deck" id={listId}>
          {sections.map(({ card, gap, chip, change }) => (
            <CardRow key={card.id} card={card} chip={chip} change={change} gap={gap} />
          ))}
        </ol>
      </div>
    </section>
  );
}
