import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { PARAMETERS } from '@reality-twin/api/shared/parameters';
import { postInterpret, type FetchFn } from '../api-client.ts';
import type { PresetDef } from '../data/types.ts';
import { applyOverrides, type Controls, type RejectedControl } from '../twin/controls.ts';
import { displayNumber } from '../twin/deck.ts';
import { matchPresetSentence, presetSentence } from '../twin/preset-sentence.ts';

/** The longest what-if the function accepts. */
const MAX_ASK_CHARS = 300;

/** One Lever card that a what-if rewrote: its value before and after. */
export interface Rewrite {
  readonly name: string;
  readonly was: number;
  readonly now: number;
}

/** The Levers whose value differs between two sets of controls, in the order of the Parameter_List. */
export function rewritesBetween(before: Controls, after: Controls): Rewrite[] {
  const rewrites: Rewrite[] = [];
  for (const parameter of PARAMETERS) {
    const was = before[parameter.name];
    const now = after[parameter.name];
    if (was !== undefined && now !== undefined && was !== now) rewrites.push({ name: parameter.name, was, now });
  }
  return rewrites;
}

export interface WhatIfBarProps {
  /** `null` while the availability check runs; `false` leaves the four preset sentences. */
  readonly ai: boolean | null;
  readonly presets: readonly PresetDef[];
  readonly current: Controls;
  readonly calibrated: Controls;
  /** The sentence the box opens with, and the cards it rewrote (the opening scenario). */
  readonly initialText?: string;
  readonly initialRewrites?: readonly Rewrite[];
  /** Sets the controls; `rewritten` names the Levers that changed. */
  readonly onSet: (controls: Controls, rewritten: readonly string[]) => void;
  /** Moves focus to the card of a Lever. */
  readonly onViewCards: (name: string) => void;
  /** Replaces `fetch` in tests. */
  readonly fetchFn?: FetchFn;
  /** A sentence to ask as if it had been typed and submitted (judge mode, step 4). Asked once per new value. */
  readonly autoAsk?: string;
}

interface Outcome {
  readonly rewrites: readonly Rewrite[];
  readonly rejected: readonly RejectedControl[];
}

/**
 * "Ask the twin in plain English", above the editor. With AI a sentence goes to `/api/interpret` and the validated overrides
 * set the chips; without AI there is no box: the four preset sentences are buttons. Either way it
 * changes nothing but the Levers, and the result line lists each card it rewrote.
 */
export function WhatIfBar({ ai, presets, current, calibrated, initialText = '', initialRewrites = [], onSet, onViewCards, fetchFn, autoAsk }: WhatIfBarProps) {
  const id = useId();
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(initialRewrites.length === 0 ? null : { rewrites: initialRewrites, rejected: [] });
  const [message, setMessage] = useState<string | null>(null);

  const applyControls = (next: Controls, rejected: readonly RejectedControl[]) => {
    const rewrites = rewritesBetween(current, next);
    onSet(next, rewrites.map((entry) => entry.name));
    setOutcome({ rewrites, rejected });
  };

  const applyPreset = (preset: PresetDef) => {
    const { controls, rejected } = applyOverrides(calibrated, preset.overrides);
    setMessage(null);
    applyControls(rejected.length > 0 ? current : controls, rejected);
  };

  const isApplied = (preset: PresetDef) => {
    const { controls, rejected } = applyOverrides(calibrated, preset.overrides);
    return rejected.length === 0 && rewritesBetween(current, controls).length === 0;
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(text);
  };

  // A sentence from outside goes through `ask`, the same path as a typed one, so the result line and the card diff match.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (autoAsk === undefined || ai === null || asked.current === autoAsk) return;
    asked.current = autoAsk;
    setText(autoAsk);
    void ask(autoAsk);
  });

  const ask = async (typed: string) => {
    const sentence = typed.trim();
    if (sentence === '' || busy || ai === null) return;
    setMessage(null);
    if (!ai) {
      const preset = matchPresetSentence(sentence, presets);
      if (preset === null) {
        setOutcome(null);
        setMessage('Without AI I understand only these four sentences.');
        return;
      }
      applyPreset(preset);
      return;
    }
    setBusy(true);
    const reply = await postInterpret(sentence, current, fetchFn);
    setBusy(false);
    if (reply.status !== 'ok') {
      setOutcome(null);
      setMessage(`The twin could not read that as a what-if (${reply.reason}). The chips below still work.`);
      return;
    }
    const { controls, rejected } = applyOverrides(current, reply.overrides);
    applyControls(controls, [...reply.rejected, ...rejected]);
  };

  return (
    <form className="whatif" id="whatif" tabIndex={-1} onSubmit={submit} aria-labelledby={`${id}-label`}>
      {ai === true ? (
        <label id={`${id}-label`} htmlFor={id} className="lbl">
          Ask the twin in plain English
        </label>
      ) : (
        <p id={`${id}-label`} className="lbl">
          Ask the twin a what-if
        </p>
      )}
      {ai === true ? (
        <div className="whatif-row">
          <input
            id={id}
            type="text"
            value={text}
            maxLength={MAX_ASK_CHARS}
            placeholder="What if agents write 40% of PRs and we add a test gate?"
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="button primary" disabled={busy || text.trim() === ''}>
            {busy ? 'Reading…' : 'Run twin'}
          </button>
        </div>
      ) : null}
      {ai === null ? <p className="small muted">Loading the what-ifs.</p> : null}
      {ai !== null ? (
        <div className="whatif-presets">
          <p className="small muted">
            {ai ? 'Or pick one, or drag a green number in the cards below.' : 'Pick one, or drag a green number in the cards below. No AI is needed.'}
          </p>
          <ul>
            {presets.map((preset) => (
              <li key={preset.id}>
                <button
                  type="button"
                  className="sentence"
                  aria-pressed={isApplied(preset)}
                  onClick={() => {
                    setText(presetSentence(preset));
                    applyPreset(preset);
                  }}
                >
                  {presetSentence(preset)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div role="status" aria-live="polite" className="whatif-result">
        {message === null ? null : <p className="problem">{message}</p>}
        {outcome === null ? null : <ResultLine outcome={outcome} onViewCards={onViewCards} />}
      </div>
    </form>
  );
}

function ResultLine({ outcome, onViewCards }: { readonly outcome: Outcome; readonly onViewCards: (name: string) => void }) {
  const { rewrites, rejected } = outcome;
  const first = rewrites[0];
  return (
    <>
      <p className="res">
        {rewrites.length === 0 ? (
          'No card changed.'
        ) : (
          <>
            Rewrote {rewrites.length} DYNAMO {rewrites.length === 1 ? 'card' : 'cards'}:{' '}
            {rewrites.map((entry) => (
              <span key={entry.name} className="res-card">
                <code>
                  C {entry.name}={displayNumber(entry.now)}
                </code>{' '}
                <span className="res-was">was {displayNumber(entry.was)}</span>
              </span>
            ))}
            {first === undefined ? null : (
              <>
                <button type="button" className="link-button res-view" onClick={() => onViewCards(first.name)}>
                  view cards
                </button>
              </>
            )}
          </>
        )}
      </p>
      {rejected.length === 0 ? null : (
        <ul className="res-rejected">
          {rejected.map((entry) => (
            <li key={`${entry.name}:${entry.reason}`}>
              Not applied: {entry.name}. {entry.reason}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
