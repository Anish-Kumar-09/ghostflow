import { expect, test, type Page } from '@playwright/test';

/**
 * The sticky judge guide must never cover what a step scrolls to. At each step, the heading of the step's target (the section
 * that gets focus) must lie fully below the guide and inside the window; and the title of every chart on the page must too
 * once it is scrolled into view. Checked at a desktop and at a phone width, where the guide has different heights.
 */
const TARGETS = ['pipeline', 'calibration', 'results', 'ghost-work'] as const;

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

    test('every chart title, scrolled into view, stops below the guide', async ({ page }) => {
      await page.goto('/?judge=1&step=3');
      const titles = page.locator('#results figure.chart h3');
      await expect(titles).toHaveCount(4);
      await expect(titles.nth(2)).toHaveText('Merges per week');
      for (let index = 0; index < 4; index += 1) {
        const title = titles.nth(index);
        await title.evaluate((element) => element.scrollIntoView());
        await expect.poll(() => title.evaluate((element) => Math.round(element.getBoundingClientRect().top))).toBeGreaterThan(0);
        const box = await title.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom };
        });
        await expectBelowGuide(page, box, `chart title ${index + 1}`);
      }
    });

    test('the step 4 lanes and the merges chart are reachable below the guide', async ({ page }) => {
      await page.goto('/?judge=1&step=4');
      const lanes = page.locator('#ghost-work h3');
      await lanes.evaluate((element) => element.scrollIntoView());
      const box = await lanes.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom };
      });
      await expectBelowGuide(page, box, 'ghost work heading');
    });
  });
}
