// Feature: twin-app, Property 3: Interpret keeps only valid overrides
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { handleInterpret } from './interpret.ts';
import { CONFIGURED, postJson, replying } from './llm.testutil.ts';
import { parameterNamed } from './shared/parameters.ts';

const names = fc.oneof(
  fc.constantFrom('AGSHR', 'REVIEWERS', 'PRCAP', 'TESTGATE', 'agshr', '__proto__', 'constructor', 'USEARR', 'ARRATE'),
  fc.string({ maxLength: 60 }),
);

const values = fc.oneof(
  fc.double(),
  fc.integer({ min: -5, max: 60 }),
  fc.constantFrom(0, 1, 0.4, 0.5, 1.5, -1, 1e308, -1e308, 50, 51, 0.1, 0.05),
  fc.constantFrom('NaN', 'Infinity', '-Infinity', '0.4', '', 'null', 'true'),
  fc.constant(null),
  fc.boolean(),
  fc.array(fc.integer(), { maxLength: 3 }),
  fc.dictionary(fc.string({ maxLength: 5 }), fc.integer(), { maxKeys: 3 }),
);

const overridesObject = fc.dictionary(names, values, { maxKeys: 8 });

const replies = fc
  .record({
    body: fc.oneof(
      fc.record({ overrides: overridesObject, unrecognised: fc.array(fc.string({ maxLength: 80 }), { maxLength: 4 }) }),
      fc.record({ overrides: fc.anything() }),
      fc.anything(),
    ),
    before: fc.constantFrom('', 'Here you go: ', 'Use {braces} first. ', '```json\n'),
    after: fc.constantFrom('', '\n```', ' Done.'),
  })
  .map(({ body, before, after }) => `${before}${JSON.stringify(body)}${after}`);

describe('Property 3: interpret keeps only valid overrides', () => {
  it('has only valid names and values in overrides, and every dropped entry in rejected', async () => {
    await fc.assert(
      fc.asyncProperty(replies, async (reply) => {
        const response = await handleInterpret(postJson({ text: 'what if' }), CONFIGURED, replying(reply).http);
        expect(response.status).toBe(200);
        const result = (await response.json()) as {
          status: string;
          overrides?: Record<string, unknown>;
          rejected?: Array<{ name: string; reason: string }>;
        };
        if (result.status !== 'ok') {
          expect(result.status).toBe('unparseable');
          return;
        }
        const kept = result.overrides ?? {};
        for (const [name, value] of Object.entries(kept)) {
          const parameter = parameterNamed(name);
          expect(parameter).toBeDefined();
          expect(typeof value).toBe('number');
          const number = value as number;
          expect(Number.isFinite(number)).toBe(true);
          expect(number).toBeGreaterThanOrEqual(parameter?.min ?? Number.NaN);
          expect(number).toBeLessThanOrEqual(parameter?.max ?? Number.NaN);
          if (parameter?.integer === true) expect(Number.isInteger(number)).toBe(true);
        }
        // Every entry of the proposed overrides is either kept or rejected.
        const start = reply.indexOf('{"overrides":');
        if (start >= 0) {
          const proposed = firstOverrides(reply);
          const rejected = new Set((result.rejected ?? []).map((entry) => entry.name));
          for (const name of Object.keys(proposed)) {
            if (!Object.hasOwn(kept, name)) expect(rejected.has(name.slice(0, 40))).toBe(true);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});

/** The overrides object of the first JSON object in the reply, read the way the handler reads it. */
function firstOverrides(reply: string): Record<string, unknown> {
  for (let start = reply.indexOf('{'); start >= 0; start = reply.indexOf('{', start + 1)) {
    for (let end = reply.lastIndexOf('}'); end > start; end = reply.lastIndexOf('}', end - 1)) {
      try {
        const parsed: unknown = JSON.parse(reply.slice(start, end + 1));
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          const overrides = (parsed as { overrides?: unknown }).overrides;
          if (typeof overrides === 'object' && overrides !== null && !Array.isArray(overrides)) return overrides as Record<string, unknown>;
          return {};
        }
      } catch {
        // try a shorter slice
      }
    }
  }
  return {};
}
