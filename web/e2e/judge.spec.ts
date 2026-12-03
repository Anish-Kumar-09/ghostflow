import { expect, test } from './shared.ts';

/** The 60-second path, end to end on the production build with no LLM configured (the fixture checks the origin). */
test('the judge path runs in five steps and calls no AI', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/')) posts.push(request.url());
  });
  await page.goto('/?judge=1');
  const guide = page.locator('.judge-guide');
  const next = page.getByRole('button', { name: 'Next' });
  await expect(guide.getByRole('heading', { name: '1959: a model on punched cards' })).toBeVisible();
  await expect(page.locator('#hero')).toHaveAttribute('data-era', '1959');

  await next.click();
  await expect(guide.getByRole('heading', { name: '2026: the same equations, live' })).toBeVisible();
  await expect(page.locator('#hero')).toHaveAttribute('data-era', '2026');

  await next.click();
  await expect(guide.getByRole('heading', { name: 'Open the twin' })).toBeVisible();
  await expect(page.locator('#program-editor')).toBeVisible();

  await next.click();
  await expect(guide.getByRole('heading', { name: 'Ask a what-if' })).toBeVisible();
  await expect(page.locator('.whatif-result')).toContainText('AGSHR=0.4');
  await expect(page.locator('.whatif-result')).toContainText('TESTGATE=1');

  await next.click();
  await expect(guide.getByRole('heading', { name: 'Follow the ghost work' })).toBeVisible();
  await expect(page.locator('#ghost-tile')).toContainText('without the test gate');
  await expect(next).toHaveCount(0);

  await page.getByRole('button', { name: 'Finish the tour' }).click();
  await expect(guide).toHaveCount(0);
  expect(posts).toEqual([]);
});
