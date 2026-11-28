import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { TwinView } from '../router.ts';

const VIEWS: readonly { readonly view: TwinView; readonly label: string }[] = [
  { view: 'scenario', label: 'Scenario' },
  { view: 'trust', label: 'Trust' },
];

/** The id of the panel a tab controls, and of the tab itself, so the two can name each other. */
export const panelId = (view: TwinView): string => `panel-${view}`;
export const tabId = (view: TwinView): string => `tab-${view}`;

/** The view that a key moves to from `view`, or null for any other key. Left/Right wrap; Home/End go to the ends. */
export function viewForKey(view: TwinView, key: string): TwinView | null {
  const index = VIEWS.findIndex((entry) => entry.view === view);
  const last = VIEWS.length - 1;
  let next: number;
  if (key === 'ArrowRight') next = index === last ? 0 : index + 1;
  else if (key === 'ArrowLeft') next = index === 0 ? last : index - 1;
  else if (key === 'Home') next = 0;
  else if (key === 'End') next = last;
  else return null;
  return VIEWS[next]?.view ?? null;
}

/**
 * Scenario and Trust as the WAI-ARIA tabs pattern: one tab in the tab order, the arrow keys, Home and End move and select
 * (automatic activation), and the selected tab is what the address says (`?view=`).
 */
export function Tabs({ view, onChange }: { readonly view: TwinView; readonly onChange: (view: TwinView) => void }) {
  const refs = useRef<Partial<Record<TwinView, HTMLButtonElement | null>>>({});
  const byKey = useRef(false);

  // After a keyboard move the selected tab takes focus, as the pattern requires.
  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    refs.current[view]?.focus();
  }, [view]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = viewForKey(view, event.key);
    if (next === null) return;
    event.preventDefault();
    if (next === view) return;
    byKey.current = true;
    onChange(next);
  };

  return (
    <div role="tablist" aria-label="Twin views" className="tabs">
      {VIEWS.map((entry) => (
        <button
          key={entry.view}
          ref={(element) => {
            refs.current[entry.view] = element;
          }}
          role="tab"
          type="button"
          id={tabId(entry.view)}
          aria-selected={view === entry.view}
          aria-controls={panelId(entry.view)}
          tabIndex={view === entry.view ? 0 : -1}
          className="tab"
          onClick={() => onChange(entry.view)}
          onKeyDown={onKeyDown}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}
