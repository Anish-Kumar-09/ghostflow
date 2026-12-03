import type { Page } from '@playwright/test';
import { OTHER_REPO, REPO, REPOS, answerTwin, expect, failTwin, hangTwin, test } from './shared.ts';

/** The phone the layout is held to. Nothing on a page may be wider than this window. */
const PHONE = { width: 375, height: 812 };

/** The page is as wide as the window: no sideways scroll, and no element sticks out past the right edge. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(widths.scroll, `scrollWidth ${widths.scroll} is wider than the window ${widths.window}`).toBeLessThanOrEqual(widths.window);
  // An element can overflow and be clipped by an ancestor, so scrollWidth stays small while text is cut off.
  const clipped = await page.evaluate(() => {
    const limit = window.innerWidth;
    const out: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('main *, header *, footer *')) {
      if (element.closest('.printer, .table-scroll, .flow-scroll') !== null) continue; // these scroll inside their own box
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.right > limit + 1) out.push(`${element.tagName.toLowerCase()}.${element.className} right=${Math.round(box.right)}`);
    }
    return out.slice(0, 5);
  });
  expect(clipped, `elements past the right edge: ${clipped.join('; ')}`).toEqual([]);
}

test.describe('no sideways scroll at 375 px', () => {
  test.use({ viewport: PHONE });

  test('start screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  for (const repo of REPOS) {
    test(`twin view of ${repo}`, async ({ page }) => {
      await page.goto(`/twin/${repo}`);
      await expect(page.getByRole('heading', { level: 1, name: repo })).toBeVisible();
      await expectNoSidewaysScroll(page);
    });
  }

  test('trust tab', async ({ page }) => {
    await page.goto(`/twin/${REPO}?view=trust`);
    await expect(page.locator('#calibration .verdict-label')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('workspace with the whole deck, the table and the line printer open', async ({ page }) => {
    await page.goto(`/twin/${REPO}`);
    await page.getByRole('button', { name: /Show all 52 cards/ }).click();
    await page.getByRole('button', { name: '1959 line printer' }).click();
    await expect(page.locator('.printer pre').first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.getByRole('button', { name: 'Modern' }).click();
    for (const summary of await page.locator('details > summary').all()) if (await summary.isVisible()) await summary.click();
    await expectNoSidewaysScroll(page);
  });

  test('wait view, error view and a looked-up twin', async ({ page }) => {
    await hangTwin(page);
    await page.goto(`/twin/${OTHER_REPO}`);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.unroute('**/api/twin*');
    await failTwin(page, 404, { code: 'not-found', message: 'Not found.', retryable: false });
    await page.goto(`/twin/${OTHER_REPO}`);
    await expect(page.getByRole('alert')).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.unroute('**/api/twin*');
    await answerTwin(page);
    await page.goto(`/twin/${OTHER_REPO}`);
    await expect(page.locator('.ghost-tile')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
