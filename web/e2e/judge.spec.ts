import { expect, test } from '@playwright/test';

/**
 * The 60-second path, end to end on the production build with no LLM configured. Every request must stay on the same
 * origin: the browser loads static files and the bundled data, and nothing else (requirement 7.3, 8.4).
 */
test('the judge path runs in four steps with no request leaving the origin', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return;
    if (url.origin !== origin) foreign.push(request.url());
  });

  await page.goto('/?judge=1');
  const guide = page.locator('.judge-guide');
  await expect(guide).toBeVisible();

  // Step 1: the pipeline.
  await expect(guide.getByRole('heading', { name: 'Meet the twin' })).toBeVisible();

  // Steps 2 to 4, one Next each.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('heading', { name: 'How far to trust it' })).toBeVisible();
  // Step 2: the calibration card shows the backtest verdict, whichever way it went.
  await expect(page.locator('#calibration .verdict-label')).toHaveText(/^(Beat|Did not beat) the naive forecast$/);

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('heading', { name: 'Let agents write 40% of the PRs' })).toBeVisible();

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('heading', { name: 'Add a test gate' })).toBeVisible();

  // The end of the path: the ghost lanes of today, 40% agents and 40% agents plus the gate.
  await expect(page.locator('ul.ghost-lanes')).toHaveAttribute('data-lanes', '3');

  expect(foreign, `requests left the origin ${origin}: ${foreign.join(', ')}`).toEqual([]);
});
