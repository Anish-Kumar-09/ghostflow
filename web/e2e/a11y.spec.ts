import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { JUDGE_STEPS, OTHER_REPO, REPO, expect, failTwin, hangTwin, test } from './shared.ts';

/** The WCAG 2.1 A and AA rules (requirement 8.2). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
] as const;

interface Screen {
  readonly name: string;
  readonly path: string;
  /** Sets up the answers of the function before the page opens. */
  readonly before?: (page: Page) => Promise<void>;
  /** Waits until the screen is ready to be read. */
  readonly ready: (page: Page) => Promise<void>;
}

const SCREENS: readonly Screen[] = [
  {
    name: 'start',
    path: '/',
    // The opening slide ends at 2026; the contrast of a half-faded layer is not a state that stays.
    ready: async (page) => expect(page.locator('#hero')).toHaveAttribute('data-era', '2026'),
  },
  {
    name: 'scenario',
    path: `/twin/${REPO}`,
    ready: async (page) => expect(page.locator('.ghost-tile')).toBeVisible(),
  },
  {
    name: 'trust',
    path: `/twin/${REPO}?view=trust`,
    ready: async (page) => expect(page.locator('#calibration .verdict-label')).toBeVisible(),
  },
  {
    name: 'wait',
    path: `/twin/${OTHER_REPO}`,
    before: hangTwin,
    ready: async (page) => expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible(),
  },
  {
    name: 'error',
    path: `/twin/${OTHER_REPO}`,
    before: (page) => failTwin(page, 404, { code: 'not-found', message: 'Not found, or private. The twin reads public repositories only.', retryable: false }),
    ready: async (page) => expect(page.getByRole('alert')).toBeVisible(),
  },
  ...JUDGE_STEPS.map(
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
        await screen.before?.(page);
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
