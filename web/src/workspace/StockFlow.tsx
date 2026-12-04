import { useId, type CSSProperties, type ReactNode } from 'react';
import type { RunResult } from '@reality-twin/engine';
import { shortValue } from '../format.ts';
import { shortRunId } from '../components/SourceTag.tsx';
import { elementLit, useActive } from './active.ts';
import { ELEMENTS, LOOP_PATH, SUB_AT, VALUE_AT, VIEW, pointOnLoop, type ElementSpec } from './flow-layout.ts';
import { GHOST_LOOP_SECONDS, ghostPlan, type PlannedGhost } from '../twin/ghosts.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';
import { DEFAULT_WEEKS, PIPELINE_LAST_WEEK } from '../twin/run-scenario.ts';
import { usePrefersReducedMotion } from '../twin/use-reduced-motion.ts';

/** `scenario`: baseline and scenario at week 13. `hero`: the baseline at week 13 only (its label also gives week 0). */
export type FlowMode = 'hero' | 'scenario';

export interface StockFlowProps {
  readonly baseline: RunResult;
  readonly scenario: RunResult;
  readonly mode: FlowMode;
}

interface Readout {
  readonly from: number;
  readonly to: number;
  /** What the two numbers are, for the tooltip and the screen reader. */
  readonly basis: string;
}

/**
 * The two numbers of an Element. A box (a Level) is read at a week with `readAt`; a valve is the mean of its rate over the
 * last whole week (week 12 to 13), with `readWeekMean`, because a rate at one instant can mislead. The hero shows boxes only.
 */
export function readoutOf(spec: ElementSpec, mode: FlowMode, baseline: RunResult, scenario: RunResult): Readout | null {
  if (spec.kind === 'stock') {
    if (mode === 'hero') {
      return { from: readAt(baseline, spec.name, 0), to: readAt(baseline, spec.name, DEFAULT_WEEKS), basis: `week 0 to week ${DEFAULT_WEEKS} of the baseline` };
    }
    return { from: readAt(baseline, spec.name, DEFAULT_WEEKS), to: readAt(scenario, spec.name, DEFAULT_WEEKS), basis: `baseline to scenario at week ${DEFAULT_WEEKS}` };
  }
  if (mode === 'hero') return null;
  return {
    from: readWeekMean(baseline, spec.name, PIPELINE_LAST_WEEK),
    to: readWeekMean(scenario, spec.name, PIPELINE_LAST_WEEK),
    basis: `baseline to scenario, mean over week ${PIPELINE_LAST_WEEK} (the last whole week)`,
  };
}

function Valve({ x, y, size = 9, className }: { readonly x: number; readonly y: number; readonly size?: number; readonly className: string }) {
  const s = size;
  return (
    <g transform={`translate(${x} ${y})`} className={className}>
      <path d={`M${-s} ${-s}l${s} ${s}l${-s} ${s}z M${s} ${-s}l${-s} ${s}l${s} ${s}z`} className="valve" />
      <circle r="2.4" className="valve-dot" />
    </g>
  );
}

function GhostGlyph({ ghost, moving, set }: { readonly ghost: PlannedGhost; readonly moving: boolean; readonly set: 'scenario' | 'baseline' }) {
  const place = pointOnLoop(ghost.phase);
  const style = moving ? ({ animationDuration: `${GHOST_LOOP_SECONDS}s`, animationDelay: `${-ghost.phase * GHOST_LOOP_SECONDS}s` } as CSSProperties) : undefined;
  return (
    <g
      className={`flow-ghost ${set}${moving ? ' is-moving' : ''}`}
      style={style}
      transform={moving ? undefined : `translate(${place.x} ${place.y + ghost.lift})`}
      data-phase={ghost.phase}
    >
      <path d="M-6 6V-3a6 6 0 0112 0V6l-3-2-3 2-3-2-3 2z" className="flow-ghost-body" />
      <circle cx="-2.2" cy="-1.5" r="1.1" className="flow-ghost-eye" />
      <circle cx="2.2" cy="-1.5" r="1.1" className="flow-ghost-eye" />
    </g>
  );
}

function Scene() {
  return (
    <>
      <defs>
        <marker id="flow-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0L8 4L0 8z" className="arrowhead" />
        </marker>
        <marker id="flow-arrow-ghost" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0L8 4L0 8z" className="arrowhead ghosty" />
        </marker>
      </defs>
      <path d="M18 100c-8 0-12-10-5-14 0-9 12-11 16-5 7-3 14 4 11 10 6 4 2 12-5 9z" className="cloud" />
      <path d="M42 94H88M238 94H328M490 94H592" className="pipe" />
      <path d="M322 88l8 6-8 6zM584 88l8 6-8 6z" className="arrowhead" />
      <path d="M410 134V162" className="drain-line" markerEnd="url(#flow-arrow)" />
      <path d={LOOP_PATH} className="loop-line" markerEnd="url(#flow-arrow-ghost)" />
      <text x="14" y="20" className="svg-key">OPENH + OPENA</text>
      <text x="14" y="33" className="svg-sub">human + agent PRs opened</text>
      <text x="250" y="279" className="svg-sub">GENG feeds GHOST, REWK drains it</text>
      <g className="flow-legend" transform="translate(696 238)">
        <rect x="0" y="0" width="10" height="7" className="legend-stock" />
        <text x="15" y="7" className="svg-sub">stock (L)</text>
        <path d="M0 22l4-5 4 5-4 5z" className="legend-valve" />
        <text x="15" y="25" className="svg-sub">rate valve (R)</text>
        <circle cx="5" cy="37" r="3" className="legend-ghost" />
        <text x="15" y="40" className="svg-sub">ghost work</text>
      </g>
    </>
  );
}

function ElementView({ spec, hero, readout, label, baseline, scenario }: { readonly hero: boolean; readonly spec: ElementSpec; readonly readout: Readout | null; readonly label: string; readonly baseline: RunResult; readonly scenario: RunResult }) {
  const { active, setActive } = useActive();
  const lit = elementLit(active, spec.id);
  const at = VALUE_AT[spec.id];
  const from = readout === null ? null : shortValue(readout.from);
  const to = readout === null ? null : shortValue(readout.to);
  // The hero shows one value, at week 13 (the key says so): an arrow means baseline to scenario everywhere else.
  const value: ReactNode =
    from === null || to === null ? null : (
      <text x={at.x} y={at.y} textAnchor={at.anchor} className={spec.kind === 'stock' ? 'svg-value' : 'svg-rate'}>
        {hero ? <tspan className="svg-to">{to}</tspan> : (
          <>
            {from}
            <tspan className="svg-to"> {'\u2192'} {to}</tspan>
          </>
        )}
        {spec.id === 'ABANDR' ? <tspan className="svg-unit"> {spec.unit}</tspan> : null}
      </text>
    );
  const ghostly = spec.id === 'GHOST' || spec.id === 'REWK';
  const box = spec.box;
  return (
    <g
      className={`flow-el kind-${spec.kind}${ghostly ? ' ghostly' : ''}${lit ? ' is-lit' : ''}`}
      data-element={spec.id}
      data-baseline-run={baseline.runId}
      data-scenario-run={scenario.runId}
      tabIndex={0}
      role="group"
      aria-label={label}
      onMouseEnter={() => setActive({ kind: 'element', id: spec.id })}
      onMouseLeave={() => setActive(null)}
      onFocus={() => setActive({ kind: 'element', id: spec.id })}
      onBlur={() => setActive(null)}
    >
      <title>{label}</title>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} className="el-hit" rx="6" />
      {spec.kind === 'stock' ? (
        <>
          <rect x={box.x + 4} y={box.y + 4} width={box.w - 8} height={box.h - 8} className="stock-box" rx="3" />
          <text x={box.x + 16} y={box.y + (spec.id === 'GHOST' ? 21 : 26)} className="svg-name">{spec.name}</text>
          <text x={box.x + (spec.id === 'GHOST' ? 68 : 16)} y={box.y + (spec.id === 'GHOST' ? 21 : 43)} className="svg-desc">{spec.sub}</text>
        </>
      ) : spec.id === 'ARRIVE' ? (
        <>
          <Valve x={64} y={94} className="valve-g" />
          <text x="14" y="128" className="svg-key plain">ARRIVE</text>
        </>
      ) : spec.id === 'ABANDR' ? (
        <text x="418" y="156" className="svg-sub">ABANDR</text>
      ) : spec.id === 'REWK' ? (
        <>
          <Valve x={415} y={218} size={10} className="valve-g ghosty" />
          <text x="415" y="196" textAnchor="middle" className="svg-key ghosty">REWK</text>
          <text x="415" y="244" textAnchor="middle" className="svg-sub ghosty">{spec.sub}</text>
        </>
      ) : (
        <>
          <Valve x={spec.id === 'START' ? 283 : 540} y={94} className="valve-g" />
          <text x={spec.id === 'START' ? 283 : 540} y="62" textAnchor="middle" className="svg-key">{spec.name}</text>
        </>
      )}
      {value}
      {SUB_AT[spec.id] === undefined ? null : (
        <text x={at.x} y={SUB_AT[spec.id]} textAnchor={at.anchor} className="svg-sub">
          {spec.sub}
        </text>
      )}
    </g>
  );
}

/**
 * The delivery pipeline drawn from the model: every Element is a variable of `delivery.dyn` with its DYNAMO name, its two
 * numbers read from engine runs, and a place in the cross highlight with the editor's cards. The ghosts on the rework loop
 * are as many as the runs' `REWK` rate gives (`ghostPlan`), the baseline's quieter. The one drawing serves the start screen
 * (`hero`) and the workspace (`scenario`).
 */
export function StockFlow({ baseline, scenario, mode }: StockFlowProps) {
  const titleId = useId();
  const reduced = usePrefersReducedMotion();
  const moving = !reduced;
  const hero = mode === 'hero';
  const ghostsOf = (run: RunResult) => ghostPlan(readWeekMean(run, 'REWK', PIPELINE_LAST_WEEK));
  const scenarioGhosts = ghostsOf(hero ? baseline : scenario);
  const baselineGhosts = hero ? [] : ghostsOf(baseline);
  const ids = `baseline run ${shortRunId(baseline.runId)}${hero ? '' : `, scenario run ${shortRunId(scenario.runId)}`}`;
  return (
    <>
    {hero ? null : <p className="flow-hint">Swipe the diagram sideways to see MERGED.</p>}
    <div className="flow-scroll" role="region" aria-label="Stock and flow diagram" tabIndex={0}>
    <svg className={`stockflow mode-${mode}`} viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} role="group" aria-labelledby={titleId}>
      <title id={titleId}>Stock and flow diagram of the delivery pipeline, {ids}</title>
      <Scene />
      {hero ? (
        <text x={VIEW.width - 8} y="20" textAnchor="end" className="svg-sub flow-key">
          baseline at week {DEFAULT_WEEKS} · MERGED counts all {DEFAULT_WEEKS} weeks
        </text>
      ) : null}
      <g className="ghost-set baseline" data-ghosts={baselineGhosts.length}>
        {baselineGhosts.map((ghost) => (
          <GhostGlyph key={ghost.index} ghost={ghost} moving={moving} set="baseline" />
        ))}
      </g>
      {ELEMENTS.map((spec) => {
        const readout = readoutOf(spec, mode, baseline, scenario);
        const numbers = readout === null ? 'no value shown' : `${shortValue(readout.from)} to ${shortValue(readout.to)} ${spec.kind === 'stock' ? 'PRs' : 'PRs per week'}, ${readout.basis}`;
        const label = `${spec.name}, ${spec.sub}, ${numbers}, ${ids}`;
        return <ElementView key={spec.id} hero={hero} spec={spec} readout={readout} label={label} baseline={baseline} scenario={scenario} />;
      })}
      <g className="ghost-set scenario" data-ghosts={scenarioGhosts.length}>
        {scenarioGhosts.map((ghost) => (
          <GhostGlyph key={ghost.index} ghost={ghost} moving={moving} set="scenario" />
        ))}
      </g>
    </svg>
    </div>
    </>
  );
}
