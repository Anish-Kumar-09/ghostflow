import type { RunResult } from '@reality-twin/engine';
import { fixed1 } from '../format.ts';
import { readAt } from '../twin/read-run.ts';
import { SourceTag } from './SourceTag.tsx';

export interface FigureProps {
  readonly label: string;
  readonly result: RunResult;
  readonly variable: string;
  readonly week: number;
  readonly unit: string;
}

/** One model number: its label, the engine value at a week, its unit and its Source_Tag. */
export function Figure({ label, result, variable, week, unit }: FigureProps) {
  const value = readAt(result, variable, week);
  return (
    <div className="figure" data-variable={variable}>
      <span className="figure-label">{label}</span>
      <span className="figure-value">
        {fixed1(value)}
        <span className="unit"> {unit}</span>
      </span>
      <SourceTag source={{ kind: 'run', runId: result.runId, variable, week }} />
    </div>
  );
}
