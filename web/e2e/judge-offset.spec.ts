import type { Page } from '@playwright/test';
import { expect, test } from './shared.ts';

/**
 * The sticky judge guide must never cover what a step scrolls to. At each step, the heading (or label) of the step's target,
 * the part that gets focus, must lie fully below the guide and inside the window; so must the title of every tile. Checked at a desktop and at a phone width, where the guide has different heights.
 */
const TARGETS = ['hero', 'hero', 'program-editor', 'whatif', 'ghost-tile'] as const;

interface Box {
  readonly top: number;
  readonly bottom: number;
}

async function guideBottom(page: Page): Promise<number> {
  return page.evaluate(() => (document.querySelector('.judge-guide') as HTMLElement).getBoundingClientRect().bottom);
}

/** The box of the heading that labels the target, as the window sees it. */
async function headingBox(page: Page, target: string): Promise<Box> {
  return page.evaluate((id) => {
    const section = document.getElementById(id);
    const heading = section === null ? null : document.getElementById(section.getAttribute('aria-labelledby') ?? '');
    if (heading === null) throw new Error(`#${id} has no labelled heading`);
    const box = heading.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom };
  }, target);
}

async function expectBelowGuide(page: Page, box: Box, what: string): Promise<void> {
  const guide = await guideBottom(page);
  const height = await page.evaluate(() => window.innerHeight);
  expect(box.top, `${what} starts at ${box.top}, under the guide that ends at ${guide}`).toBeGreaterThanOrEqual(guide);
  expect(box.bottom, `${what} ends at ${box.bottom}, below the window of ${height}`).toBeLessThanOrEqual(height);
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
]) {
  test.describe(`judge targets below the guide at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('each step shows the heading of its target fully below the guide', async ({ page }) => {
      await page.goto('/?judge=1');
      await expect(page.locator('.judge-guide')).toBeVisible();
      for (const [index, target] of TARGETS.entries()) {
        if (index > 0) await page.getByRole('button', { name: 'Next' }).click();
        await expect(page.locator(`#${target}`)).toBeVisible();
        // Focus has moved to the target and the page has finished scrolling to it.
        let previous = Number.NaN;
        await expect
          .poll(async () => {
            const top = (await headingBox(page, target)).top;
            const settled = top === previous;
            previous = top;
            return settled;
          })
          .toBe(true);
        await expectBelowGuide(page, await headingBox(page, target), `step ${index + 1} heading of #${target}`);
      }
    });

    test('every step opened by its address also shows its target below the guide', async ({ page }) => {
      for (const [index, target] of TARGETS.entries()) {
        await page.goto(`/?judge=1&step=${index + 1}`);
        // Step 1 is how the tour opens, at the top of the page: focus moves only from step 2 on.
        if (index > 0) await expect(page.locator(`#${target}`)).toBeFocused();
        await expect
          .poll(async () => (await headingBox(page, target)).top - (await guideBottom(page)))
          .toBeGreaterThanOrEqual(0);
        await expectBelowGuide(page, await headingBox(page, target), `step ${index + 1} heading of #${target}`);
      }
    });

    test('every tile title, scrolled into view, stops below the guide', async ({ page }) => {
      await page.goto('/?judge=1&step=5');
      const titles = page.locator('.tiles h3');
      await expect(titles).toHaveCount(3);
      // Past the second scroll of the step (JudgeMode), which would move the page under this test.
      await page.waitForTimeout(800);
      for (let index = 0; index < 3; index += 1) {
        const title = titles.nth(index);
        await title.evaluate((element) => element.scrollIntoView());
        const box = await title.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom };
        });
        await expectBelowGuide(page, box, `tile title ${index + 1}`);
      }
    });
  });
}
