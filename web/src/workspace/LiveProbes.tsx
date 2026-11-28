import type { RunResult } from '@reality-twin/engine';
import { fixed1 } from '../format.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';
import type { DeckCard } from '../twin/deck.ts';
import { DEFAULT_WEEKS, PIPELINE_LAST_WEEK } from '../twin/run-scenario.ts';
import { cardLit, useActive } from './active.ts';
import { Sparkline } from './Sparkline.tsx';

/** The four variables the probes watch, in the order of the mockup. */
export const PROBES = ['REVTIM', 'CAPAC', 'START', 'GHOST'] as const;

export interface LiveProbesProps {
  readonly cards: readonly DeckCard[];
  readonly baseline: RunResult;
  readonly scenario: RunResult;
}

/** The suffix a DYNAMO name carries by its type: `.K` for a Level or an auxiliary, `.KL` for a rate. */
export function dynamoName(card: Pick<DeckCard, 'kind' | 'name'>): string {
  return `${card.name}${card.kind === 'R' ? '.KL' : '.K'}`;
}

function unitOf(card: DeckCard): string {
  return /UNITS:\s*([^)]*)/.exec(card.units)?.[1]?.trim() ?? '';
}

/**
 * Four values the model computes, each with the type letter of its card, baseline and scenario at week 13 and a sparkline of
 * both runs. A rate is the mean over its last whole week, because a rate at one instant can mislead.
 */
export function LiveProbes({ cards, baseline, scenario }: LiveProbesProps) {
  const { active, setActive } = useActive();
  return (
    <section className="probes" aria-labelledby="probes-title">
      <div className="probes-head">
        <h2 id="probes-title" className="lbl">
          Live probes · value at week {DEFAULT_WEEKS}
        </h2>
        <span className="probes-sub">baseline {'\u2192'} scenario</span>
      </div>
      <ul>
        {PROBES.map((name) => {
          const card = cards.find((entry) => entry.name === name && entry.kind !== 'N');
          if (card === undefined) return null;
          const rate = card.kind === 'R';
          const read = (run: RunResult) => (rate ? readWeekMean(run, name, PIPELINE_LAST_WEEK) : readAt(run, name, DEFAULT_WEEKS));
          const unit = unitOf(card);
          const ghost = name === 'GHOST';
          const lit = cardLit(active, name);
          return (
            <li
              key={name}
              className={`probe${lit ? ' is-lit' : ''}`}
              onMouseEnter={() => setActive({ kind: 'card', id: name })}
              onMouseLeave={() => setActive(null)}
              title={`${name}: baseline run ${baseline.runId}, scenario run ${scenario.runId}${rate ? `, mean over week ${PIPELINE_LAST_WEEK}` : `, week ${DEFAULT_WEEKS}`}`}
            >
              <span className="badge" data-kind={card.kind}>
                {card.kind}
              </span>
              <b className={ghost ? 'probe-name ghosty' : 'probe-name'}>{dynamoName(card)}</b>
              <i className="probe-note">{card.note}</i>
              <span className="probe-from">{fixed1(read(baseline))}</span>
              <span className="probe-arrow" aria-hidden="true">
                {'\u2192'}
              </span>
              <span className={ghost ? 'probe-to ghosty' : 'probe-to'}>
                <span className="visually-hidden"> to </span>
                {fixed1(read(scenario))}
              </span>
              <span className="probe-unit">{unit}</span>
              <Sparkline baseline={baseline} scenario={scenario} variable={name} rate={rate} ghost={ghost} unit={unit} />
            </li>
          );
        })}
      </ul>
      <p className="probes-foot">Every number here is a card evaluated by the engine. Drag a constant in the editor and these re-run.</p>
    </section>
  );
}
