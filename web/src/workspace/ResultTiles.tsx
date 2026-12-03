import { useMemo } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { compare, type Comparison } from '@reality-twin/ingest/src/scenarios/compare.ts';
import type { TwinRepo } from '../data/types.ts';
import { fixed1, signed1 } from '../format.ts';
import { SourceTag } from '../components/SourceTag.tsx';
import { FACT_WEEK } from '../twin/facts.ts';
import { readAt } from '../twin/read-run.ts';
import { runScenario, type ScenarioRuns } from '../twin/run-scenario.ts';

export interface ResultTilesProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly runs: ScenarioRuns;
  /** `compare(runs.baseline, runs.scenario)`. */
  readonly comparison: Comparison;
  /** The scenario's overrides, the ones that differ from the calibrated values. */
  readonly overrides: Readonly<Record<string, number>>;
}

function deltaOf(comparison: Comparison, variable: string): number {
  const row = comparison.deltas.find((entry) => entry.week === FACT_WEEK && entry.variable === variable);
  if (row === undefined) throw new Error(`Expected the comparison to have ${variable} at week ${FACT_WEEK}.`);
  return row.delta;
}

/**
 * The ghost work of the same scenario with the test gate switched the other way, from a third engine run. Returns the
 * change in ghost work (a `compare` delta) without the gate and with it, each with the run it came from.
 */
export function gateEffect(
  twin: TwinRepo,
  model: CheckedModel,
  runs: ScenarioRuns,
  comparison: Comparison,
  overrides: Readonly<Record<string, number>>,
): { readonly off: { readonly delta: number; readonly runId: string }; readonly on: { readonly delta: number; readonly runId: string } } | null {
  const gateOn = (overrides.TESTGATE ?? 0) === 1;
  const other = runScenario(twin, model, { ...overrides, TESTGATE: gateOn ? 0 : 1 }).scenario;
  const otherDelta = deltaOf(compare(runs.baseline, other), 'GHOST');
  const current = { delta: deltaOf(comparison, 'GHOST'), runId: runs.scenario.runId };
  const third = { delta: otherDelta, runId: other.runId };
  const pair = gateOn ? { off: third, on: current } : { off: current, on: third };
  return pair.off.delta === pair.on.delta ? null : pair;
}

function Tile({ title, big, line, source, className }: { readonly title: string; readonly big: string; readonly line: string; readonly source: string; readonly className?: string }) {
  return (
    <div className={className === undefined ? 'tile' : `tile ${className}`}>
      <h3 className="lbl">{title}</h3>
      <p className="tile-value">{big}</p>
      <p className="tile-line">{line}</p>
      <p className="tile-src">{source}</p>
    </div>
  );
}

/**
 * Three tiles, read at week 13: lead time, review queue and ghost work, each the change from the baseline (a `compare`
 * delta) with the two values it is between and the runs it came from. The ghost tile also gives the change with the test
 * gate off and on, from a third run.
 */
export function ResultTiles({ twin, model, runs, comparison, overrides }: ResultTilesProps) {
  const gate = useMemo(() => gateEffect(twin, model, runs, comparison, overrides), [twin, model, runs, comparison, overrides]);
  const ids = `${comparison.aRunId}..${comparison.bRunId}`;
  const between = (variable: string, unit: string) =>
    `baseline ${fixed1(readAt(runs.baseline, variable, FACT_WEEK))} \u2192 ${fixed1(readAt(runs.scenario, variable, FACT_WEEK))} ${unit}`;
  return (
    <div className="tiles">
      <div className="tile">
        <h3 className="lbl">Lead time</h3>
        <p className="tile-value">
          {signed1(deltaOf(comparison, 'LEADTM'))} <span className="tile-unit">weeks</span>
        </p>
        <p className="tile-line">{between('LEADTM', 'weeks')}</p>
        <p className="tile-src">
          <SourceTag source={{ kind: 'run', runId: ids, variable: 'LEADTM', week: FACT_WEEK }} />
        </p>
      </div>
      <div className="tile">
        <h3 className="lbl">Review queue</h3>
        <p className="tile-value">
          {signed1(deltaOf(comparison, 'REVQ'))} <span className="tile-unit">PRs</span>
        </p>
        <p className="tile-line">{between('REVQ', 'PRs')}</p>
        <p className="tile-src">
          <SourceTag source={{ kind: 'run', runId: ids, variable: 'REVQ', week: FACT_WEEK }} />
        </p>
      </div>
      <div className="tile ghost-tile" id="ghost-tile" tabIndex={-1} role="group" aria-labelledby="ghost-tile-title">
        <h3 className="lbl" id="ghost-tile-title">
          Ghost work
        </h3>
        <p className="tile-value">
          {gate === null ? (
            signed1(deltaOf(comparison, 'GHOST'))
          ) : (
            <>
              {signed1(gate.off.delta)} <span className="tile-to">{'\u2192'}</span> {signed1(gate.on.delta)}
            </>
          )}{' '}
          <span className="tile-unit">PRs</span>
        </p>
        <p className="tile-line">{gate === null ? between('GHOST', 'PRs') : 'without the test gate \u2192 with the test gate on'}</p>
        <p className="tile-src">
          {gate === null ? (
            <SourceTag source={{ kind: 'run', runId: ids, variable: 'GHOST', week: FACT_WEEK }} />
          ) : (
            <>
              <SourceTag source={{ kind: 'run', runId: `${comparison.aRunId}..${gate.off.runId}`, variable: 'GHOST', week: FACT_WEEK }} />{' '}
              <SourceTag source={{ kind: 'run', runId: `${comparison.aRunId}..${gate.on.runId}`, variable: 'GHOST', week: FACT_WEEK }} />
            </>
          )}
        </p>
      </div>
    </div>
  );
}
