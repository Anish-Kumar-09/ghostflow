import { check, linePrint, parse, run } from '@reality-twin/engine';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';

/**
 * Proves the toolchain in the browser: the engine parses, checks and runs the model text, the Line_Printer prints one
 * plot of the run, and the pure `compare` of twin-core is bundled with it. Replaced by the twin view in task 5.
 */
export function EngineProbe({ modelText }: { readonly modelText: string }) {
  const parsed = parse(modelText);
  if (!parsed.ok) return <p role="alert">The model has parse diagnostics.</p>;
  const checked = check(parsed);
  if (!checked.ok) return <p role="alert">The model has check diagnostics.</p>;
  const outcome = run(checked.model, { seed: 0, length: 13, prtper: 0, pltper: 1 });
  if (!outcome.ok) return <p role="alert">{outcome.error.message}</p>;
  const { deltas } = compare(outcome.result, outcome.result);
  return (
    <section>
      <pre>{linePrint(outcome.result, 0)}</pre>
      <p>{deltas.length} comparison rows.</p>
    </section>
  );
}
