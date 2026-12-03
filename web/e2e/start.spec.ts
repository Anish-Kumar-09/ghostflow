import { REPO, REPOS, expect, test } from './shared.ts';

test('the era slider opens on 2026 and moves between the line-printer plot and the diagram by keyboard', async ({ page }) => {
  await page.goto('/');
  const hero = page.locator('#hero');
  const slider = page.getByRole('slider', { name: 'Era' });
  await expect(hero).toHaveAttribute('data-era', '2026');
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(hero).toHaveAttribute('data-era', '1959');
  await expect(page.locator('.st-printout .printer')).toBeVisible();
  await page.keyboard.press('End');
  await expect(hero).toHaveAttribute('data-era', '2026');
  await expect(page.locator('.st-diagram [data-element="MERGED"]')).toBeVisible();
  // One value for each box: an arrow would read as baseline to scenario, as it does in the workspace.
  await expect(page.locator('.st-diagram .svg-value').first()).not.toContainText('→');
});

test('reduced motion opens on 2026 at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#hero')).toHaveAttribute('data-era', '2026', { timeout: 1000 });
});

test('the three repository cards open their twins', async ({ page }) => {
  await page.goto('/');
  for (const repo of REPOS) await expect(page.getByRole('link', { name: new RegExp(repo) })).toBeVisible();
  await page.getByRole('link', { name: new RegExp(REPO) }).click();
  await expect(page).toHaveURL(new RegExp(`/twin/${REPO}$`));
  await expect(page.getByRole('heading', { level: 1, name: REPO })).toBeVisible();
});

test('a malformed repository is refused on the page, with no request', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/twin')) asked.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('textbox').fill('not a repo');
  await page.getByRole('button', { name: 'Open twin' }).click();
  await expect(page.getByRole('alert')).toContainText('org/repo');
  await expect(page).toHaveURL(/\/$/);
  expect(asked).toEqual([]);
});
