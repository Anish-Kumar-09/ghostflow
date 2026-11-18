import { readFileSync } from 'node:fs';
import { check, parse, run } from '@reality-twin/engine';

const parsed = parse(readFileSync(new URL('../../engine/models/workforce-inventory.dyn', import.meta.url), 'utf8'));
const checked = parsed.ok ? check(parsed) : null;
const outcome = checked?.ok ? run(checked.model, { seed: 0 }) : null;
process.stdout.write(`${outcome?.ok ? `ok ${outcome.result.runId}` : 'failed'}\n`);
process.exit(outcome?.ok ? 0 : 1);
