import { writeFileSync } from 'node:fs';
import { clearMetrics, doubleClick, expect, metrics, pointOf, stats, test } from './fixtures';

const p95 = (list: number[]) => [...list].sort((a, b) => a - b)[Math.ceil(list.length * 0.95) - 1]!;

test('20,000 words on the page and 5,000 records in the notebook', async ({ satir }) => {
  test.setTimeout(60_000);
  await (await satir.worker()).evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('satir');
    open.onsuccess = () => {
      const tx = open.result.transaction(['words', 'senses', 'encounters'], 'readwrite');
      const at = Date.now() - 1e6;
      for (let i = 0; i < 5000; i++) {
        const normalized = i === 0 ? 'backoff' : `term${i}`;
        tx.objectStore('words').put({ id: `w${i}`, key: `en|tr|${normalized}`, sourceLang: 'en', targetLang: 'tr', normalized, surface: normalized, lemma: normalized, note: '', difficult: false, review: { step: 0, dueAt: null, lastAt: null, reps: 0, lapses: 0 }, createdAt: at, updatedAt: at + i });
        tx.objectStore('senses').put({ id: `s${i}`, wordId: `w${i}`, senseKey: `t:${i}`, translation: `karşılık ${i}`, translationSource: 'manual', definitions: [{ lang: 'en', text: `Meaning ${i}.`, source: 'manual' }], partOfSpeech: 'noun', domain: null, alternatives: [], metaSource: null, createdAt: at, updatedAt: at });
        tx.objectStore('encounters').put({ id: `e${i}`, wordId: `w${i}`, senseId: `s${i}`, senseStatus: 'chosen', docKey: `https://old.test/${i % 200}`, docTitle: `Old ${i % 200}`, host: 'old.test', surface: normalized, contextKey: `c${i}`, sentence: `A sentence with ${normalized}.`, quote: null, contextNote: null, surfaceTranslation: null, selectionCount: 1, enrichment: { state: 'done', error: null, attemptId: null }, createdAt: at, lastAt: at + i });
      }
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  const page = await satir.open('/long?words=20000');
  await expect.poll(async () => (await satir.inReader(page, stats)).blocks, { timeout: 15_000 }).toBeGreaterThan(150);
  const panel = await satir.panel(page);
  await page.bringToFront();
  // Warm up, then measure.
  for (let i = 0; i < 2; i++) { await doubleClick(page, `#p${i}`, 'jitter'); await expect.poll(() => satir.cardText(page)).toContain('Geri al'); await page.keyboard.press('Escape'); }
  await page.waitForTimeout(400);
  await satir.inReader(page, clearMetrics);
  for (let i = 0; i < 20; i++) {
    await doubleClick(page, `#p${3 + i * 7}`, 'jitter');
    await expect.poll(async () => (await satir.inReader(page, metrics)).filter((m: any) => m.name === 'saved').length).toBe(i + 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
  }
  for (let i = 0; i < 20; i++) {
    const p = await pointOf(page, `#p${3 + i * 7}`, 'jitter');
    await page.mouse.move(p.x, p.y);
    await expect.poll(async () => (await satir.inReader(page, metrics)).filter((m: any) => m.name === 'hover-card').length, { intervals: [50] }).toBe(i + 1);
    await page.mouse.move(2, 2);
  }
  const all: Array<{ name: string; ms: number }> = await satir.inReader(page, metrics);
  const of = (name: string) => p95(all.filter((m) => m.name === name).map((m) => m.ms));
  await panel.bringToFront();
  await panel.getByRole('tab', { name: 'Defterim' }).click();
  await expect(panel.locator('.count')).toContainText('5001');
  const searchMs = await panel.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('input[type=search]')!;
    const start = performance.now();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'karşılık 4321');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    while (!document.querySelector('.count')!.textContent!.startsWith('1 ')) await new Promise(requestAnimationFrame);
    return performance.now() - start;
  });
  const result = { feedbackP95: of('feedback'), localCardP95: of('saved'), hoverCardP95AfterDelay: of('hover-card'), hoverDelay: 250, notebookSearch: searchMs };
  console.log(JSON.stringify(Object.fromEntries(Object.entries(result).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
  if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, JSON.stringify(result, null, 2));
  expect(result.feedbackP95).toBeLessThanOrEqual(100);
  expect(result.hoverCardP95AfterDelay).toBeLessThanOrEqual(150);
});
