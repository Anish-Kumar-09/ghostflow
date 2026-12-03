import { OTHER_REPO, REPOS, answerTwin, expect, failTwin, hangTwin, test } from './shared.ts';

test('a pasted repository opens its twin from the recorded summary', async ({ page }) => {
  await answerTwin(page);
  await page.goto('/');
  await page.getByRole('textbox').fill(`https://github.com/${OTHER_REPO}`);
  await page.getByRole('button', { name: 'Open twin' }).click();
  await expect(page).toHaveURL(new RegExp(`/twin/${OTHER_REPO}$`));
  await expect(page.getByRole('heading', { level: 1, name: OTHER_REPO })).toBeVisible();
  await expect(page.locator('.ghost-tile')).toBeVisible();
});

const CODES = [
  ['bad-name', 400],
  ['not-found', 404],
  ['private', 404],
  ['too-few', 422],
  ['too-busy', 422],
  ['rate-limited', 503],
  ['slow-down', 429],
  ['timeout', 504],
  ['unavailable', 503],
  ['failed', 502],
] as const;

for (const [code, status] of CODES) {
  test(`the code ${code} shows its message and the three preloaded twins`, async ({ page }) => {
    await failTwin(page, status, { code, message: `Message of ${code}.`, retryable: false });
    await page.goto(`/twin/${OTHER_REPO}`);
    await expect(page.getByRole('alert')).toHaveAttribute('data-code', code);
    for (const repo of REPOS) await expect(page.getByRole('link', { name: new RegExp(repo) })).toBeVisible();
  });
}

test('Cancel goes back to the start screen with the address kept', async ({ page }) => {
  await hangTwin(page);
  await page.goto(`/twin/${OTHER_REPO}`);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveValue(OTHER_REPO);
});
