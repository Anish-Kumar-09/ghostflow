import { useId, useMemo, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { TwinRepo } from '../data/types.ts';
import { count, fixed1 } from '../format.ts';
import { PIPELINE_LAST_WEEK, runScenario } from '../twin/run-scenario.ts';
import { PipelineDiagram } from './PipelineDiagram.tsx';
import { RunId } from './SourceTag.tsx';

/**
 * The pipeline today: the calibrated baseline as stocks and flows at a week the reader chooses. It has `id="pipeline"` and
 * `tabIndex={-1}` so that judge mode can move focus to it.
 */
export function PipelinePanel({ twin, model }: { readonly twin: TwinRepo; readonly model: CheckedModel }) {
  const [week, setWeek] = useState(0);
  const weekId = useId();
  const { baseline } = useMemo(() => runScenario(twin, model, {}), [twin, model]);
  return (
    <section id="pipeline" tabIndex={-1} className="panel" aria-labelledby="pipeline-title">
      <header className="panel-head">
        <h2 id="pipeline-title">The pipeline today</h2>
      </header>
      <p className="muted">
        The calibrated twin with no scenario applied (the baseline). Move the week to see how the stocks and flows change
        without any change of policy. Week 0 is the state at the snapshot date. A box is the count at the start of the
        week; an arrow is the average flow during that week.
      </p>
      <p className="small muted">
        {staleOpenSentence(twin)} A PR counts as reviewed at its first review of any kind, from a person or a bot.
      </p>
      <div className="week-picker">
        <label htmlFor={weekId}>Week</label>
        <input
          id={weekId}
          type="range"
          min={0}
          max={PIPELINE_LAST_WEEK}
          step={1}
          value={week}
          onChange={(event) => setWeek(Number(event.target.value))}
          aria-valuetext={`Week ${week} of ${PIPELINE_LAST_WEEK}`}
        />
        <output htmlFor={weekId}>{week}</output>
      </div>
      <PipelineDiagram baseline={baseline} week={week} />
      <p className="small muted">
        Every number here is from the baseline run <RunId runId={baseline.runId} />. Hover or focus a number for its variable
        and week.
      </p>
    </section>
  );
}

/**
 * One line on what the start state left out: the open PRs older than the stale cutoff, which calibration.staleOpen counts
 * and which are not in BKLG0 or REV0. The cutoff is the 95th percentile of the time to merge in the training weeks.
 */
export function staleOpenSentence(twin: TwinRepo): string {
  const stale = twin.calibration.staleOpen;
  if (stale === null || stale === undefined) return 'Week 0 holds the PRs open at the snapshot.';
  const cutoff = `older than ${fixed1(stale.cutoffWeeks)} weeks, the 95th percentile of the time to merge in the training weeks`;
  if (stale.stale === 0) return `Week 0 holds the ${count(stale.openPrs)} PRs open at the snapshot; none is ${cutoff}.`;
  const noun = stale.stale === 1 ? 'stale open PR' : 'stale open PRs';
  return `Week 0 leaves out ${count(stale.stale)} ${noun} (of ${count(stale.openPrs)} open at the snapshot), ${stale.stale === 1 ? 'which is' : 'which are'} ${cutoff}.`;
}
