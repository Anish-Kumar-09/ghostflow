import type { TwinRepo } from '../data/types.ts';
import { count, wholePercent } from '../format.ts';
import { SourceTag } from './SourceTag.tsx';
import { VerdictBadge } from './VerdictBadge.tsx';

/** The name of a repository, what was analysed (from its snapshot) and the backtest verdict. */
export function TwinHeader({ twin }: { readonly twin: TwinRepo }) {
  return (
    <header className="twin-head">
      <h1>{twin.repo}</h1>
      <p className="muted">
        {count(twin.prCount)} PRs analysed since {twin.windowStart}, as of {twin.asOf}; at least {wholePercent(twin.agentShare)} by
        agents (a lower bound) and {count(twin.reworkPrCount)} rework PRs.{' '}
        <SourceTag source={{ kind: 'file', file: 'snapshot', asOf: twin.asOf }} />
      </p>
      <VerdictBadge calibration={twin.calibration} />
    </header>
  );
}
