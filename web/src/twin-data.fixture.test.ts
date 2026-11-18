import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildTwinData } from '../vite/build-twin-data.ts';
import fixtureJson from '../test-data/twin-data.json';

/**
 * Component tests read `web/test-data/twin-data.json` because jsdom cannot load the ingest readers. This test (in the Node
 * environment) keeps that file equal to what the build would make from the recorded repository.
 */
describe('web/test-data/twin-data.json', () => {
  it('equals the Twin_Data built from the recorded fixture repository', () => {
    const modelText = readFileSync(new URL('../../engine/models/delivery.dyn', import.meta.url), 'utf8');
    const built = buildTwinData(fileURLToPath(new URL('../test-data/repos/', import.meta.url)), modelText);
    expect(fixtureJson).toEqual(JSON.parse(JSON.stringify(built)));
  });
});
