import type { RunResult } from '@reality-twin/engine';
import { Figure } from './Figure.tsx';

export interface PipelineDiagramProps {
  readonly baseline: RunResult;
  readonly week: number;
}

/**
 * The delivery pipeline as stocks and flows: new work flows into the Backlog, then Review, then Merged, and ghost work
 * (rework) loops from Merged back to the Backlog. Every number is the Baseline's value at the chosen week, with its
 * Source_Tag. The boxes are Levels, the arrows between them are rates.
 */
export function PipelineDiagram({ baseline, week }: PipelineDiagramProps) {
  const at = { result: baseline, week };
  return (
    <div className="pipeline" role="group" aria-label={`Delivery pipeline in week ${week}`}>
      <div className="flow flow-arrive">
        <Figure label="New work opened" variable="ARRIVE" unit="PRs/week" {...at} />
        <span className="flow-arrow" aria-hidden="true" />
      </div>
      <div className="stock stock-backlog">
        <h3>Backlog</h3>
        <p className="small muted">PRs waiting for a reviewer</p>
        <Figure label="In the backlog" variable="BACKLOG" unit="PRs" {...at} />
      </div>
      <div className="flow flow-start">
        <Figure label="Reach a reviewer" variable="START" unit="PRs/week" {...at} />
        <span className="flow-arrow" aria-hidden="true" />
      </div>
      <div className="stock stock-review">
        <h3>Review</h3>
        <p className="small muted">PRs being reviewed</p>
        <Figure label="In review" variable="REVIEW" unit="PRs" {...at} />
      </div>
      <div className="flow flow-merge">
        <Figure label="Merging" variable="MERGE" unit="PRs/week" {...at} />
        <span className="flow-arrow" aria-hidden="true" />
      </div>
      <div className="stock stock-merged">
        <h3>Merged</h3>
        <p className="small muted">PRs merged since the run started</p>
        <Figure label="Merged so far" variable="MERGED" unit="PRs" {...at} />
      </div>
      <div className="ghost-loop">
        <h3>
          <span aria-hidden="true">👻 </span>Ghost work
        </h3>
        <p className="small muted">Rework: defects found after merge come back as new PRs, back to the Backlog</p>
        <div className="ghost-figures">
          <Figure label="Ghost work waiting" variable="GHOST" unit="PRs" {...at} />
          <Figure label="Rework re-entering" variable="REWK" unit="PRs/week" {...at} />
        </div>
      </div>
    </div>
  );
}
