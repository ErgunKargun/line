import { doubleClick, expect, pointOf, stats, test } from './fixtures';

test('double-click saves, shows the card, feeds the panel, scrolls back', async ({ satir, openrouter }) => {
  const page = await satir.open('/');
  const panel = await satir.panel(page);
  await expect(panel.getByRole('heading', { name: 'Bu yazıda henüz kelime yok' })).toBeVisible();

  await doubleClick(page, '#lead', 'jitter');
  await expect.poll(() => satir.cardText(page)).toContain('Yeniden deneme süresine eklenen küçük, rastgele değişim.');
  const text = await satir.cardText(page);
  expect(text).toContain('jitter noun · distributed systems');
  expect(text).toContain('A small random change in the delay before a retry, so clients do not all retry at once.');
  expect(text).toContain('Bu cümlede');
  expect(text).toContain('İstemcilerin aynı anda tekrar istek göndermesini önlemeye yardım eder.');
  expect(text).toContain('Teknik sözlük');
  // The browser's own selection is untouched.
  expect((await page.evaluate(() => getSelection()!.toString())).trim()).toBe('jitter');

  const row = panel.locator('.row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.word')).toHaveText('jitter');
  await expect(row.locator('.translation')).toContainText('Yeniden deneme süresine');
  // The row reads on from the word; the definition waits in the details.
  await expect(row.locator('.source')).toHaveText('jitter spreads retries over time.');
  await row.locator('.row-more').click();
  await expect(row.locator('.details')).toContainText('A small random change');
  await row.locator('.row-more').click();
  await expect(row.locator('.details')).toHaveCount(0);

  // Same card from the row, without any request.
  await row.locator('.row-main').hover();
  await expect(panel.locator('.preview .card')).toContainText('A small random change');

  // Close the card, hover the mark in the text.
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await expect.poll(() => satir.card(page)).toBeNull();
  await page.mouse.move(5, 5);
  const p = await pointOf(page, '#lead', 'jitter');
  await page.mouse.move(p.x, p.y);
  await expect.poll(() => satir.cardText(page)).toContain('A small random change');
  // Moving into the card keeps it open.
  const { rect } = (await satir.card(page))!;
  await page.mouse.move(rect.x + 40, rect.y + 30, { steps: 5 });
  await page.waitForTimeout(500);
  expect(await satir.card(page)).not.toBeNull();
  await page.mouse.move(5, 5);
  await expect.poll(() => satir.card(page)).toBeNull();

  // Row click scrolls to the sentence and strengthens the mark for a moment.
  await page.evaluate(() => { document.body.style.paddingTop = '3000px'; scrollTo(0, 0); });
  await panel.bringToFront();
  await row.locator('.row-main').click();
  await expect.poll(async () => (await satir.inReader(page, stats)).strong).toBe(1);
  await page.bringToFront();
  await expect.poll(async () => (await pointOfNoScroll(page))).toBe(true);
  await expect.poll(async () => (await satir.inReader(page, stats)).strong, { timeout: 5000 }).toBe(0);

  const [word] = await satir.words();
  expect(word).toMatchObject({ normalized: 'jitter', sourceLang: 'en', targetLang: 'tr' });
  expect((await satir.db('encounters'))[0].selectionCount).toBe(1);
  expect(openrouter.requests).toHaveLength(0);
});

const pointOfNoScroll = (page: import('@playwright/test').Page) =>
  page.locator('#lead').evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });

test('theme follows the panel and every section of the settings', async ({ satir }) => {
  const panel = await satir.panel(await satir.open('/'), { width: 320, height: 720 });
  const options = await satir.options('data');
  const theme = panel.getByRole('group', { name: 'Tema' });
  await theme.getByRole('button', { name: 'Koyu' }).click();
  await expect(options.locator('html')).toHaveCSS('color-scheme', 'dark');
  for (const width of [1100, 360]) {
    await options.setViewportSize({ width, height: 720 });
    await expect(options.getByRole('group', { name: 'Tema' })).toBeInViewport({ ratio: 1 });
  }
  await options.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Açık' }).click();
  await expect(panel.locator('html')).toHaveCSS('color-scheme', 'light');
  await expect(theme.getByRole('button', { name: 'Açık' })).toHaveAttribute('aria-pressed', 'true');
});

test('explanations open over the page on hover, focus and press', async ({ satir }) => {
  const options = await satir.options('ai');
  const section = options.locator('#ai');
  const button = section.getByRole('button', { name: 'API anahtarı: bilgi' });
  const note = section.getByRole('tooltip').filter({ hasText: 'Chrome’u kapatınca silinir' });
  const height = async () => (await section.boundingBox())!.height;
  await expect(note).toBeHidden();
  const before = await height();
  await button.hover();
  await expect(note).toBeVisible();
  expect(await height()).toBe(before);
  // The text can be reached with the pointer, as WCAG 1.4.13 asks.
  await note.hover();
  await expect(note).toBeVisible();
  await options.mouse.move(0, 0);
  await expect(note).toBeHidden();

  await section.getByLabel('API anahtarı', { exact: true }).focus();
  await options.keyboard.press('Shift+Tab');
  await expect(button).toBeFocused();
  await expect(note).toBeVisible();
  await options.keyboard.press('Escape');
  await expect(note).toBeHidden();
  await button.click();
  await expect(note).toBeVisible();

  await options.keyboard.press('Escape');
  await section.getByLabel('API anahtarı', { exact: true }).focus();

  // A finger taps to open and taps elsewhere to close.
  const touch = await options.context().newCDPSession(options);
  const tap = async (x: number, y: number) => {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const at = (await button.boundingBox())!;
  await expect(note).toBeHidden();
  await tap(at.x + at.width / 2, at.y + at.height / 2);
  await expect(note).toBeVisible();
  await tap(at.x + at.width / 2, at.y - 200);
  await expect(note).toBeHidden();

  // Next to a switch it neither flips the switch nor becomes part of its name.
  const sentence = section.getByRole('checkbox', { name: 'Seçimin geçtiği cümleyi de gönder', exact: true });
  await section.getByRole('button', { name: 'Seçimin geçtiği cümleyi de gönder: bilgi' }).click();
  await expect(sentence).not.toBeChecked();
  await section.getByText('Seçimin geçtiği cümleyi de gönder', { exact: true }).click();
  await expect(sentence).toBeChecked();
  // What leaves the computer, who may keep it and what limits the cost is read without opening anything.
  await expect(section.getByText('Kesin sınır için sağlayıcının sitesinde')).toBeVisible();
  await expect(section.getByTestId('sent')).toBeVisible();
  await expect(section.getByText('Kapalıyken istekler, girdileri saklamayan')).toBeVisible();
});

test('an explanation stays inside a narrow window', async ({ satir }) => {
  const options = await satir.options();
  await options.setViewportSize({ width: 320, height: 720 });
  const notes = { languages: 1, reading: 2, card: 1, privacy: 2, 'local-summary': 1, ai: 4, account: 0, data: 1, about: 1 };
  for (const [id, count] of Object.entries(notes)) {
    await options.goto(`${options.url().split('#')[0]}#${id}`);
    const buttons = options.locator(`#${id}`).getByRole('button', { name: /: bilgi$/ });
    await expect(buttons, id).toHaveCount(count);
    for (const button of await buttons.all()) {
      await button.hover();
      const note = options.locator('[role=tooltip]:popover-open');
      await expect(note).toBeInViewport({ ratio: 1 });
      const box = (await note.boundingBox())!;
      expect(Math.min(box.x, 320 - box.x - box.width), id).toBeGreaterThanOrEqual(8);
      // The icon keeps its word company instead of starting a line of its own.
      expect(await button.evaluate((b) => { const r = document.createRange(); r.selectNodeContents(b.closest('.info')!.previousElementSibling!); return Math.round(b.getBoundingClientRect().left - [...r.getClientRects()].at(-1)!.right); }), id).toBeLessThan(12);
    }
    expect(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id).toBe(true);
  }
});
