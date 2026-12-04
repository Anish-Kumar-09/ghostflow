import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { HeroPlot, TwinRepo } from '../data/types.ts';
import { RunId } from '../components/SourceTag.tsx';
import { deckOf } from '../twin/deck.ts';
import { printedName } from '../twin/printed-name.ts';
import { readAt } from '../twin/read-run.ts';
import { shortValue } from '../format.ts';
import { DEFAULT_WEEKS, runScenario } from '../twin/run-scenario.ts';
import { usePrefersReducedMotion } from '../twin/use-reduced-motion.ts';
import { StockFlow } from '../workspace/StockFlow.tsx';
import { CardStack } from './CardStack.tsx';
import { clampYear, ERA_FIRST, ERA_LAST, eraStage, eraText } from './era.ts';
import { heroCards, STACKED, tokenLines, tokenPath, WIDE, type HeroLayout } from './token-lines.ts';

/** How long the slider takes to move from 1959 to 2026 when the page opens. */
export const INTRO_MS = 2400;

const WIDE_QUERY = '(min-width: 960px)';

/** On a phone the diagram's text is too small to read, so its four boxes are repeated below it in large type. */
const PHONE_BOXES = [
  ['BACKLOG', 'waiting for review'],
  ['REVIEW', 'in review'],
  ['MERGED', 'merged in 13 weeks'],
  ['GHOST', 'ghost work, coming back as fixes'],
] as const;

function subscribeWide(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const media = window.matchMedia(WIDE_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/** True from 960 px; a browser with no `matchMedia` counts as wide. */
function useWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY).matches : true),
    () => true,
  );
}

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

export interface HeroProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  /** The engine's line-printer plot of the same baseline (`linePrint`, made at build time), or null. */
  readonly plot: HeroPlot | null;
  /** A year set from outside (judge mode); when given, the intro does not run. */
  readonly year?: number;
}

/**
 * The top of the start screen: four cards of `delivery.dyn` on the left whose names lift off as lines into the live
 * stock-and-flow diagram on the right, and an Era_Slider from 1959 (the engine's line-printer plot) to 2026 (the diagram).
 * Every number is the engine's: the diagram reads one baseline run, and the plot is `linePrint` of that baseline.
 */
export function Hero({ twin, model, plot, year: controlled }: HeroProps) {
  const sliderId = useId();
  const reduced = usePrefersReducedMotion();
  const wide = useWide();
  const layout: HeroLayout = wide ? WIDE : STACKED;
  const [own, setOwn] = useState(() => (reduced || controlled !== undefined ? ERA_LAST : ERA_FIRST));
  const touched = useRef(false);
  const year = controlled ?? own;
  const era = eraStage(year);

  const baseline = useMemo(() => runScenario(twin, model, {}).baseline, [twin, model]);
  const cards = useMemo(() => heroCards(deckOf(model)), [model]);
  const lines = useMemo(() => tokenLines(cards, layout), [cards, layout]);

  // Once on opening, the slider runs from 1959 to 2026 and rests. Reduced motion, a year set from outside, or any input by
  // the person stops it.
  useEffect(() => {
    if (controlled !== undefined) return undefined;
    if (reduced || typeof window.requestAnimationFrame !== 'function') {
      if (!touched.current) setOwn(ERA_LAST);
      return undefined;
    }
    let frame = 0;
    let began: number | null = null;
    const step = (now: number) => {
      if (touched.current) return;
      began ??= now;
      const t = Math.min(1, (now - began) / INTRO_MS);
      const eased = 1 - (1 - t) ** 3;
      setOwn(clampYear(ERA_FIRST + (ERA_LAST - ERA_FIRST) * eased));
      if (t < 1) frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [reduced, controlled]);

  const { stage, slot, diagram } = layout;
  const slotStyle: CSSProperties = { left: percent(slot.x, stage.width), top: percent(slot.y, stage.height), width: percent(slot.width, stage.width), height: percent(slot.height, stage.height) };
  const diagramStyle: CSSProperties = { left: percent(diagram.x, stage.width), top: percent(diagram.y, stage.height), width: percent(diagram.width, stage.width), opacity: era.diagram };

  return (
    <section id="hero" tabIndex={-1} className={`st-hero ${wide ? 'is-wide' : 'is-stacked'}`} data-era={era.name} aria-labelledby={`${sliderId}-title`}>
      <div className="st-heads">
        <p className="st-then">
          <span className="st-kicker">1959 · IBM 704 · MIT</span>
          <span className="st-said">Jay Forrester's DYNAMO, on punched cards</span>
        </p>
        <div className="st-mid">
          <h1 id={`${sliderId}-title`}>
            The same language, <em>sixty-seven years on.</em>
          </h1>
          <p className="st-question">
            If AI agents write 90% of your pull requests, does your review queue grow or shrink?{' '}
            <a href="#three-teams-heading">See three real teams</a>
            {' or '}
            <a
              href="#paste-repo"
              onClick={(event) => {
                const input = document.querySelector<HTMLInputElement>('#paste-repo input');
                if (input === null) return;
                event.preventDefault();
                input.scrollIntoView({ block: 'center' });
                input.focus({ preventScroll: true });
              }}
            >
              try your own repo
            </a>
          </p>
        </div>
        <p className="st-now">
          <span className="st-kicker">
            <i className="live-dot" aria-hidden="true" /> 2026 · Ghostflow · live
          </span>
          <span className="st-said">Your pull requests, simulated in this browser</span>
        </p>
      </div>

      <div className="st-stage" style={{ aspectRatio: `${stage.width} / ${stage.height}` }}>
        <svg className="st-svg" viewBox={`0 0 ${stage.width} ${stage.height}`} role="img" aria-label={`Cards of delivery.dyn: ${cards.map((card) => card.id).join(', ')}. Lines join each name on a card to its place in the diagram.`}>
          <CardStack cards={cards} layout={layout} />
          <g className={`token-lines${reduced ? '' : ' is-flowing'}`} style={{ opacity: era.tokens }} data-lines={lines.length}>
            {lines.map((line, index) => (
              <g key={index} data-token={line.from.token} data-element={line.to.element}>
                <path d={tokenPath(line)} className="token-line" />
                <circle cx={line.from.x} cy={line.from.y} r="2" className="token-dot" />
              </g>
            ))}
          </g>
        </svg>
        {plot === null ? null : (
          <div className="st-printout" style={{ ...slotStyle, opacity: era.printout }} inert={era.printout === 0}>
            <div className="printer" tabIndex={0} role="region" aria-label={`Line-printer plot of the ${plot.repo} baseline`}>
              <pre>{printedName(plot.text)}</pre>
            </div>
            <p className="st-plot-run">
              DYNAMO output, 1959 style · {plot.repo} baseline, run <RunId runId={plot.runId} />
            </p>
          </div>
        )}
        <div className="st-diagram" style={diagramStyle} inert={era.diagram === 0}>
          <StockFlow baseline={baseline} scenario={baseline} mode="hero" />
        </div>
      </div>

      {wide ? null : (
        <ul className="st-phone-flow" aria-label={`The same diagram in large type: baseline at week ${DEFAULT_WEEKS}`}>
          {PHONE_BOXES.map(([name, label]) => (
            <li key={name} className={name === 'GHOST' ? 'is-ghost' : undefined}>
              <span className="st-phone-name">{name}</span>
              <span className="st-phone-value">{shortValue(readAt(baseline, name, DEFAULT_WEEKS))}</span>
              <span className="st-phone-label">{label}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="st-era">
        <label htmlFor={sliderId} className="visually-hidden">
          Era
        </label>
        <span className="st-year" aria-hidden="true">
          {ERA_FIRST}
        </span>
        <input
          id={sliderId}
          type="range"
          min={ERA_FIRST}
          max={ERA_LAST}
          step={1}
          value={year}
          aria-valuetext={eraText(year)}
          style={{ '--era': `${((year - ERA_FIRST) / (ERA_LAST - ERA_FIRST)) * 100}%` } as CSSProperties}
          onChange={(event) => {
            touched.current = true;
            setOwn(clampYear(Number(event.target.value)));
          }}
          onPointerDown={() => {
            touched.current = true;
          }}
          onKeyDown={() => {
            touched.current = true;
          }}
        />
        <span className="st-year" aria-hidden="true">
          {ERA_LAST}
        </span>
      </div>
      <p className="st-caption">
        In 1959 DYNAMO ran on an IBM 704 at MIT, grown from Forrester's study of General Electric's hiring swings. Today the
        same kind of equations run in your browser on your team's pull requests ({twin.repo} shown, its baseline at week {DEFAULT_WEEKS}).
      </p>
    </section>
  );
}
