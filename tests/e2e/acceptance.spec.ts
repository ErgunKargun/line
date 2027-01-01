import { readFileSync } from 'node:fs';
import { add, chatReply, claudeLookupReply, doubleClick, dragSelect, expect, focusIn, lookupReply, pointOf, SITE, stats, test } from './fixtures';

test('ten double-clicks: one row, ten selections, one request; hover does not count', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => ({ ...lookupReply(body), delay: 150 });
  await satir.useOpenRouter();
  const page = await satir.open('/');
  let panel = await satir.panel(page);
  await page.bringToFront();
  for (let i = 0; i < 10; i++) {
    await doubleClick(page, '#general', 'thorough');
    await expect.poll(async () => (await satir.db('encounters'))[0]?.selectionCount).toBe(i + 1);
    await page.waitForTimeout(350);
  }
  await expect.poll(() => satir.cardText(page)).toContain('TEST KARŞILIĞI');
  await panel.close();
  panel = await satir.panel(page);
  await expect(panel.locator('.row')).toHaveCount(1);
  await page.bringToFront();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 3; i++) {
    const p = await pointOf(page, '#general', 'thorough');
    await page.mouse.move(p.x, p.y);
    await expect.poll(() => satir.cardText(page)).toContain('TEST KARŞILIĞI');
    await page.mouse.move(5, 5);
    await expect.poll(() => satir.card(page)).toBeNull();
  }
  expect((await satir.db('encounters'))[0].selectionCount).toBe(10);
  expect(openrouter.chats).toHaveLength(1);
  const sent = JSON.stringify(openrouter.chats[0]!.body);
  expect(sent).not.toContain('127.0.0.1');
  expect(sent).not.toContain('Retries without the storm');
  expect(openrouter.chats[0]!.auth).toBe('Bearer sk-or-test');
});

test('two meanings, Turkish source, phrase and direction fix are searchable together', async ({ satir }) => {
  const page = await satir.open('/');
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('Yeniden deneme süresine');
  // The sentence settled the meaning, so the other one waits behind the button.
  expect(await satir.cardText(page)).not.toContain('paket gecikmesindeki değişkenlik');
  await satir.clickCard(page, 'Diğer seçenekler');
  await expect.poll(() => satir.cardText(page)).toContain('paket gecikmesindeki değişkenlik');

  await page.keyboard.press('Escape');
  await dragSelect(page, '#delivery', 'at least', 'once');
  await expect.poll(() => satir.inReader(page, add)).toMatchObject({ text: 'İfadeyi ekle' });
  // Selecting alone stores nothing.
  expect(await satir.words()).toHaveLength(1);
  const button = (await satir.inReader(page, add))!;
  await page.mouse.click(button.x, button.y);
  await expect.poll(() => satir.cardText(page)).toContain('en az bir kez');

  await page.goto(`${SITE}/network.html`);
  await satir.ready(page);
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('paket gecikmesindeki değişkenlik');
  await page.keyboard.press('Escape');
  // A sentence without evidence: the user decides.
  await doubleClick(page, '#bare', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('doğrulanmadı');
  await satir.clickCard(page, 'paket gecikmesindeki değişkenlik');
  await expect.poll(() => satir.cardText(page)).not.toContain('doğrulanmadı');

  await page.goto(`${SITE}/turkish.html`);
  await satir.ready(page);
  await doubleClick(page, '#lead', 'kuyrukta');
  await expect.poll(() => satir.cardText(page)).toContain('kuyruk → queue · in the queue');
  expect(await satir.cardText(page)).toContain('A structure that holds requests until they can be processed.');
  expect(await satir.cardText(page)).toContain('İstekleri, işlenebilecekleri ana kadar sırayla tutan yapı.');
  await page.keyboard.press('Escape');
  await doubleClick(page, '#mixed', 'retry');
  await expect.poll(() => satir.cardText(page)).toContain('yeniden deneme');
  await page.keyboard.press('Escape');
  await doubleClick(page, '#mixed', 'servis');
  await satir.clickCard(page, 'Diğer seçenekler');
  await satir.clickCard(page, 'EN → TR yap');
  await expect.poll(async () => (await satir.words()).find((w) => w.normalized === 'servis')?.sourceLang).toBe('en');

  const panel = await satir.panel(page);
  await panel.getByRole('tab', { name: 'Defterim' }).click();
  await expect(panel.locator('.row')).toHaveCount(5);
  const search = panel.getByRole('searchbox');
  await search.fill('değişken');
  await expect(panel.locator('.row')).toHaveCount(1);
  await search.fill('KUYRUKTA');
  await expect(panel.locator('.row .word')).toHaveText(['kuyrukta']);
  await search.fill('');
  await panel.getByText('Filtreler').click();
  await panel.getByLabel('Dil').selectOption('tr');
  await expect(panel.locator('.row')).toHaveCount(1);
});

test('extends a selection to the suggested phrase without leaving the short word behind', async ({ satir }) => {
  const page = await satir.open('/');
  await doubleClick(page, '#delivery', 'consistency');
  await satir.clickCard(page, 'Tam ifade: eventual consistency');
  await expect.poll(() => satir.cardText(page)).toContain('nihai tutarlılık');
  expect((await satir.words()).map((w) => w.normalized)).toEqual(['eventual consistency']);
  await page.keyboard.press('Escape');
  for (const [inside, whole] of [['limited', 'rate-limited'], ['C', 'C++'], ['NET', '.NET']] as const) {
    await doubleClick(page, '#delivery', inside, inside === 'C' ? 0 : 0);
    await expect.poll(async () => (await satir.words()).map((w) => w.surface)).toContain(whole);
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
  }
  // One word split over several elements.
  await doubleClick(page, '#split', 'buted');
  await expect.poll(async () => (await satir.words()).map((w) => w.surface)).toContain('distributed');
});

test('second learning language and card layout', async ({ satir, openrouter }) => {
  const page = await satir.open('/');
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(async () => (await satir.words()).length).toBe(1);
  // A Chrome without on-device translation: Indonesian has no working source yet and says why.
  await satir.context.addInitScript(() => { delete (globalThis as any).Translator; });
  const options = await satir.options();
  const indonesian = options.locator('.choice', { hasText: 'Endonezce' });
  await expect(indonesian.getByRole('checkbox')).toBeDisabled();
  await expect(indonesian).toContainText('yapay zekâ kapalı');

  openrouter.handler = (body) => lookupReply(body);
  await satir.useOpenRouter();
  await expect(indonesian.getByRole('checkbox')).toBeEnabled();
  await indonesian.getByRole('checkbox').check();
  await options.getByLabel('Etkin öğrenme dili').selectOption('id');
  // Definition above translation.
  await options.getByRole('link', { name: 'Kart' }).click();
  await options.getByRole('button', { name: 'Öğrendiğim dilde tanım yukarı' }).click();
  await satir.setSettings({});

  await page.goto(`${SITE}/indonesian.html`);
  await satir.ready(page);
  await doubleClick(page, '#lead', 'antrean');
  await expect.poll(() => satir.cardText(page)).toContain('TEST KARŞILIĞI');
  const text = await satir.cardText(page);
  expect(text.indexOf('Test definition (id).')).toBeLessThan(text.indexOf('TEST KARŞILIĞI'));
  expect(text.indexOf('Test definition (id).')).toBeGreaterThan(0);
  const words = await satir.words();
  expect(words.map((w) => `${w.sourceLang}>${w.targetLang}`).sort()).toEqual(['en>tr', 'id>tr']);
});

test('another provider: turned on by hand, its own key, its own address, a price before any request', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => (body ? claudeLookupReply(body) : { json: { data: [{ id: 'claude-test', display_name: 'Test' }] } });
  await satir.useOpenRouter();
  const options = (await satir.options('ai')).locator('section#ai');
  const provider = options.getByLabel('Sağlayıcı', { exact: true });
  await expect(options.getByRole('checkbox', { name: 'OpenRouter kullan' })).toBeChecked();
  // Nobody allowed Gemini's address, so choosing it turns the feature off.
  await provider.selectOption('gemini');
  await expect(options.getByRole('checkbox', { name: 'Google Gemini kullan' })).not.toBeChecked();
  await provider.selectOption('anthropic');
  await options.getByRole('checkbox', { name: 'Anthropic (Claude) kullan' }).click();
  await expect(options.getByRole('checkbox', { name: 'Anthropic (Claude) kullan' })).toBeChecked();
  await options.getByLabel('API anahtarı', { exact: true }).fill('sk-ant-test');
  await options.getByRole('button', { name: 'Anahtarı kaydet' }).click();
  await options.getByRole('button', { name: 'Model listesini getir' }).click();
  await expect(options.getByText('1 model listelendi.')).toBeVisible();
  await options.getByLabel('Kelime modeli').fill('claude-test');
  await options.getByLabel('Kelime modeli').blur();
  await expect(options.getByRole('alert')).toContainText('Fiyatı yazana kadar');

  const page = await satir.open('/');
  await doubleClick(page, '#general', 'thorough');
  await expect.poll(() => satir.cardText(page)).toContain('fiyatı yazılmamış');
  expect(openrouter.requests).toHaveLength(1);
  await options.getByLabel('claude-test: Girdi').fill('0.1');
  await options.getByLabel('claude-test: Çıktı').fill('0.5');
  await options.getByLabel('claude-test: Çıktı').blur();
  await expect(options.getByRole('alert')).toHaveCount(0);
  await satir.clickCard(page, 'Yeniden dene');
  await expect.poll(() => satir.cardText(page)).toContain('TEST KARŞILIĞI');
  expect(openrouter.requests.map((r) => [r.host, r.path, r.auth])).toEqual([
    ['api.anthropic.com', '/v1/models?limit=1000', 'sk-ant-test'], ['api.anthropic.com', '/v1/messages', 'sk-ant-test'],
  ]);
});

test('a model list that arrives late does not bring the previous provider back', async ({ satir, openrouter }) => {
  const listed = { id: 'test/word', supported_parameters: ['structured_outputs'], pricing: { prompt: '0.0000001', completion: '0.0000002' } };
  openrouter.handler = () => ({ json: { data: [listed] }, delay: 700 });
  await satir.useOpenRouter();
  const options = (await satir.options('ai')).locator('section#ai');
  await options.getByRole('button', { name: 'Model listesini getir' }).click();
  await expect.poll(() => openrouter.requests.length).toBe(1);
  await options.getByLabel('Sağlayıcı', { exact: true }).selectOption('gemini');
  const online = async () => ((await (await satir.worker()).evaluate(() => chrome.storage.local.get('settings'))) as any).settings.online;
  // The prices still reach the provider they belong to.
  await expect.poll(async () => (await online()).models.openrouter.pricing).toEqual({ 'test/word': { prompt: 1e-7, completion: 2e-7 } });
  expect(await online()).toMatchObject({ provider: 'gemini', enabled: false });
  await expect(options.getByRole('checkbox', { name: 'Google Gemini kullan' })).not.toBeChecked();
});

test('tabs, route changes and late answers stay with their own document', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => ({ ...lookupReply(body), delay: 1500 });
  await satir.useOpenRouter();
  const spa = await satir.open('/spa.html');
  await doubleClick(spa, '#lead', 'spreads');
  await expect.poll(() => satir.cardText(spa)).toContain('Yapay zekâya soruluyor');
  await spa.locator('#go-b').click();
  await expect.poll(async () => (await satir.card(spa))).toBeNull();
  // Clicks are ignored until the new route has its own document key.
  await satir.ready(spa);
  await doubleClick(spa, '#lead', 'shard');
  await expect.poll(() => satir.cardText(spa)).toContain('veri parçası');
  await spa.waitForTimeout(1700);
  // The answer for route A arrived; the card for route B is unchanged.
  expect(await satir.cardText(spa)).toContain('veri parçası');
  expect(await satir.cardText(spa)).not.toContain('TEST KARŞILIĞI');
  const encounters = await satir.db('encounters');
  expect(encounters.map((e) => [e.surface, new URL(e.docKey).pathname, e.docTitle]).sort()).toEqual([['shard', '/spa/b', 'Route B'], ['spreads', '/spa.html', 'Route A']]);
  expect(encounters.find((e) => e.surface === 'spreads').enrichment.state).toBe('done');

  const panel = await satir.panel(spa);
  await expect(panel.locator('.row .word')).toHaveText(['shard']);
  await spa.goBack();
  await expect(panel.locator('.row .word')).toHaveText(['spreads']);
  await expect.poll(async () => (await satir.inReader(spa, stats)).live).toBe(1);

  const other = await satir.open('/network.html');
  const second = await satir.panel(other);
  await expect(second.getByRole('heading', { name: 'Bu yazıda henüz kelime yok' })).toBeVisible();
  await expect(panel.locator('.row')).toHaveCount(1);
});

test('a word deleted while its answer is on the way stays deleted', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => ({ ...lookupReply(body), delay: 1200 });
  await satir.useOpenRouter();
  const page = await satir.open('/');
  const panel = await satir.panel(page);
  await doubleClick(page, '#general', 'thorough');
  await expect.poll(() => openrouter.chats.length).toBe(1);
  await panel.bringToFront();
  await panel.locator('.row-more').click();
  await panel.getByRole('button', { name: 'Sil', exact: true }).click();
  await expect(panel.locator('.row')).toHaveCount(0);
  await panel.waitForTimeout(1500);
  expect(await satir.words()).toHaveLength(0);
  expect(await satir.db('senses')).toHaveLength(0);
  await expect.poll(async () => (await satir.inReader(page, stats)).live).toBe(0);
  await panel.getByRole('button', { name: 'Geri al' }).click();
  await expect(panel.locator('.row')).toHaveCount(1);
  await expect(panel.locator('.row')).toContainText('yarıda kaldı');
  expect(openrouter.chats).toHaveLength(1);
});

test('worker restart: nothing is lost and nothing is billed twice', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => ({ ...lookupReply(body), delay: 60_000 });
  await satir.useOpenRouter();
  const options = await satir.options();
  const page = await satir.open('/');
  await doubleClick(page, '#general', 'thorough');
  await expect.poll(() => openrouter.chats.length).toBe(1);
  await satir.stopWorker(options);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(async () => { await satir.worker(); return (await satir.db('encounters')).length; }).toBe(2);
  const thorough = (await satir.db('encounters')).find((e) => e.surface === 'thorough');
  expect(thorough.enrichment).toMatchObject({ state: 'uncertain', error: 'interrupted' });
  expect(openrouter.chats).toHaveLength(1);
  await expect.poll(() => satir.cardText(page)).toContain('Yeniden deneme süresine');
});

test('never listens to fields, editors, code, scripted events or blocked sites', async ({ satir, openrouter }) => {
  await satir.useOpenRouter();
  const page = await satir.open('/');
  for (const selector of ['#password', '#notes']) await page.locator(selector).dblclick({ position: { x: 12, y: 12 } });
  await doubleClick(page, '#editor', 'jitter');
  await doubleClick(page, '#code', 'jitter');
  await doubleClick(page, '#inline', 'queue');
  await page.evaluate(() => {
    const p = document.querySelector('#lead')!;
    getSelection()!.setBaseAndExtent(p.firstChild!, 5, p.firstChild!, 10);
    p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
  });
  await page.waitForTimeout(400);
  expect(await satir.words()).toHaveLength(0);
  expect(await satir.card(page)).toBeNull();
  // Links still work and the page's text is untouched.
  expect(await page.locator('#lead').evaluate((el) => el.childNodes.length)).toBe(1);

  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(async () => (await satir.words()).length).toBe(1);
  await satir.setSettings({ blocklist: ['127.0.0.1'] });
  await expect.poll(() => page.evaluate(() => CSS.highlights.size)).toBe(0);
  await page.keyboard.press('Escape');
  await doubleClick(page, '#lead', 'outage');
  await page.waitForTimeout(300);
  expect(await satir.words()).toHaveLength(1);
  await page.reload();
  await doubleClick(page, '#lead', 'outage');
  await page.waitForTimeout(300);
  expect(await satir.words()).toHaveLength(1);
  const panel = await satir.panel(page);
  await expect(panel.getByText('Bu siteyi engelledin.')).toBeVisible();
  expect(openrouter.requests).toHaveLength(0);
});

test('inline code can be allowed, code blocks stay out', async ({ satir }) => {
  await satir.setSettings({ inlineCode: true });
  const page = await satir.open('/');
  await doubleClick(page, '#code', 'jitter');
  await doubleClick(page, '#inline', 'queue');
  await expect.poll(async () => (await satir.words()).map((w) => w.normalized)).toEqual(['queue']);
});

test('offline: the word is saved, old records open, the reason is shown', async ({ satir, openrouter }) => {
  const page = await satir.open('/');
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(async () => (await satir.words()).length).toBe(1);
  await page.keyboard.press('Escape');
  openrouter.handler = () => ({ drop: true });
  await satir.useOpenRouter();
  await doubleClick(page, '#general', 'thorough');
  await expect.poll(() => satir.cardText(page)).toContain('Yeniden dene');
  expect(await satir.cardText(page)).toContain('painstakingly careful');
  const panel = await satir.panel(page);
  await panel.getByRole('tab', { name: 'Defterim' }).click();
  await expect(panel.locator('.row')).toHaveCount(2);
  await expect(panel.locator('.row', { hasText: 'jitter' })).toContainText('Yeniden deneme süresine');
});

test('provider errors are told apart and retry is explicit', async ({ satir, openrouter }) => {
  await satir.useOpenRouter();
  openrouter.handler = () => ({ status: 401 });
  const page = await satir.open('/');
  await doubleClick(page, '#general', 'thorough');
  await expect.poll(() => satir.cardText(page)).toContain('anahtarı kabul edilmedi');
  openrouter.handler = () => ({ status: 429, headers: { 'retry-after': '5' } });
  await satir.clickCard(page, 'Yeniden dene');
  await expect.poll(() => satir.cardText(page)).toContain('istek sınırına ulaşıldı');
  openrouter.handler = () => chatReply({ hello: '<img src=x onerror=alert(1)>' });
  await satir.clickCard(page, 'Yeniden dene');
  await expect.poll(() => satir.cardText(page)).toContain('beklenen biçimde değildi');
  openrouter.handler = (body) => lookupReply(body, { translation: '<b>titiz</b>' });
  await satir.clickCard(page, 'Yeniden dene');
  // Markup from a model is shown as text.
  await expect.poll(() => satir.cardText(page)).toContain('<b>titiz</b>');
  expect(openrouter.chats).toHaveLength(4);
});

test('show first: nothing is stored until I save', async ({ satir }) => {
  await satir.setSettings({ trigger: { action: 'ask', modifier: 'alt' } });
  const page = await satir.open('/');
  await doubleClick(page, '#lead', 'jitter');
  await page.waitForTimeout(300);
  expect(await satir.card(page)).toBeNull();
  await page.keyboard.down('Alt');
  await doubleClick(page, '#lead', 'jitter');
  await page.keyboard.up('Alt');
  await expect.poll(() => satir.cardText(page)).toContain('Önizleme · kaydedilmedi');
  expect(await satir.words()).toHaveLength(0);
  await satir.clickCard(page, 'Kaydet');
  await expect.poll(async () => (await satir.words()).length).toBe(1);
  await satir.clickCard(page, 'Geri al');
  await expect.poll(async () => (await satir.words()).length).toBe(0);
});

test('local preview of an unsaved term stores nothing', async ({ satir }) => {
  await satir.setSettings({ previewUnsaved: true });
  const page = await satir.open('/');
  const p = await pointOf(page, '#lead', 'outage');
  await page.mouse.move(p.x, p.y);
  await expect.poll(() => satir.cardText(page)).toContain('kesinti');
  expect(await satir.words()).toHaveLength(0);
});

test('keyboard: add a selection, move through marks, close and return focus', async ({ satir }) => {
  const page = await satir.open('/');
  const command = async (type: string) => {
    const tabId = await satir.tabId(page);
    await (await satir.worker()).evaluate(({ tabId, type }) => chrome.tabs.sendMessage(tabId, { type }), { tabId, type });
  };
  await page.bringToFront();
  await page.locator('#link').focus();
  await page.evaluate(() => {
    const t = document.querySelector('#lead')!.firstChild as Text;
    const i = t.data.indexOf('retry storm');
    getSelection()!.setBaseAndExtent(t, i, t, i + 'retry storm'.length);
  });
  await command('add-selection');
  await expect.poll(() => satir.cardText(page)).toContain('yeniden deneme fırtınası');
  expect(await satir.inReader(page, focusIn)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => satir.card(page)).toBeNull();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('link');
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await command('next-mark');
  await expect.poll(() => satir.cardText(page)).toContain('yeniden deneme fırtınası');
  expect(await satir.inReader(page, focusIn)).toBe(true);
});

test('card stays inside the window, flips near the bottom and can be pinned', async ({ satir }) => {
  const page = await satir.open('/');
  await page.setViewportSize({ width: 360, height: 560 });
  await page.evaluate(() => { document.body.style.margin = '500px 8px 800px'; });
  await page.evaluate(() => {
    const r = document.querySelector('#general')!.getBoundingClientRect();
    scrollBy(0, r.top - innerHeight + 40);
  });
  const p = await page.locator('#general').evaluate((el) => {
    const t = el.firstChild as Text;
    const r = document.createRange();
    const i = t.data.indexOf('author');
    r.setStart(t, i); r.setEnd(t, i + 6);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.top };
  });
  await page.mouse.dblclick(p.x, p.y);
  await expect.poll(() => satir.cardText(page)).toContain('Geri al');
  const { rect } = (await satir.card(page))!;
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(360);
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.y + rect.height).toBeLessThanOrEqual(p.top + 1);
  await satir.clickCard(page, 'Sabitle');
  await page.mouse.click(10, 10);
  await page.waitForTimeout(200);
  expect(await satir.card(page)).not.toBeNull();
});

test('marks return after reload; repeated or missing sentences are not guessed', async ({ satir }) => {
  const page = await satir.open('/repeated.html');
  await doubleClick(page, '#one', 'jitter');
  await expect.poll(async () => (await satir.inReader(page, stats)).live).toBe(1);
  await page.reload();
  await satir.ready(page);
  await expect.poll(async () => (await satir.inReader(page, stats)).live).toBeGreaterThanOrEqual(1);
  const panel = await satir.panel(page);
  // The same sentence twice, and the original node gone.
  await page.evaluate(() => { document.querySelector('#root')!.innerHTML = '<p>Adding jitter spreads retries.</p><p>Adding jitter spreads retries.</p>'; });
  await page.waitForTimeout(300);
  await panel.bringToFront();
  await panel.locator('.row-main').click();
  await expect(panel.getByRole('alert')).toContainText('birden çok yerde');
  await page.evaluate(() => { document.querySelector('#root')!.innerHTML = '<p>Rewritten.</p>'; });
  await panel.locator('.row-main').click();
  await expect(panel.getByRole('alert')).toContainText('bulunamadı');
});

test('re-rendering does not leak marks', async ({ satir }) => {
  const page = await satir.open('/spa.html');
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(async () => (await satir.inReader(page, stats)).live).toBe(1);
  for (let i = 0; i < 10; i++) {
    await page.locator('#go-b').click();
    await page.locator('#go-a').click();
  }
  await expect.poll(async () => (await satir.inReader(page, stats)).live).toBe(1);
  expect((await satir.inReader(page, stats)).blocks).toBeLessThan(10);
});

test('notebook edits, note, backup and CSV from the real pages', async ({ satir }) => {
  const page = await satir.open('/');
  await doubleClick(page, '#lead', 'jitter');
  const panel = await satir.panel(page);
  await panel.locator('.row-more').click();
  await panel.getByLabel('Notum').fill('Toplantıda geçti');
  await panel.getByLabel('Zor kelime').click();
  await expect.poll(async () => (await satir.words())[0]).toMatchObject({ note: 'Toplantıda geçti', difficult: true });
  await panel.getByText('Düzenle: Anlam').click();
  await panel.getByLabel('Karşılık', { exact: true }).fill('rastgele pay');
  await panel.getByRole('button', { name: 'Kaydet' }).click();
  await expect(panel.locator('.row-main .translation')).toHaveText('rastgele pay');
  await expect.poll(() => satir.cardText(page)).toContain('Senin düzeltmen');

  await satir.useOpenRouter();
  const options = await satir.options('data');
  const save = async (name: string) => {
    const [file] = await Promise.all([options.waitForEvent('download'), options.getByRole('button', { name }).click()]);
    return readFileSync((await file.path())!, 'utf8');
  };
  const json = await save('JSON yedeği indir');
  expect(json).not.toContain('sk-or-test');
  expect(JSON.parse(json).senses[0].translation).toBe('rastgele pay');
  const csv = await save('CSV olarak indir');
  expect(csv).toContain('rastgele pay');

  await panel.getByRole('button', { name: 'Sil', exact: true }).click();
  await expect.poll(async () => (await satir.words()).length).toBe(0);
  await options.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(options.getByText('1 kelime eklendi, 0 kelime birleştirildi.')).toBeVisible();
  expect((await satir.words())[0]).toMatchObject({ note: 'Toplantıda geçti', difficult: true });
  // A file may bring settings, but not decide which service articles go to.
  await satir.setSettings({ online: { enabled: false } });
  const loose = JSON.parse(json);
  Object.assign(loose.settings, { theme: 'dark', summarySource: 'member' });
  await options.getByLabel('Yedekteki ayarları da uygula', { exact: true }).check();
  await options.locator('input[type=file]').setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(loose)) });
  const stored = async () => ((await (await satir.worker()).evaluate(() => chrome.storage.local.get('settings'))) as any).settings;
  await expect.poll(async () => (await stored()).theme).toBe('dark');
  expect(await stored()).toMatchObject({ summarySource: null, online: { enabled: false } });
  // Page scripts cannot reach either storage area.
  const tabId = await satir.tabId(page);
  const leaked = await (await satir.worker()).evaluate(async (id) => (await chrome.scripting.executeScript({
    target: { tabId: id }, func: async () => { try { return JSON.stringify([await chrome.storage.session.get(null), await chrome.storage.local.get(null)]); } catch { return 'denied'; } },
  }))[0]!.result, tabId);
  expect(leaked).toBe('denied');
});

test('open panel fills a missing translation with the on-device translator', async ({ satir }) => {
  // The language pack cannot be downloaded here, so a stand-in replaces the browser's API.
  await satir.context.addInitScript(() => {
    (globalThis as any).Translator = { availability: async () => 'available', create: async () => ({ translate: async (t: string) => `yerel:${t}`, destroy() {} }) };
  });
  const page = await satir.open('/');
  await doubleClick(page, '#general', 'scheduler');
  await expect.poll(() => satir.cardText(page)).toContain('Karşılığı henüz yok.');
  const panel = await satir.panel(page);
  await expect(panel.locator('.row .translation')).toHaveText('yerel:scheduler');
  await expect.poll(() => satir.cardText(page)).toContain('Chrome çevirisi');
});

test('interface switches completely to English', async ({ satir }) => {
  await satir.setSettings({ uiLang: 'en' });
  const page = await satir.open('/');
  const panel = await satir.panel(page);
  await expect(panel.getByRole('tab', { name: 'This article' })).toBeVisible();
  await expect(panel.getByText('No words in this article yet')).toBeVisible();
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('Undo');
});

test('more options open inside the card, without covering the word', async ({ satir }) => {
  const page = await satir.open('/');
  await page.setViewportSize({ width: 1000, height: 620 });
  const word = await pointOf(page, '#lead', 'jitter');
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('Geri al');
  const before = (await satir.card(page))!.rect;
  await satir.clickCard(page, 'Diğer seçenekler');
  await expect.poll(async () => (await satir.card(page))!.rect.height).toBeGreaterThan(before.height);
  const { rect, controls } = (await satir.card(page))!;
  expect(rect.y).toBe(before.y);
  expect(rect.y).toBeGreaterThan(word.y);
  expect(rect.y + rect.height).toBeLessThanOrEqual(620);
  // The actions stay in reach while the opened part scrolls.
  const undo = controls.find((c) => c.text === 'Geri al')!;
  expect(undo.y).toBeGreaterThan(rect.y);
  expect(undo.y).toBeLessThan(rect.y + rect.height);
  await satir.clickCard(page, 'TR → EN yap');
  await expect.poll(async () => (await satir.words()).map((w) => w.sourceLang)).toContain('tr');
});

test('settings: every section has an address, a menu entry and can be found by the browser', async ({ satir }) => {
  const options = await satir.options('reading');
  const open = options.locator('main section:visible');
  await expect(open.getByRole('heading', { level: 2 })).toHaveText('Okuma');
  await expect(options.getByRole('link', { name: 'Okuma' })).toHaveAttribute('aria-current', 'page');
  await options.getByRole('link', { name: 'Gizlilik ve siteler' }).press('Enter');
  await expect(open.getByRole('heading', { level: 2 })).toHaveText('Gizlilik ve siteler');
  await options.goBack();
  await expect(open.getByRole('heading', { level: 2 })).toHaveText('Okuma');
  // What Chrome does when its own search hits text in a closed section.
  const data = options.locator('section#data');
  await expect(data).toHaveAttribute('hidden', 'until-found');
  // It opens the section right after this event, so the previous one must be closed by then or both flash.
  const shown = await data.evaluate((section) => {
    section.dispatchEvent(new Event('beforematch'));
    return [...document.querySelectorAll('main section:not([hidden])')].map((x) => x.id);
  });
  expect(shown).toEqual(['data']);
  await expect(open.getByRole('heading', { level: 2 })).toHaveText('Yedek ve dışa aktarma');
  await expect(open).toHaveCount(1);
});

test('reduced motion stops every movement in settings', async ({ satir }) => {
  const options = await satir.options('reading');
  await options.emulateMedia({ reducedMotion: 'reduce' });
  const moving = await options.evaluate(() => [...document.querySelectorAll('*')].flatMap((el) => [null, '::before', '::after']
    .filter((pseudo) => { const s = getComputedStyle(el, pseudo); return s.transitionDuration.split(', ').some((d) => d !== '0s') || s.animationName !== 'none'; })
    .map((pseudo) => el.tagName + (pseudo ?? ''))));
  expect(moving).toEqual([]);
});

test('the card brings its own typeface, also where the page forbids fonts', async ({ satir }) => {
  await satir.context.route('**/article.html', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "font-src 'none'" } });
  });
  const page = await satir.open('/article.html');
  await doubleClick(page, '#p3', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('Geri al');
  await expect.poll(() => page.evaluate(() => [...document.fonts].map((f) => `${f.family} ${f.status}`))).toEqual(['Satir Text loaded', 'Satir Text loaded']);
});
