import type { Calibration } from '@reality-twin/ingest';
import { describeCalibration } from '../twin/describe-calibration.ts';
import { SourceTag } from './SourceTag.tsx';
import { VerdictBadge } from './VerdictBadge.tsx';

export interface CalibrationCardProps {
  readonly calibration: Calibration;
  /** The date of the Snapshot that the calibration was made from. */
  readonly asOf: string;
}

/**
 * How far to trust the twin, in plain words: the backtest on weeks it had not seen, next to a naive forecast. It has
 * `id="calibration"` and `tabIndex={-1}` so that judge mode can move focus to it.
 */
export function CalibrationCard({ calibration, asOf }: CalibrationCardProps) {
  const description = describeCalibration(calibration);
  const { trainWeeks, holdoutWeeks } = calibration.settings;
  return (
    <section id="calibration" tabIndex={-1} className="panel calibration" aria-labelledby="calibration-title">
      <header className="panel-head">
        <h2 id="calibration-title">How far to trust the twin</h2>
        <SourceTag source={{ kind: 'file', file: 'calibration', asOf }} />
      </header>
      <VerdictBadge calibration={calibration} />
      <p>
        The twin was fitted on {trainWeeks} weeks of history, then scored on the next {holdoutWeeks} weeks, which it had not
        seen, against a naive forecast that repeats the average of the last four weeks it saw. It is a policy lab: it compares scenarios
        with a calibrated baseline. It is not a forecaster.
      </p>

      <div className="table-scroll" tabIndex={0} role="region" aria-label="Backtest errors by output">
        <table className="table table-stack">
          <caption className="visually-hidden">Backtest errors by output</caption>
          <thead>
            <tr>
              <th scope="col">Output</th>
              <th scope="col">Training error</th>
              <th scope="col">Holdout error</th>
              <th scope="col">Naive forecast error</th>
              <th scope="col">Twin against naive</th>
              <th scope="col">Weeks scored</th>
            </tr>
          </thead>
          <tbody>
            {description.rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td data-label="Training error">{row.training}</td>
                <td data-label="Holdout error">{row.holdout}</td>
                <td data-label="Naive forecast error">{row.naive}</td>
                <td data-label="Twin against naive">{row.comparison}</td>
                <td data-label="Weeks scored">{row.weeksScored}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="small muted">
        Each error is the average miss as a share of the real weekly number. Above 100% means the average miss was bigger than the
        number itself.
      </p>
      <p>{description.pooled}</p>

      <h3>Earlier calibrations of this repository</h3>
      <p className="small muted">{description.historyNote}</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Holdout errors of each calibration version">
        <table className="table table-stack">
          <caption className="visually-hidden">Holdout errors of each calibration version</caption>
          <thead>
            <tr>
              <th scope="col">Version</th>
              <th scope="col">Verdict</th>
              <th scope="col">Holdout merges error</th>
              <th scope="col">Holdout open PRs error</th>
            </tr>
          </thead>
          <tbody>
            {description.history.map((row) => (
              <tr key={row.version}>
                <th scope="row">
                  v{row.version}
                  {row.current ? ' (shown)' : ''}
                </th>
                <td data-label="Verdict">{row.verdict}</td>
                <td data-label="Holdout merges error">{row.holdoutMerges}</td>
                <td data-label="Holdout open PRs error">{row.holdoutWip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Limits of the data</h3>
      <ul className="limits">
        {description.limits.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </section>
  );
}
