/**
 * Writes `web/test-data/twin-data.json`: the Twin_Data that the build would make from the recorded fixture repository.
 * Component tests run under jsdom, which replaces the global `URL` and so cannot load the ingest readers; they read this
 * file instead. A node test (`twin-data.fixture.test.ts`) fails when the file differs from a fresh build of the fixture.
 * Run from the repository root: `node web/test-data/make-twin-data.ts`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildTwinData } from '../vite/build-twin-data.ts';

const modelText = readFileSync(new URL('../../engine/models/delivery.dyn', import.meta.url), 'utf8');
const data = buildTwinData(fileURLToPath(new URL('./repos/', import.meta.url)), modelText);
const target = new URL('./twin-data.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(data, null, 2)}\n`);
process.stdout.write(`Wrote ${fileURLToPath(target)}\n`);
