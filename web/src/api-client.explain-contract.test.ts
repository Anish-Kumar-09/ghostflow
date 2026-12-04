import { describe, expect, it } from 'vitest';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';
import { handleExplain } from '../../api/_lib/explain.ts';
import { postExplain, type FetchFn } from './api-client.ts';
import { fixtureModel, fixtureTwin } from './app.testutil.ts';
import { buildFacts } from './twin/facts.ts';
import { runScenario } from './twin/run-scenario.ts';
import { gateEffect } from './workspace/ResultTiles.tsx';

describe('the explain request the page sends passes the function check', () => {
  it('real facts with full 64-character run IDs get a 200, not a 400', async () => {
    const twin = fixtureTwin();
    const model = fixtureModel();
    const overrides = { AGSHR: 0.4, TESTGATE: 1 };
    const runs = runScenario(twin, model, overrides);
    const comparison = compare(runs.baseline, runs.scenario);
    const facts = buildFacts(runs.baseline, runs.scenario, comparison, gateEffect(twin, model, runs, comparison, overrides));
    expect(facts.some((fact) => fact.runId.length > 40)).toBe(true);

    const statuses: number[] = [];
    const server: FetchFn = async (url, init) => {
      const response = await handleExplain(new Request(`http://local${String(url)}`, init), {}, () => Promise.reject(new Error('no network')));
      statuses.push(response.status);
      return response;
    };
    const reply = await postExplain(facts, 13, server);
    expect(statuses).toEqual([200]);
    expect(reply?.source).toBe('template');
  });
});
