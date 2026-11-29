import { ENGINE_SEMANTICS_VERSION } from '@reality-twin/engine';
import { describe, expect, it } from 'vitest';
import { handleTwin } from '../twin/handler.ts';
import { harness, twinRequest } from '../twin/twin.testutil.ts';
import { isTwinReply, LIMITS, LOOKUP_CODES } from './twin-reply.ts';

const COARSE = { REVRATE: [0.5, 2, 8], REVDLY: [0.2, 1, 4], REWTIM: [0.5, 2, 6] };

async function okReply(): Promise<Record<string, unknown>> {
  const { deps } = harness();
  const response = await handleTwin(twinRequest('acme/widgets'), { ...deps, grid: COARSE });
  return (await response.json()) as Record<string, unknown>;
}

type Json = Record<string, unknown>;
const clone = (value: Json): Json => JSON.parse(JSON.stringify(value)) as Json;

describe('isTwinReply', () => {
  it('accepts a reply the function made and every error code', async () => {
    expect(isTwinReply(await okReply())).toBe(true);
    for (const code of LOOKUP_CODES) expect(isTwinReply({ status: 'error', code, message: 'x' })).toBe(true);
    expect(isTwinReply({ status: 'error', code: 'rate-limited', message: 'x', retryAfterSeconds: 60 })).toBe(true);
  });

  it('rejects a reply made by another engine version', async () => {
    const reply = clone(await okReply());
    ((reply.summary as Json).calibration as Json).engineVersion = ENGINE_SEMANTICS_VERSION + 1;
    expect(isTwinReply(reply)).toBe(false);
  });

  it('rejects a reply with a missing field', async () => {
    const base = await okReply();
    for (const field of ['prCount', 'calibration', 'presets', 'repo']) {
      const reply = clone(base);
      delete (reply.summary as Json)[field];
      expect(isTwinReply(reply), field).toBe(false);
    }
    const noNotice = clone(base);
    delete noNotice.notice;
    expect(isTwinReply(noNotice)).toBe(false);
  });

  it('rejects a constant that is not a finite number', async () => {
    for (const bad of [Number.POSITIVE_INFINITY, Number.NaN, '3', null]) {
      const reply = clone(await okReply());
      (((reply.summary as Json).calibration as Json).constants as Json).REVRATE = bad;
      expect(isTwinReply(reply), String(bad)).toBe(false);
    }
  });

  it('rejects an unknown code, a wrong status and non-objects', () => {
    expect(isTwinReply({ status: 'error', code: 'nope', message: 'x' })).toBe(false);
    expect(isTwinReply({ status: 'error', code: 'failed' })).toBe(false);
    expect(isTwinReply({ status: 'maybe' })).toBe(false);
    expect(isTwinReply(null)).toBe(false);
    expect(isTwinReply([])).toBe(false);
  });

  it('keeps the limits of the design', () => {
    expect(LIMITS).toMatchObject({ weeks: 39, minPrs: 100, minTrainingMerged: 20, deadlineMs: 50_000, maxDurationS: 60 });
    expect(LIMITS.deadlineMs).toBeLessThan(LIMITS.maxDurationS * 1000);
  });
});
