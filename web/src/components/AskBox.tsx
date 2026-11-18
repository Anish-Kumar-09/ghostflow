import { useId, useState, type FormEvent } from 'react';
import { postInterpret, type InterpretReply } from '../api-client.ts';
import type { Controls } from '../twin/controls.ts';

/** The longest what-if the function accepts (requirement 6.3). */
export const MAX_ASK_CHARS = 300;

export interface AskBoxProps {
  /** `null` while the availability check runs; the box is drawn only when AI is available. */
  readonly ai: boolean | null;
  readonly current: Controls;
  /** Applies the validated overrides and reports what could not be applied. */
  readonly onApply: (overrides: Readonly<Record<string, number>>) => readonly { readonly name: string; readonly reason: string }[];
}

interface Outcome {
  readonly understood: string;
  readonly rejected: readonly { readonly name: string; readonly reason: string }[];
}

/**
 * "Ask a what-if": a sentence is sent to `/api/interpret`, and the controls are set to the validated overrides that come
 * back. Without AI the box is replaced by a notice and nothing else changes (requirement 3.6).
 */
export function AskBox({ ai, current, onApply }: AskBoxProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  if (ai === null) return null;
  if (!ai) {
    return (
      <p className="notice" role="note">
        AI is not configured here, so the "Ask a what-if" box is off. The presets and the controls work the same without it.
      </p>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const sentence = text.trim();
    if (sentence === '' || busy) return;
    setBusy(true);
    setFailure(null);
    setOutcome(null);
    const reply: InterpretReply = await postInterpret(sentence, current);
    setBusy(false);
    if (reply.status !== 'ok') {
      setFailure(`The twin could not read that as a what-if (${reply.reason}). The presets and the controls still work.`);
      return;
    }
    const refused = onApply(reply.overrides);
    setOutcome({ understood: reply.understood, rejected: [...reply.rejected, ...refused] });
  };

  return (
    <form className="ask" onSubmit={(event) => void submit(event)}>
      <label htmlFor={id}>Ask a what-if</label>
      <div className="ask-row">
        <input
          id={id}
          type="text"
          value={text}
          maxLength={MAX_ASK_CHARS}
          placeholder="What if agents write 40% of PRs and we add a test gate?"
          onChange={(event) => setText(event.target.value)}
          autoComplete="off"
        />
        <button type="submit" className="button" disabled={busy || text.trim() === ''}>
          {busy ? 'Reading…' : 'Run it'}
        </button>
      </div>
      <p className="small muted">The model only picks settings from the four levers below. The engine computes every number.</p>
      <div role="status" aria-live="polite">
        {failure === null ? null : <p className="problem">{failure}</p>}
        {outcome === null ? null : (
          <div className="ask-result">
            <p>
              <strong>Understood:</strong> {outcome.understood}
            </p>
            {outcome.rejected.length === 0 ? null : (
              <div>
                <p>
                  <strong>Not applied:</strong>
                </p>
                <ul>
                  {outcome.rejected.map((entry) => (
                    <li key={`${entry.name}:${entry.reason}`}>
                      {entry.name}: {entry.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
