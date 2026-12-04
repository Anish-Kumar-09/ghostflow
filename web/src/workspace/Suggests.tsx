import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import {
  expandCitations,
  renderTemplate,
  validateExplanation,
  type Fact,
} from '@reality-twin/api/shared/explanation';
import { postExplain, type FetchFn } from '../api-client.ts';
import { shortRunId } from '../components/SourceTag.tsx';
import { CALIBRATION_CARD } from '../twin/card-map.ts';
import { numberCitations, type Footnote } from '../twin/footnotes.ts';
import { useActive } from './active.ts';

/** How long the controls must rest before the model is asked, so that dragging a chip sends one request. */
export const EXPLAIN_DELAY_MS = 600;

export interface SuggestsProps {
  readonly facts: readonly Fact[];
  /** The checked model, so that a footnote can name the card its variable is defined on. */
  readonly model: CheckedModel;
  /** The week the facts are read at; a number beside the word "week" may equal it. */
  readonly horizon: number;
  /** `true` when the model may be asked. `false` or `null` leaves the template. */
  readonly ai: boolean | null;
  /** Replaces `fetch` in tests. */
  readonly fetchFn?: FetchFn;
  /** The rest period before the model is asked; tests set 0. */
  readonly delayMs?: number;
}

interface Shown {
  readonly source: 'template' | 'ai';
  readonly text: string;
  readonly note: string | null;
}

/** A footnote as one line: the card it comes from, the run and the week. */
export function footnoteText(note: Footnote): string {
  const where = note.card === CALIBRATION_CARD ? note.card : `${note.card} card`;
  return `${where} · run ${shortRunId(note.runId)}${note.week === null ? '' : ` · week ${note.week}`}`;
}

function FootnoteItem({ note }: { readonly note: Footnote }) {
  const { setActive } = useActive();
  const toCard = () => setActive(note.card === CALIBRATION_CARD ? null : { kind: 'card', id: note.card });
  return (
    <li id={`fn-${note.n}`} tabIndex={0} className="footnote" onFocus={toCard} onBlur={() => setActive(null)} onMouseEnter={toCard} onMouseLeave={() => setActive(null)}>
      <b className="fn-n">{note.n}</b> <span className="fn-where">{footnoteText(note)}</span>
      <span className="visually-hidden"> (full Run_ID {note.runId}, variable {note.variable})</span>
    </li>
  );
}

/**
 * "What the twin suggests": a few sentences about the scenario, each number followed by a superscript note number, with the
 * notes in a second column naming the card, the run and the week. The text is the template unless the model answered and its
 * text passed `validateExplanation` here, in the browser, after it passed in the function. The label says which it is.
 */
export function Suggests({ facts, model, horizon, ai, fetchFn, delayMs = EXPLAIN_DELAY_MS }: SuggestsProps) {
  const { setActive } = useActive();
  const template = useMemo(() => renderTemplate(facts), [facts]);
  const [modelText, setModelText] = useState<{ readonly forFacts: readonly Fact[]; readonly text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    if (ai !== true) return undefined;
    const ticket = latest.current + 1;
    latest.current = ticket;
    const timer = setTimeout(() => {
      void postExplain(facts, horizon, fetchFn).then((reply) => {
        if (latest.current !== ticket) return;
        if (reply === null) {
          setModelText(null);
          setNote('The model did not answer, so this is the template.');
          return;
        }
        if (reply.source !== 'ai') {
          setModelText(null);
          setNote(`The template is shown${reply.reason === undefined ? '' : ` (${reply.reason})`}.`);
          return;
        }
        const checked = validateExplanation(reply.text, facts, horizon);
        if (!checked.ok) {
          setModelText(null);
          setNote(`The model's text failed the number check in the browser (${checked.reason}), so this is the template.`);
          return;
        }
        setModelText({ forFacts: facts, text: reply.text });
        setNote(null);
      });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [ai, facts, horizon, fetchFn, delayMs]);

  // A model text belongs to the facts it was written for; once the facts change the template is shown again.
  const shown: Shown =
    modelText !== null && modelText.forFacts === facts
      ? { source: 'ai', text: modelText.text, note: null }
      : { source: 'template', text: template, note };
  const { parts, notes } = useMemo(() => numberCitations(expandCitations(shown.text, facts), model), [shown.text, facts, model]);

  return (
    <section className="suggests" aria-labelledby="explanation-title" id="explanation">
      <div className="suggests-main">
        <h2 id="explanation-title" className="lbl">
          What the twin suggests
        </h2>
        <p className="source-label small" data-source={shown.source}>
          {shown.source === 'ai' ? 'Reworded by AI, every number checked against the engine run' : 'Templated from the run data, no model'}
        </p>
        <p className="explanation-text">
          {parts.map((part, index) =>
            'n' in part ? (
              <sup key={index} className="fn-ref">
                <a
                  href={`#fn-${part.n}`}
                  aria-label={`Note ${part.n}`}
                  onFocus={() => {
                    const target = notes[part.n - 1];
                    if (target !== undefined && target.card !== CALIBRATION_CARD) setActive({ kind: 'card', id: target.card });
                  }}
                  onBlur={() => setActive(null)}
                >
                  {part.n}
                </a>
              </sup>
            ) : (
              // A note number sits on the number it belongs to, so a line never breaks between them.
              <Fragment key={index}>{'n' in (parts[index + 1] ?? {}) ? part.text.trimEnd() : part.text}</Fragment>
            ),
          )}
        </p>
        {shown.note === null ? null : <p className="small muted">{shown.note}</p>}
        <p className="small muted">
          Every number above has a note naming the card, run and week it comes from. The twin compares a scenario with the
          baseline; it is not a forecast.
        </p>
      </div>
      <aside className="suggests-notes" aria-label="Cards cited">
        <h3 className="lbl">Cards cited</h3>
        <ol>
          {notes.map((entry) => (
            <FootnoteItem key={entry.n} note={entry} />
          ))}
        </ol>
      </aside>
    </section>
  );
}
