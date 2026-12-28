import { doubleClick, expect, stillReading, test } from './fixtures';

test('stays silent until sign-in, then syncs in both directions', async ({ satir, openrouter: { account } }) => {
  const page = await satir.open('/');
  const panel = await satir.panel(page);
  await doubleClick(page, '#lead', 'jitter');
  await expect(panel.locator('.row')).toHaveCount(1);
  const options = await satir.options('account');
  expect(account.requests).toHaveLength(0);

  await options.getByRole('button', { name: 'Google ile giriş yap' }).click();
  await expect(options.getByText('Hesap: reader@example.com')).toBeVisible();
  await expect(options.getByText('Son eşitleme:')).toBeVisible();
  const sent = account.requests.filter((r) => r.path === '/sync' && r.method === 'POST');
  expect(sent[0]!.body.items.map((i: any) => i.key)).toEqual(['en|tr|jitter']);
  expect(JSON.stringify(sent)).not.toContain('127.0.0.1');
  expect(sent[0]!.body.items[0].value.encounters[0].page).toBeNull();
  // The page's own script world must not be able to read the session.
  expect(JSON.stringify(await options.evaluate(() => chrome.runtime.sendMessage({ type: 'account' })))).not.toContain('test-session-token');

  // Another device adds a word.
  const value = structuredClone(account.items.get('en|tr|jitter')!.value);
  value.word = { ...value.word, normalized: 'harvest', surface: 'harvest', lemma: 'harvest' };
  value.senses = [];
  value.encounters = [{ ...value.encounters[0], id: 'other', senseId: null, senseStatus: 'unresolved', surface: 'harvest' }];
  account.items.set('en|tr|harvest', { rev: ++account.rev, value });
  await options.getByRole('button', { name: 'Şimdi eşitle' }).click();
  await panel.getByRole('tab', { name: 'Defter' }).or(panel.getByRole('button', { name: 'Defter' })).first().click();
  const row = panel.locator('.row', { hasText: 'harvest' });
  await expect(row).toContainText('Başka cihazda kaydedildi');
  await row.getByRole('button', { name: /harvest/ }).last().click();
  await expect(row.getByRole('link', { name: 'Yazıyı aç' })).toHaveCount(0);

  // News arrive while the same article stays open, but not at every signal.
  const pulls = () => account.requests.filter((r) => r.method === 'GET' && r.path === '/sync').length;
  await page.waitForTimeout(300);
  const count = pulls();
  await satir.inReader(page, stillReading);
  expect(pulls()).toBe(count);
  await (await satir.worker()).evaluate(async () => {
    const { account: stored } = (await chrome.storage.local.get('account')) as any;
    await chrome.storage.local.set({ account: { ...stored, triedAt: Date.now() - 5 * 60_000 } });
  });
  await satir.inReader(page, stillReading);
  await expect.poll(pulls).toBe(count + 1);

  // An edit travels by itself.
  const before = account.rev;
  await row.getByLabel('Zor kelime').click();
  await expect.poll(() => account.rev, { timeout: 10_000 }).toBeGreaterThan(before);
  expect(account.items.get('en|tr|harvest')!.value.word.difficult).toBe(true);

  await options.getByRole('button', { name: 'Çıkış yap' }).click();
  await expect(options.getByRole('button', { name: 'Google ile giriş yap' })).toBeVisible();
  expect(account.requests.at(-1)).toMatchObject({ method: 'DELETE', path: '/auth/session' });
  expect(await satir.words()).toHaveLength(2);
});
