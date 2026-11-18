/** Where a number on screen comes from: a run (with its variable and week) or one of the two data files. */
export type TagSource =
  | { readonly kind: 'run'; readonly runId: string; readonly variable: string; readonly week?: number }
  | { readonly kind: 'file'; readonly file: 'snapshot' | 'calibration'; readonly asOf: string };

/** The first characters of a Run_ID: enough to tell two runs apart on screen. */
export const SHORT_RUN_ID_LENGTH = 8;

/** The short form of a Run_ID. A change cites two runs as `a..b`, and each side is shortened. */
export function shortRunId(runId: string): string {
  return runId
    .split('..')
    .map((part) => part.slice(0, SHORT_RUN_ID_LENGTH))
    .join('..');
}

/** A Run_ID as plain muted text, short on screen; the full ID is in its tooltip and in its text for a screen reader. */
export function RunId({ runId }: { readonly runId: string }) {
  return (
    <code className="run-id" title={`Run ${runId}`}>
      {shortRunId(runId)}
      <span className="visually-hidden"> (full Run_ID {runId})</span>
    </code>
  );
}

/** A Run_ID alone, as a short chip with the full ID in its text for a screen reader. */
export function RunTag({ runId }: { readonly runId: string }) {
  return (
    <code className="tag" title={`Run ${runId}`}>
      {shortRunId(runId)}
      <span className="visually-hidden"> (full Run_ID {runId})</span>
    </code>
  );
}

/**
 * The Source_Tag of a number: the short Run_ID and the variable (and the week), or the file it was read from with the
 * snapshot date. The full Run_ID is in the element's text for a screen reader and in its tooltip.
 */
export function SourceTag({ source }: { readonly source: TagSource }) {
  if (source.kind === 'file') {
    const label = source.file === 'snapshot' ? 'snapshot' : 'calibration';
    return (
      <code className="tag" title={`From the ${label} file of ${source.asOf}`}>
        {label} · {source.asOf}
      </code>
    );
  }
  const week = source.week === undefined ? '' : ` · wk ${source.week}`;
  return (
    <code className="tag" title={`Run ${source.runId}`}>
      {shortRunId(source.runId)} · {source.variable}
      {week}
      <span className="visually-hidden"> (full Run_ID {source.runId})</span>
    </code>
  );
}
