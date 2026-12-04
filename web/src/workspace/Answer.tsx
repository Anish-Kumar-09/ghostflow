import { useMemo } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { RunId } from '../components/SourceTag.tsx';
import type { TwinRepo } from '../data/types.ts';
import { prs } from '../format.ts';
import { FACT_WEEK } from '../twin/facts.ts';
import { reviewersToHold } from '../twin/decision.ts';
import { readAt } from '../twin/read-run.ts';
import type { ScenarioRuns } from '../twin/run-scenario.ts';

export interface AnswerProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  /**
   * The deferred overrides from TwinWorkspace — already debounced so the computation does not block typing.
   * When REVIEWERS is in this set, it is excluded from the overrides passed to reviewersToHold (the user is exploring
   * reviewer counts; we still want to tell them what count the queue needs).
   */
  readonly deferredOverrides: Readonly<Record<string, number>>;
  /** The runs of those overrides, the same ones the tiles read. */
  readonly runs: ScenarioRuns;
}

/**
 * The answer panel: a full-width section placed above ws-grid in the scenario panel. When no overrides are set it
 * invites the user to change a lever. When overrides are active it shows the queue outlook and staffing recommendation,
 * both computed by the engine using the deferred overrides.
 */
export function Answer({ twin, model, deferredOverrides, runs }: AnswerProps) {
  const hasOverrides = Object.keys(deferredOverrides).length > 0;

  // Memoised computation — depends on deferred overrides so it does not block typing.
  const result = useMemo(() => {
    if (!hasOverrides) return null;

    // Exclude REVIEWERS from overrides for reviewersToHold — when user is dragging REVIEWERS, we
    // still want to show how many reviewers the queue needs (using all other overrides).
    const otherOverrides: Record<string, number> = {};
    for (const [key, value] of Object.entries(deferredOverrides)) {
      if (key !== 'REVIEWERS') otherOverrides[key] = value;
    }

    return { reviewers: reviewersToHold(twin, model, otherOverrides) };
  }, [twin, model, deferredOverrides, hasOverrides]);

  if (!hasOverrides || result === null) {
    return (
      <section className="answer-panel" aria-label="Decision answer">
        <p className="answer-empty">Change a lever to get an answer.</p>
      </section>
    );
  }

  const { reviewers } = result;
  const baselineRevq = readAt(runs.baseline, 'REVQ', FACT_WEEK);
  const scenarioRevq = readAt(runs.scenario, 'REVQ', FACT_WEEK);

  // Determine the staffing message.
  let staffingText: string;
  let runId: string | null = null;

  if (reviewers === null) {
    staffingText = 'No reviewer count in range keeps the queue down.';
  } else if (reviewers.extra > 0) {
    const percent = Math.round((reviewers.extra / reviewers.current) * 100);
    staffingText =
      twin.sampledFrom === undefined
        ? `To keep the review queue as short as it would be without this change, you need about ${percent}% more review capacity: about ${reviewers.extra} more reviewer${reviewers.extra === 1 ? '' : 's'} (${reviewers.needed} instead of ${reviewers.current}).`
        : `To keep the review queue as short as it would be without this change, you need about ${percent}% more review capacity.`;
    runId = reviewers.runId;
  } else {
    staffingText = 'No extra reviewers needed: the review queue is no longer than it would be without this change.';
    runId = reviewers.runId;
  }

  return (
    <section className="answer-panel" aria-label="Decision answer">
      <p className="answer-headline">
        Review queue: {prs(baselineRevq)} to {prs(scenarioRevq)} PRs by week {FACT_WEEK}.
      </p>
      <p className="answer-staffing">{staffingText}</p>
      <p className="answer-note">
        <span>
          {twin.sampledFrom === undefined
            ? 'Reviewers are counted as people who authored merged PRs, so read this as a ratio.'
            : `Built from a sample: ${(twin.sampleRead ?? 0).toLocaleString('en-US')} of ${twin.sampledFrom.toLocaleString('en-US')} PRs read, the same number each week, each standing for the others of its week. Read the direction and the percentage; counts are estimates.`}
        </span>
        {runId !== null ? <RunId runId={runId} /> : null}
      </p>
    </section>
  );
}
