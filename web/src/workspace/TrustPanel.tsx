import type { MouseEvent } from 'react';
import { CalibrationCard } from '../components/CalibrationCard.tsx';
import type { TwinRepo } from '../data/types.ts';
import { verdictLabel } from '../twin/verdict.ts';

/** The first words of the Trust tab: what the twin is for, before any error figure. */
export const TRUST_PURPOSE =
  'The twin compares rollout choices against a calibrated baseline. This page shows how it did on weeks it had not seen.';

/**
 * The Trust tab: the purpose sentence first, then the calibration card (verdict, errors, pooled constants, earlier
 * calibrations and limits). The verdict is the one `verdictOf` computed; nothing here recomputes it.
 */
export function TrustPanel({ twin }: { readonly twin: TwinRepo }) {
  return (
    <div className="trust-panel">
      <p className="trust-purpose">{TRUST_PURPOSE}</p>
      <CalibrationCard calibration={twin.calibration} asOf={twin.asOf} />
    </div>
  );
}

/**
 * The one line of the Scenario tab about the backtest: what the twin is, the verdict in short words, and a link to Trust.
 * No other part of the Scenario tab states the verdict.
 */
export function SlimNote({ twin, trustHref, onTrust }: { readonly twin: TwinRepo; readonly trustHref: string; readonly onTrust: () => void }) {
  return (
    <p className="slim-note">
      <strong>Policy lab, not a forecaster.</strong> The twin shows how your pipeline reacts to a change, not what will happen.
      Backtest: <span className="slim-verdict">{verdictLabel(twin.calibration).toLowerCase()}</span>{' '}
      <span aria-hidden="true">{'→'}</span>{' '}
      <a
        href={trustHref}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onTrust();
        }}
      >
        Trust
      </a>
      .
    </p>
  );
}
