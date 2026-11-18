import { COMPARE_OUTPUTS, COMPARE_WEEKS, type Comparison } from '@reality-twin/ingest/src/scenarios/compare.ts';
import { fixed1 } from '../format.ts';
import { RunTag } from './SourceTag.tsx';

interface OutputInfo {
  readonly label: string;
  readonly unit: string;
  /** Shows a value of this output: one decimal, or percentage points for the rework share. */
  readonly text: (value: number) => string;
}

const points = (value: number): string => `${(value * 100).toFixed(1)}`;

const OUTPUTS: Readonly<Record<string, OutputInfo>> = {
  LEADTM: { label: 'Lead time', unit: 'weeks', text: fixed1 },
  REVQ: { label: 'Review queue', unit: 'PRs', text: fixed1 },
  MERGWK: { label: 'Merges per week', unit: 'PRs/week', text: fixed1 },
  GHOST: { label: 'Ghost work', unit: 'PRs', text: fixed1 },
  RWSHR: { label: 'Rework share of new PRs', unit: '% points', text: points },
};

/** A change with its sign written out, and "no change" for a change that rounds to zero. */
function signed(delta: number, text: (value: number) => string): string {
  const shown = text(Math.abs(delta));
  if (Number.parseFloat(shown) === 0) return 'no change';
  return `${delta < 0 ? '\u2212' : '+'}${shown}`;
}

/**
 * The change from the Baseline to the Scenario at weeks 4, 8 and 13 for the five outputs, exactly as `compare` returned it.
 * Each cell shows the change and, beneath it, the two values it is the difference of.
 */
export function DeltaTable({ comparison }: { readonly comparison: Comparison }) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Change from the baseline to the scenario">
      <table className="table delta-table">
        <caption>
          Scenario minus baseline, as the engine computed it. Baseline <RunTag runId={comparison.aRunId} />, scenario{' '}
          <RunTag runId={comparison.bRunId} />.
        </caption>
        <thead>
          <tr>
            <th scope="col">Output</th>
            {COMPARE_WEEKS.map((week) => (
              <th key={week} scope="col">
                Week {week}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARE_OUTPUTS.map((variable) => {
            const info = OUTPUTS[variable];
            if (info === undefined) throw new Error(`Expected a label for ${variable}.`);
            return (
              <tr key={variable}>
                <th scope="row">
                  {info.label} <span className="small muted">({info.unit})</span>
                </th>
                {COMPARE_WEEKS.map((week) => {
                  const row = comparison.deltas.find((delta) => delta.week === week && delta.variable === variable);
                  if (row === undefined) throw new Error(`Expected a comparison of ${variable} at week ${week}.`);
                  return (
                    <td key={week}>
                      <span className="delta">{signed(row.delta, info.text)}</span>
                      <span className="small muted block">
                        {info.text(row.a)} to {info.text(row.b)}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
