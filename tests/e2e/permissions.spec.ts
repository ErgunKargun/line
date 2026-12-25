import { doubleClick, expect, SITE, test, type Satir } from './fixtures';
import type { Page } from '@playwright/test';

// The shipped manifest, without any test host permission.
test.use({ hostPermissions: [] });

/** Presses the toolbar button the way a user does; Chrome then grants activeTab and opens the panel. */
async function clickToolbar(satir: Satir, page: Page): Promise<void> {
  await page.bringToFront();
  const browser: any = await satir.context.browser()!.newBrowserCDPSession();
  const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] });
  await browser.send('Extensions.triggerAction', { id: satir.id, targetId: targetInfos.find((t: any) => t.url === page.url()).targetId });
}

test('without a grant nothing runs; the toolbar click enables this tab only', async ({ satir }) => {
  const page = await satir.context.newPage();
  await page.goto(`${SITE}/`);
  await doubleClick(page, '#lead', 'jitter');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
  expect(await satir.words()).toHaveLength(0);

  await clickToolbar(satir, page);
  // The real side panel is a page target of its own.
  const browser: any = await satir.context.browser()!.newBrowserCDPSession();
  await expect.poll(async () => (await browser.send('Target.getTargets')).targetInfos.some((t: any) => t.url.endsWith('/sidepanel.html'))).toBe(true);

  const tabId = await (await satir.worker()).evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)!.id!, `${SITE}/`);
  const panel = await satir.context.newPage();
  await panel.goto(`chrome-extension://${satir.id}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('button', { name: 'Şimdi bu sekmede' }).click();
  await expect(panel.getByRole('heading', { name: 'Bu yazıda henüz kelime yok' })).toBeVisible();
  await page.bringToFront();
  await doubleClick(page, '#lead', 'jitter');
  await expect(panel.locator('.row')).toHaveCount(1);
  // A full navigation ends "now, in this tab".
  await page.goto(`${SITE}/network.html`);
  await expect(panel.getByRole('heading', { name: 'Bu sekmede Satır kapalı' })).toBeVisible();
});

test('explains when a tab has not been shared yet', async ({ satir }) => {
  const page = await satir.context.newPage();
  await page.goto(`${SITE}/`);
  const [tabId] = await (await satir.worker()).evaluate(async () => (await chrome.tabs.query({ active: true })).map((t) => t.id!));
  const panel = await satir.context.newPage();
  await panel.goto(`chrome-extension://${satir.id}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('button', { name: 'Şimdi bu sekmede' }).click();
  await expect(panel.getByRole('alert')).toContainText('simgesine bir kez tıkla');
});
