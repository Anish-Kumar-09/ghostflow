import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';

/** A preloaded repository of `data/repos/`. */
export const REPO = 'twentyhq/twenty';
export const REPOS = ['grafana/grafana', 'supabase/supabase', 'twentyhq/twenty'] as const;
/** The repository of the recorded reply, which is not preloaded. */
export const OTHER_REPO = 'pmndrs/zustand';
export const JUDGE_STEPS = [1, 2, 3, 4, 5] as const;

const recorded = readFileSync(join(import.meta.dirname, '../test-data/twin-reply-pmndrs-zustand.json'), 'utf8');

/**
 * Antivirus software on a Windows machine can inject its own script into every page it sees, over plain HTTP. Those requests
 * are made by the antivirus, not by the app, and go to this one host name. Any other foreign host fails the test.
 */
const INJECTED_BY_ANTIVIRUS = /(^|\.)kaspersky-labs\.com$/;

/** Every test fails when a page asks for anything outside its origin. */
export const test = base.extend<{ sameOrigin: void }>({
  sameOrigin: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
      const foreign: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin && !INJECTED_BY_ANTIVIRUS.test(url.hostname)) foreign.push(request.url());
      });
      await use();
      expect(foreign, `requests left the origin ${origin}`).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Answers `/api/twin` with the recorded summary. */
export async function answerTwin(page: Page): Promise<void> {
  await page.route('**/api/twin*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: recorded }));
}

/** Answers `/api/twin` with an error body. */
export async function failTwin(page: Page, status: number, body: object): Promise<void> {
  await page.route('**/api/twin*', (route) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ status: 'error', ...body }) }));
}

/** Leaves `/api/twin` unanswered, so the wait view stays. */
export async function hangTwin(page: Page): Promise<void> {
  await page.route('**/api/twin*', () => undefined);
}
