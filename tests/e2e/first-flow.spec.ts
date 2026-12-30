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

test('theme follows the panel and settings, with help on hover and keyboard focus', async ({ satir }) => {
  const panel = await satir.panel(await satir.open('/'), { width: 320, height: 720 });
  const options = await satir.options('card');
  const theme = panel.getByRole('group', { name: 'Tema' });
  await theme.getByRole('button', { name: 'Koyu' }).click();
  await expect(options.locator('html')).toHaveCSS('color-scheme', 'dark');
  await options.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Açık' }).click();
  await expect(panel.locator('html')).toHaveCSS('color-scheme', 'light');
  await expect(theme.getByRole('button', { name: 'Açık' })).toHaveAttribute('aria-pressed', 'true');
  const help = options.locator('#card .info summary');
  const note = options.locator('#card .info .hint');
  await help.hover();
  await expect(note).toBeVisible();
  await options.mouse.move(0, 0);
  await help.focus();
  await expect(note).toBeVisible();
  await help.press('Enter');
  await expect(options.locator('#card details.info')).toHaveAttribute('open', '');
});
