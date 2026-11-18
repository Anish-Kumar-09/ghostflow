import { expect, test, type Page } from '@playwright/test';

/** The phone the layout is held to. Nothing on a page may be wider than this window. */
const PHONE = { width: 375, height: 812 };

const REPOS = ['twentyhq/twenty', 'supabase/supabase', 'grafana/grafana'] as const;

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
      if (element.closest('.printer, .table-scroll') !== null) continue; // these scroll inside their own box
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.right > limit + 1) out.push(`${element.tagName.toLowerCase()}.${element.className} right=${Math.round(box.right)}`);
    }
    return out.slice(0, 5);
  });
  expect(clipped, `elements past the right edge: ${clipped.join('; ')}`).toEqual([]);
}

test.describe('no sideways scroll at 375 px', () => {
  test.use({ viewport: PHONE });

  test('landing page', async ({ page }) => {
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

  test('lab and results: a preset applied, tables and the line printer opened', async ({ page }) => {
    await page.goto(`/twin/${REPOS[0]}`);
    await page.locator('.presets .button').first().click();
    await expect(page.getByRole('heading', { name: 'Baseline compared with the scenario' })).toBeVisible();
    await page.getByRole('button', { name: /line-printer plot/i }).click();
    await expect(page.locator('.printer pre').first()).toBeVisible();
    for (const summary of await page.locator('details > summary').all()) await summary.click();
    await expectNoSidewaysScroll(page);
  });
});
