/** Where a number on screen comes from: a run (with its variable and week) or one of the two data files. */
export type TagSource =
  | { readonly kind: 'run'; readonly runId: string; readonly variable: string; readonly week?: number }
  | { readonly kind: 'file'; readonly file: 'snapshot' | 'calibration'; readonly asOf: string };

/** The first characters of a Run_ID: enough to tell two runs apart on screen. */
export const SHORT_RUN_ID_LENGTH = 8;

export function shortRunId(runId: string): string {
  return runId.slice(0, SHORT_RUN_ID_LENGTH);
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
