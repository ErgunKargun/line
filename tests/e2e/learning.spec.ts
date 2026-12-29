import { SERVER } from '../../src/core/server';
import { doubleClick, expect, lookupReply, PAGE_CODE, SITE, streamReply, summaryReply, test, type Satir } from './fixtures';

const summaryTab = async (satir: Satir, path: string) => {
  const page = await satir.open(path);
  const panel = await satir.panel(page);
  await panel.getByRole('tab', { name: 'Özet' }).click();
  return { page, panel };
};

test('everyday text: Turkish meaning offline, phrase suggestion', async ({ satir, openrouter }) => {
  const page = await satir.open('/general.html');
  await doubleClick(page, '#storm', 'harvest');
  await expect.poll(() => satir.cardText(page)).toContain('hasat');
  expect(await satir.cardText(page)).toContain('Sözlük');
  await page.keyboard.press('Escape');
  await doubleClick(page, '#queue', 'gave');
  await expect.poll(() => satir.cardText(page)).toContain('Tam ifade: gave up');
  await satir.clickCard(page, 'gave up');
  await expect.poll(() => satir.cardText(page)).toContain('pes etmek');
  expect(openrouter.requests).toHaveLength(0);
});

test('review: cloze, English hint before Turkish, grade and due date', async ({ satir }) => {
  const page = await satir.open('/');
  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('Geri al');
  const panel = await satir.panel(page);
  await panel.getByRole('tab', { name: 'Tekrar' }).click();
  await panel.getByRole('button', { name: 'Bu yazıyı tekrar et' }).click();
  await expect(panel.locator('p.question')).toContainText('spreads retries over time.');
  await expect(panel.locator('.review')).not.toContainText('jitter');
  await panel.getByRole('button', { name: 'Tanım ipucu' }).click();
  await expect(panel.locator('.hint-text [lang=en]')).toBeVisible();
  await expect(panel.locator('.review')).not.toContainText('Yeniden deneme süresine');
  await panel.getByRole('button', { name: 'Türkçe karşılık' }).click();
  await expect(panel.locator('.hint-text [lang=tr]')).toContainText('Yeniden deneme süresine');
  await expect(panel.locator('.review')).not.toContainText('jitter');
  expect((await satir.words())[0].review.dueAt).toBeNull();
  await panel.getByRole('button', { name: 'Cevabı göster' }).click();
  await expect(panel.locator('.review strong')).toHaveText('jitter');
  await panel.getByRole('button', { name: /Bildim/ }).click();
  await expect(panel.getByText('1 kelimeden 1 tanesini bildin.')).toBeVisible();
  const { review } = (await satir.words())[0];
  expect(Math.round((review.dueAt - Date.now()) / 86_400_000)).toBe(1);
});

test('review tab tells how many words wait and how many are coming', async ({ satir }) => {
  const page = await satir.open('/');
  for (const [i, word] of ['outage', 'storm', 'backoff'].entries()) {
    await doubleClick(page, '#lead', word);
    await expect.poll(async () => (await satir.words()).length).toBe(i + 1);
    await page.keyboard.press('Escape');
  }
  await satir.setDue([-1, 1, 4]);
  const panel = await satir.panel(page);
  const tab = panel.getByRole('tab', { name: 'Tekrar' });
  await expect(tab).toContainText('1 bekliyor');
  await tab.click();
  await expect(panel.locator('.review')).toContainText('Yarın 1, 7 gün içinde 2 kelimenin zamanı gelecek.');
  await expect(panel.locator('.waiting li')).toHaveCount(1);
  // Records come back in the order setDue numbered them, so the first one is the waiting word.
  await expect(panel.locator('.waiting')).not.toContainText((await satir.words())[0].surface);
  await panel.getByRole('button', { name: 'Zamanı gelenler (1)' }).click();
  await panel.getByRole('button', { name: 'Cevabı göster' }).click();
  await panel.getByRole('button', { name: /Bildim/ }).click();
  await expect(tab).not.toContainText('bekliyor');
});

test('summary: shows scope first, sends clean blocks, links to the source, is not billed twice', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => summaryReply(body);
  await satir.useOpenRouter();
  const { page, panel } = await summaryTab(satir, '/article.html');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.locator('.summary')).toContainText('test/summary');
  await expect(panel.locator('.summary')).toContainText('tek istekte');
  await panel.waitForTimeout(300);
  expect(openrouter.chats).toHaveLength(0);
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.idea')).toHaveText('Kuyruk, ani yükü yumuşatır.');
  await expect(panel.locator('.pair')).toHaveCount(3);
  // The third fake point has different numbers in the two languages.
  await expect(panel.locator('.pair').nth(2)).toContainText('Sayılar uyuşmuyor');
  await expect(panel.locator('.pair').nth(0).locator('.warn')).toHaveCount(0);

  const sent = JSON.stringify(openrouter.chats[0]!.body);
  for (const text of ['Keeping queues healthy', 'most 500 messages', 'not idempotent']) expect(sent).toContain(text);
  for (const text of ['Secret page title', '127.0.0.1', 'monitoring product', 'Hidden paragraph', 'First comment', 'cookies', 'Copyright', 'Menu entry', 'Related:', 'Engineering Blog']) expect(sent).not.toContain(text);

  await panel.locator('.pair').nth(0).getByRole('button', { name: 'Yazıdaki yerini göster' }).click();
  await expect(page.locator('#p3')).toBeInViewport();
  await panel.getByRole('button', { name: 'Geri' }).click();
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.summary')).toContainText('Kayıtlı özet');
  expect(openrouter.chats).toHaveLength(1);
});

test('summary covers the whole text, whatever word was saved and however the page is cut up', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => (body.model === 'test/word' ? lookupReply(body) : summaryReply(body));
  await satir.useOpenRouter();
  const page = await satir.open('/general.html');
  await doubleClick(page, '#storm', 'reluctant');
  await expect.poll(() => satir.cardText(page)).toContain('Geri al');
  const panel = await satir.panel(page);
  await panel.getByRole('tab', { name: 'Özet' }).click();
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.locator('.summary')).toContainText('gönderilecek: 6 paragraf ve başlık');
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.summary')).toContainText('Yazının tamamının özeti');
  const sent = JSON.stringify(openrouter.chats.find((c) => c.body.model === 'test/summary')!.body);
  for (const id of ['#queue', '#storm', '#last']) expect(sent).toContain(await page.locator(id).innerText());
});

test('summary: an invented paragraph id is rejected without a second call', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => summaryReply(body, [999]);
  await satir.useOpenRouter();
  const { panel } = await summaryTab(satir, '/article.html');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('[role=alert]')).toBeVisible();
  await expect(panel.locator('.pair')).toHaveCount(0);
  expect(openrouter.chats).toHaveLength(1);
});

test('summary: appears while it is being written, and what arrived stays when the connection breaks', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => ({ ...summaryReply(body), pause: 700 });
  await satir.useOpenRouter();
  const { panel } = await summaryTab(satir, '/article.html');
  const ask = async () => {
    await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
    await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  };
  await ask();
  await expect(panel.locator('.idea')).toHaveText('Kuyruk, ani yükü yumuşatır.');
  await expect(panel.getByRole('status')).toHaveText('Özet yazılıyor…');
  expect(await panel.locator('.pair').count()).toBeLessThan(3);
  await expect(panel.locator('.pair')).toHaveCount(3);
  await expect(panel.locator('.summary')).toContainText('Yazının tamamının özeti');

  await panel.getByRole('button', { name: 'Geri' }).click();
  await satir.useOpenRouter({ summary: 'test/other' });
  openrouter.handler = (body) => ({ stream: summaryReply(body).stream.slice(0, 2), drop: true });
  await ask();
  await expect(panel.locator('[role=alert]')).toContainText('yarıda kesildi');
  await expect(panel.locator('.pair')).toHaveCount(1);
  expect(openrouter.chats).toHaveLength(2);
});

test('summary: in the language of the article or a chosen one, asked for once and remembered', async ({ satir, openrouter }) => {
  openrouter.handler = () => streamReply(['# A queue smooths sudden load.\n- [2] At most 500 messages.']);
  await satir.useOpenRouter();
  const { panel } = await summaryTab(satir, '/article.html');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.getByLabel('Özetin dili')).toHaveValue('both');
  await panel.getByLabel('Özetin dili').selectOption('source');
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.summary')).toContainText('Yazının tamamının özeti');
  await expect(panel.locator('.lead')).toHaveAttribute('lang', 'en');
  await expect(panel.locator('.idea')).toHaveCount(0);
  expect(openrouter.chats[0]!.body.messages[0].content).not.toContain('Turkish');

  await panel.getByRole('button', { name: 'Geri' }).click();
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.getByLabel('Özetin dili')).toHaveValue('source');
  await panel.getByLabel('Özetin dili').selectOption({ label: 'Almanca' });
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.lead')).toHaveAttribute('lang', 'de');
  expect(openrouter.chats[1]!.body.messages[0].content).toContain('German');
});

test('summary: cancel, thin page, selection and missing setup', async ({ satir, openrouter }) => {
  openrouter.handler = (body) => ({ ...summaryReply(body), delay: 20_000 });
  const { page, panel } = await summaryTab(satir, '/article.html');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toBeDisabled();
  await satir.useOpenRouter();
  await panel.getByRole('button', { name: 'Vazgeç' }).click();
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect.poll(() => openrouter.chats.length).toBe(1);
  await panel.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(panel.locator('[role=alert]')).toBeVisible();
  await panel.getByRole('button', { name: 'Vazgeç' }).click();

  await page.goto(`${SITE}/network.html`);
  await satir.ready(page);
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.locator('[role=alert]')).toBeVisible();
  await panel.getByRole('button', { name: 'Yalnızca seçtiğim bölümü özetle' }).click();
  await expect(panel.locator('[role=alert]')).toContainText('Seçili bölüm yok');
  await page.locator('#bare').selectText();
  await panel.getByRole('button', { name: 'Yalnızca seçtiğim bölümü özetle' }).click();
  await expect(panel.locator('.summary pre')).toHaveText('We measured jitter again.');
});

test('local summary: off by default, then runs on this computer without any request', async ({ satir, openrouter }) => {
  // The model cannot be downloaded here, so a stand-in replaces the browser's API.
  await satir.context.addInitScript(() => {
    (globalThis as any).Summarizer = {
      availability: async (o: any) => (o.outputLanguage === 'en' ? 'downloadable' : 'unavailable'),
      create: async () => ({ inputQuota: Infinity, measureInputUsage: async () => 1, summarize: async (text: string) => `* <b>Local</b> point\n* ${text.length > 200}`, destroy() {} }),
    };
  });
  const { page, panel } = await summaryTab(satir, '/article.html');
  const summary = panel.locator('.summary');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Bu bilgisayarda özetle' })).toHaveCount(0);

  await satir.setSettings({ localSummary: true });
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toHaveCount(0);
  await expect(summary).toContainText('Metin bilgisayarından çıkmaz');
  await expect(summary).toContainText('Chrome önce modeli indirir');
  await panel.getByRole('button', { name: 'Bu bilgisayarda özetle' }).click();
  await panel.getByRole('button', { name: 'İndir ve özetle' }).click();
  await expect(summary.locator('li')).toHaveText(['<b>Local</b> point', 'true']);
  expect(openrouter.requests).toHaveLength(0);

  // The way to an online summary stays open next to it, and choosing one sends nothing.
  await panel.getByLabel('Özeti hazırlayan').selectOption('member');
  await expect(summary).toContainText('Google ile giriş yap');
  await expect(summary.locator('li')).toHaveText(['<b>Local</b> point', 'true']);
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toBeDisabled();
  expect(openrouter.requests).toHaveLength(0);

  await panel.getByRole('button', { name: 'Vazgeç' }).click();
  await page.evaluate(() => {
    document.querySelector('article')!.innerHTML = `<h1>Fırtına</h1>${'<p>Bu yazı Türkçe yazılmış uzun bir paragraftır ve çiftçilerin fırtınadan sonra ne yaptığını anlatır.</p>'.repeat(12)}`;
  });
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(summary).toContainText('Türkçe');
  await expect(panel.getByRole('button', { name: 'Bu bilgisayarda özetle' })).toHaveCount(0);
});

/** Stand-in for a model that is not on the computer yet. The page counts what Chrome was asked to do; the download goes on after a cancel, as Chrome may. */
const missingModel = (satir: Satir) => satir.context.addInitScript(() => {
  const model = { status: 'downloadable', creates: 0, onlyEnglish: false };
  (globalThis as any).model = model;
  (globalThis as any).Summarizer = {
    availability: async (o: any) => (model.onlyEnglish && o.outputLanguage !== 'en' ? 'unavailable' : model.status),
    create: (o: any) => {
      model.creates++;
      model.status = 'downloading';
      const events = new EventTarget();
      o.monitor(events);
      events.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0.4 }));
      return new Promise((_, reject) => { o.signal.addEventListener('abort', () => reject(o.signal.reason)); });
    },
  };
});

test('local summary: asks before the download and shows how to get the disk space back', async ({ satir }) => {
  await missingModel(satir);
  await satir.setSettings({ localSummary: true });
  const { panel } = await summaryTab(satir, '/article.html');
  const summary = panel.locator('.summary');
  const creates = () => panel.evaluate(() => (globalThis as any).model.creates);
  const start = panel.getByRole('button', { name: 'Bu bilgisayarda özetle' });
  const giveUp = summary.getByRole('group').getByRole('button', { name: 'Vazgeç' });
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();

  await start.click();
  await expect(summary.getByRole('group', { name: 'Chrome önce bir model indirecek' })).toContainText('Birkaç GB yer kaplar');
  await giveUp.click();
  await expect(start).toBeVisible();
  expect(await creates()).toBe(0);

  await start.click();
  await panel.getByRole('button', { name: 'İndir ve özetle' }).click();
  await expect(summary).toContainText('Chrome modeli indiriyor… %40');
  expect(await creates()).toBe(1);
  await summary.getByRole('button', { name: 'Vazgeç' }).first().click();
  await expect(summary).toContainText('Chrome indirmeyi sürdürebilir');
  await expect(summary).toContainText('“Cihaz üzerinde yapay zeka”');

  const [chromeSettings] = await Promise.all([satir.context.waitForEvent('page'), panel.getByRole('button', { name: 'Chrome ayarlarını aç' }).click()]);
  await expect.poll(() => chromeSettings.url()).toBe('chrome://settings/ai');

  // Trying again asks again.
  await start.click();
  await expect(panel.getByRole('button', { name: 'İndir ve özetle' })).toBeVisible();
  expect(await creates()).toBe(1);
});

for (const reason of ['computer', 'language'] as const) test(`local summary: the steps stay when Chrome stops offering the model in the middle of the download: ${reason}`, async ({ satir }) => {
  await missingModel(satir);
  await satir.setSettings({ localSummary: true });
  const { page, panel } = await summaryTab(satir, '/article.html');
  if (reason === 'language') {
    await page.evaluate(() => {
      document.querySelector('article')!.innerHTML = `<h1>La tormenta</h1>${'<p>Este artículo cuenta en español lo que hicieron los agricultores del pueblo después de la gran tormenta.</p>'.repeat(12)}`;
    });
  }
  const summary = panel.locator('.summary');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await panel.getByRole('button', { name: 'Bu bilgisayarda özetle' }).click();
  await panel.getByRole('button', { name: 'İndir ve özetle' }).click();
  await expect(summary).toContainText('%40');
  // A disk that has become too full makes the computer unsuitable while the files are still on it.
  await panel.evaluate((r) => { if (r === 'computer') (globalThis as any).model.status = 'unavailable'; else (globalThis as any).model.onlyEnglish = true; }, reason);
  await summary.getByRole('button', { name: 'Vazgeç' }).first().click();
  await expect(summary).toContainText('Chrome indirmeyi sürdürebilir');
  await expect(panel.getByRole('button', { name: 'Chrome ayarlarını aç' })).toBeVisible();
});

test('local summary: a model that Chrome has removed since is not downloaded again unasked', async ({ satir }) => {
  await missingModel(satir);
  await satir.setSettings({ localSummary: true });
  const { panel } = await summaryTab(satir, '/article.html');
  await panel.evaluate(() => { (globalThis as any).model.status = 'available'; });
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  const start = panel.getByRole('button', { name: 'Bu bilgisayarda özetle' });
  await expect(start).toBeVisible();
  await panel.evaluate(() => { (globalThis as any).model.status = 'downloadable'; });
  await start.click();
  await expect(panel.getByRole('group', { name: 'Chrome önce bir model indirecek' })).toBeVisible();
  expect(await panel.evaluate(() => (globalThis as any).model.creates)).toBe(0);
});

test('local summary: a suitable computer offers it in the panel while the setting is off', async ({ satir, openrouter }) => {
  await satir.context.addInitScript(() => {
    (globalThis as any).Summarizer = {
      availability: async (o: any) => (o.outputLanguage === 'en' ? 'available' : 'unavailable'),
      create: async (o: any) => {
        const events = new EventTarget();
        o.monitor(events);
        // Chrome sends this first event also when nothing has to be downloaded.
        events.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0 }));
        await new Promise((done) => { (globalThis as any).load = done; });
        return { inputQuota: Infinity, measureInputUsage: async () => 1, summarize: async () => '* Point', destroy() {} };
      },
    };
  });
  const { page, panel } = await summaryTab(satir, '/article.html');
  const summary = panel.locator('.summary');
  const turnOn = panel.getByRole('button', { name: 'Bu bilgisayarda özeti aç' });
  const start = panel.getByRole('button', { name: 'Bu bilgisayarda özetle' });
  // Without a key or a membership it is offered at once, and next to the online summary as well.
  await expect(summary).toContainText('Bu bilgisayar yazıyı internete göndermeden özetleyebilir');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(start).toHaveCount(0);
  await turnOn.click();
  await start.click();
  await expect(summary).toContainText('Bu bilgisayarda özetleniyor…');
  await expect(summary).not.toContainText('indiriyor');
  await panel.evaluate(() => (globalThis as any).load());
  await expect(summary.locator('li')).toHaveText(['Point']);
  expect(openrouter.requests).toHaveLength(0);

  // Turned off again, it is not offered for a language that Chrome cannot summarize.
  await satir.setSettings({ localSummary: false });
  await expect(turnOn).toBeVisible();
  await panel.getByRole('button', { name: 'Vazgeç' }).click();
  await page.evaluate(() => {
    document.querySelector('article')!.innerHTML = `<h1>Fırtına</h1>${'<p>Bu yazı Türkçe yazılmış uzun bir paragraftır ve çiftçilerin fırtınadan sonra ne yaptığını anlatır.</p>'.repeat(12)}`;
  });
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toBeVisible();
  await panel.waitForTimeout(300);
  await expect(turnOn).toHaveCount(0);
});

test('local summary setting: says where the button appears, and how to remove the model once it is off', async ({ satir }) => {
  await satir.context.addInitScript(() => {
    (globalThis as any).status = 'available';
    (globalThis as any).Summarizer = { availability: async () => (globalThis as any).status };
  });
  await satir.setSettings({ localSummary: true });
  const options = await satir.options('local-summary');
  const section = options.locator('section#local-summary');
  await expect(section.getByRole('status')).toHaveText('Bu bilgisayar uygun. Model hazır.');
  await expect(section).not.toContainText('Cihaz üzerinde yapay zeka');
  await section.getByRole('checkbox').click();
  await expect(section.getByRole('status')).toContainText('Paneldeki düğme için bu seçeneği aç');
  await expect(section).toContainText('“Cihaz üzerinde yapay zeka”');
  await expect(section.getByRole('button', { name: 'Chrome ayarlarını aç' })).toBeVisible();

  // Back from Chrome's settings, where the model was removed.
  await options.evaluate(() => { (globalThis as any).status = 'downloadable'; dispatchEvent(new Event('focus')); });
  await expect(section.getByRole('button', { name: 'Chrome ayarlarını aç' })).toHaveCount(0);
});

for (const [answer, message] of [
  ['unavailable', 'yeterli görünmüyor'],
  ['downloadable', 'Bu bilgisayar uygun. İlk kullanımda'],
  ['available', 'Bu bilgisayar uygun. Model hazır.'],
] as const) {
  test(`local summary setting explains the computer and follows it: ${answer}`, async ({ satir }) => {
    await satir.context.addInitScript((a) => {
      (globalThis as any).Summarizer = { availability: () => new Promise((done) => { (globalThis as any).answer = () => done(a); }) };
    }, answer);
    const options = await satir.options('local-summary');
    const section = options.locator('section', { hasText: 'Bu bilgisayarda özet' });
    const choice = section.getByRole('checkbox');
    await expect(section).toContainText('22 GB boş disk');
    await expect(section.getByRole('status')).toHaveText('Bu bilgisayar denetleniyor…');
    await expect(choice).toBeDisabled();
    await expect.poll(async () => {
      await options.evaluate(() => (globalThis as any).answer());
      return section.getByRole('status').textContent();
    }).toContain(message);
    if (answer === 'unavailable') {
      await expect(choice).toBeDisabled();
      // A choice made earlier, or restored from a backup, can still be taken back.
      await satir.setSettings({ localSummary: true });
      await choice.click();
      await expect(choice).not.toBeChecked();
      await expect(choice).toBeDisabled();
    } else {
      await choice.click();
      await expect(choice).toBeChecked();
    }
  });
}

test('summary from the membership: bought from the extension, spent once, and never in place of the own key', async ({ satir, openrouter }) => {
  const { account } = openrouter;
  const page = await satir.open('/article.html');
  const panel = await satir.panel(page);
  const summary = panel.locator('.summary');
  const summaries = () => account.requests.filter((r) => r.path === '/summary');
  await panel.getByRole('tab', { name: 'Özet' }).click();
  await expect(summary).toContainText('kendi yapay zekâ anahtarın veya Satır üyeliği');
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  // Nothing is chosen for the user, and nothing can be sent before they choose.
  await expect(panel.getByLabel('Özeti hazırlayan')).toHaveValue('');
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toBeDisabled();
  await panel.getByLabel('Özeti hazırlayan').selectOption({ label: 'Satır üyeliği' });
  await expect(summary).toContainText('Google ile giriş yap');
  await expect(summary).toContainText('Cloudflare');
  await expect(panel.getByRole('button', { name: 'Gönder ve özetle' })).toBeDisabled();
  expect(account.requests).toHaveLength(0);

  const options = await satir.options('account');
  await options.getByRole('button', { name: 'Google ile giriş yap' }).click();
  await expect(options.getByText('Hesap: reader@example.com')).toBeVisible();
  // Signed in, but not a member. Both places lead to the page that sells it, without the session in the address.
  await expect(summary).toContainText('Eşitleme + Özet üyeliği gerekir');
  for (const place of [panel, options]) {
    await place.bringToFront();
    const opened = satir.context.waitForEvent('page');
    await place.getByRole('button', { name: 'Üyelik al' }).click();
    const shop = await opened;
    await expect.poll(() => shop.url()).toBe(`${SERVER}/tr#code=${PAGE_CODE}`);
    await shop.close();
  }

  account.membership = { plan: 'summary', summariesLeft: { today: 20, month: 200 } };
  await options.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(options.getByText('Paketin: Eşitleme + Özet')).toBeVisible();
  await expect(options.getByRole('button', { name: 'Üyelik sayfası' })).toBeVisible();
  await expect(summary).toContainText('bugün 20, bu ay 200');
  await panel.bringToFront();

  account.summary = (body) => {
    account.membership.summariesLeft = { today: 19, month: 199 };
    return summaryReply({ messages: [null, { content: body.blocks.map((b: any, i: number) => `[${i + 1}] ${b.kind === 'heading' ? '(heading) ' : ''}${b.text}`).join('\n') }] });
  };
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.idea')).toHaveText('Kuyruk, ani yükü yumuşatır.');
  await expect(panel.locator('.pair')).toHaveCount(3);
  await panel.locator('.pair').nth(0).getByRole('button', { name: 'Yazıdaki yerini göster' }).click();
  await expect(page.locator('#p3')).toBeInViewport();
  await panel.bringToFront();
  const sent = summaries()[0]!;
  expect(sent.auth).toMatch(/^Bearer test-session-token/);
  expect(Object.keys(sent.body)).toEqual(['langs', 'blocks']);
  for (const text of ['Secret page title', '127.0.0.1', 'Hidden paragraph']) expect(JSON.stringify(sent.body)).not.toContain(text);

  // The same article again costs nothing.
  const again = async () => {
    await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
    await expect(summary).toContainText('bugün 19, bu ay 199');
    await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  };
  await panel.getByRole('button', { name: 'Geri' }).click();
  await again();
  await expect(summary).toContainText('Kayıtlı özet');
  expect(summaries()).toHaveLength(1);

  // A refusal is shown, and the user's own key stays out of it.
  await satir.useOpenRouter();
  await satir.setSettings({ summaryLang: 'source' });
  account.summary = () => ({ status: 429, json: { error: 'service_limit' } });
  await panel.getByRole('button', { name: 'Geri' }).click();
  await again();
  await expect(panel.locator('[role=alert]')).toContainText('ortak günlük sınırı');
  expect(summaries()).toHaveLength(2);
  expect(openrouter.requests).toHaveLength(0);
});
