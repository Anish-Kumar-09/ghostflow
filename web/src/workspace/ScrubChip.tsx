import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ParameterSpec } from '@reality-twin/api/shared/parameters';
import { formatControl, isSwitch } from '../twin/controls.ts';
import { displayNumber, dynamoNumber } from '../twin/deck.ts';
import { dragValue, parseTyped, stepValue, type ScrubKey, type ScrubRange } from '../twin/scrub.ts';

export interface ScrubChipProps {
  readonly spec: ParameterSpec;
  readonly value: number;
  /** The ends the chip scrubs between; defaults to the Parameter_List range. */
  readonly range?: ScrubRange;
  /** Called only with a value the Lever accepts, and only when it differs from `value`. */
  readonly onChange: (name: string, value: number) => void;
}

const KEY_NAMES: Readonly<Record<string, ScrubKey>> = {
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Home: 'Home',
  End: 'End',
  ' ': 'Space',
};

/** Pointer travel under this many pixels is a click, not a drag. */
const CLICK_SLOP_PX = 3;

function nameOf(spec: ParameterSpec): string {
  return `${spec.name}, ${spec.label.charAt(0).toLowerCase()}${spec.label.slice(1)}`;
}

interface Drag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startValue: number;
  moved: boolean;
  last: number;
}

/**
 * The value of a Lever inside its card: a spinbutton you drag sideways, step with the arrow keys, or open with Enter or a
 * double click to type into. The TESTGATE chip is a two-state toggle. The chip holds no value of its own: it asks
 * `onChange` and shows what it is given back, so a refused value leaves the card as it was.
 */
export function ScrubChip({ spec, value, range, onChange }: ScrubChipProps) {
  const ends = { min: Math.min(range?.min ?? spec.min, value), max: Math.max(range?.max ?? spec.max, value) };
  const switchLike = isSwitch(spec);
  const errorId = useId();
  const chip = useRef<HTMLSpanElement>(null);
  const drag = useRef<Drag | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      chip.current?.focus();
    }
  }, [editing]);

  const emit = (next: number) => {
    if (next !== value) onChange(spec.name, next);
  };

  const open = () => {
    setDraft(dynamoNumber(value));
    setError(null);
    setEditing(true);
  };

  const close = (focus: boolean) => {
    restoreFocus.current = focus;
    setEditing(false);
    setError(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (switchLike) emit(stepValue(spec, value, 'Space'));
      else open();
      return;
    }
    const key = KEY_NAMES[event.key];
    if (key === undefined) return;
    event.preventDefault();
    emit(stepValue(spec, value, key, ends));
  };

  const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0 || switchLike) return;
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startValue: value, moved: false, last: value };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    const delta = event.clientX - active.startX;
    if (Math.abs(delta) >= CLICK_SLOP_PX) active.moved = true;
    const next = dragValue(spec, active.startValue, delta, undefined, ends);
    if (next !== active.last) {
      active.last = next;
      onChange(spec.name, next);
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLSpanElement>) => {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    // A finger cannot double-click and finds a sideways drag inside a line of code fiddly: a tap opens the typed entry.
    if (event.pointerType === 'touch' && !active.moved) open();
  };

  if (editing) {
    const commit = () => {
      const typed = parseTyped(spec, draft);
      if (!typed.ok) {
        setError(typed.reason);
        return;
      }
      emit(typed.value);
      close(true);
    };
    return (
      <span className="scrub scrub-editing">
        <input
          type="text"
          className="scrub-input"
          inputMode="decimal"
          autoFocus
          size={Math.max(4, draft.length + 1)}
          value={draft}
          aria-label={nameOf(spec)}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : errorId}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              close(true);
            }
          }}
          onBlur={() => close(false)}
        />
        {error === null ? null : (
          <span id={errorId} role="alert" className="scrub-error">
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      ref={chip}
      role="spinbutton"
      tabIndex={0}
      className="scrub scrub-chip"
      data-lever={spec.name}
      data-switch={switchLike ? 'true' : undefined}
      aria-label={nameOf(spec)}
      title={switchLike ? 'Click to switch' : 'Drag sideways, use the arrow keys, or double-click to type'}
      aria-valuemin={ends.min}
      aria-valuemax={ends.max}
      aria-valuenow={value}
      aria-valuetext={formatControl(spec, value)}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={() => {
        if (switchLike) emit(stepValue(spec, value, 'Space'));
      }}
      onDoubleClick={() => {
        if (!switchLike) open();
      }}
    >
      {displayNumber(value)}
    </span>
  );
}