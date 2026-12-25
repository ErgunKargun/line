import { mkdirSync } from 'node:fs';
import { doubleClick, expect, test } from './fixtures';

/** Only runs on request: SHOTS=<folder> npx playwright test shots */
const out = process.env.SHOTS;
test.skip(!out, 'set SHOTS to write screenshots');

for (const theme of ['light', 'dark'] as const) {
  test(`screens ${theme}`, async ({ satir }) => {
    mkdirSync(out!, { recursive: true });
    await satir.setSettings({ theme });
    const page = await satir.open('/');
    await page.emulateMedia({ colorScheme: theme });
    await doubleClick(page, '#lead', 'jitter');
    await expect.poll(() => satir.cardText(page)).toContain('Geri al');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/page-${theme}.png` });
    const esc = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(450); };
    await esc();
    for (const w of ['outage', 'retry storm'.split(' ')[1]!, 'backoff']) {
      await doubleClick(page, '#lead', w);
      await expect.poll(() => satir.cardText(page)).toContain('Geri al');
      await esc();
    }
    await doubleClick(page, '#delivery', 'consistency');
    await expect.poll(() => satir.cardText(page)).toContain('Geri al');
    await page.screenshot({ path: `${out}/ambiguous-${theme}.png` });
    await esc();
    await doubleClick(page, '#general', 'thorough');
    await expect.poll(() => satir.cardText(page)).toContain('Geri al');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/general-${theme}.png` });
    for (const width of [320, 440]) {
      const panel = await satir.panel(page, { width, height: 900 });
      await expect(panel.locator('.row')).toHaveCount(6);
      await panel.screenshot({ path: `${out}/panel-${theme}-${width}.png` });
      await panel.locator('.row-more').first().click();
      await panel.screenshot({ path: `${out}/details-${theme}-${width}.png`, fullPage: true });
      expect(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await panel.getByRole('tab', { name: 'Defterim' }).click();
      await panel.locator('.search summary').click();
      await panel.screenshot({ path: `${out}/notebook-${theme}-${width}.png` });
      await panel.close();
    }
    const options = await satir.options();
    await options.setViewportSize({ width: 800, height: 900 });
    await options.screenshot({ path: `${out}/options-${theme}.png`, fullPage: true });
  });
}
