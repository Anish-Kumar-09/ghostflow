import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** The WCAG 2.1 A and AA rules (requirement 8.2). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
] as const;

const REPO = 'twentyhq/twenty';

interface Screen {
  readonly name: string;
  readonly path: string;
  /** Waits until the screen is ready to be read. */
  readonly ready: (page: Page) => Promise<void>;
}

const SCREENS: readonly Screen[] = [
  {
    name: 'landing',
    path: '/',
    ready: async (page) => expect(page.getByRole('heading', { level: 1 })).toBeVisible(),
  },
  {
    name: 'twin view',
    path: `/twin/${REPO}`,
    ready: async (page) => expect(page.getByRole('heading', { level: 1, name: REPO })).toBeVisible(),
  },
  {
    name: 'results',
    path: `/twin/${REPO}`,
    ready: async (page) => {
      await page.locator('.presets .button').first().click();
      await expect(page.getByRole('heading', { name: 'Baseline compared with the scenario' })).toBeVisible();
    },
  },
  ...[1, 2, 3, 4].map(
    (step): Screen => ({
      name: `judge step ${step}`,
      path: `/?judge=1&repo=${REPO}&step=${step}`,
      ready: async (page) => expect(page.locator('.judge-guide')).toBeVisible(),
    }),
  ),
];

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    for (const screen of SCREENS) {
      test(`${screen.name}: no serious or critical WCAG 2.1 A/AA violation`, async ({ page }) => {
        await page.goto(screen.path);
        await screen.ready(page);

        const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(' ')}`);
        expect(summary, `violations on ${screen.name} at ${viewport.width} px`).toEqual([]);

        if (viewport.width === 375) {
          const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, window: window.innerWidth }));
          expect(widths.scroll, `sideways scroll on ${screen.name}`).toBeLessThanOrEqual(widths.window);
        }
      });
    }
  });
}
