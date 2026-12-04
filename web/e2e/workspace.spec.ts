import { REPO, expect, test } from './shared.ts';

test('opens on a visible difference, with every sentence of the suggestion cited', async ({ page }) => {
  await page.goto(`/twin/${REPO}`);
  await expect(page.locator('.whatif-result')).toContainText('AGSHR=0.9');
  await expect(page.locator('.tile-value').first()).not.toContainText('+0.0');
  await expect(page.locator('.explanation-text sup')).toHaveCount(5);
  await expect(page.locator('.explanation-text')).not.toContainText(/holdout|naive|will happen/);
});

test('a lever moves by keyboard and the runs follow', async ({ page }) => {
  await page.goto(`/twin/${REPO}`);
  const foot = page.locator('.ws-foot');
  await expect(foot).toContainText('scenario run');
  const before = await foot.textContent();
  const chip = page.locator('[data-card="AGSHR"] [role="spinbutton"]');
  const value = await chip.getAttribute('aria-valuenow');
  await chip.focus();
  await page.keyboard.press('ArrowUp');
  await expect(chip).not.toHaveAttribute('aria-valuenow', value ?? '');
  await expect(foot).not.toHaveText(before ?? '');
});

test('the Trust tab holds the verdict and hides the scenario; Scenario shows no second footer', async ({ page }) => {
  await page.goto(`/twin/${REPO}`);
  await expect(page.locator('.ws-foot')).toBeVisible();
  await expect(page.locator('.site-footer')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Scenario' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('tab', { name: 'Trust' }).click();
  await expect(page).toHaveURL(/view=trust/);
  await expect(page.locator('#calibration .verdict-label')).toHaveText(/^(Beat|Did not beat) the naive forecast$/);
  await expect(page.locator('.tiles')).toBeHidden();
});

test('with no AI, the four sentences are buttons and there is no box to type in', async ({ page }) => {
  await page.goto(`/twin/${REPO}`);
  const foot = page.locator('.ws-foot');
  await expect(foot).toContainText('scenario run');
  const opening = await foot.textContent();
  await page.getByRole('button', { name: 'What if we cap PR size?' }).click();
  await expect(page.locator('.whatif-result')).toContainText('PRCAP');
  await expect(foot).not.toHaveText(opening ?? '');
  await expect(page.locator('#whatif').getByRole('textbox')).toHaveCount(0);
});
