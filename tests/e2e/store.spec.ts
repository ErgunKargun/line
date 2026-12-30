import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { doubleClick, expect, lookupReply, SITE, streamReply, test, type Satir } from './fixtures';

/** Only runs on request: STORE=<folder> npx playwright test store. Builds the Chrome Web Store images from the real interface. */
const out = process.env.STORE;
test.skip(!out, 'set STORE to write the store images');
const sharp = createRequire(import.meta.url)('sharp');

const PAGE = { width: 880, height: 800 };
const PANEL = { width: 399, height: 800 };

/** Page and side panel next to each other, as Chrome shows them. */
async function compose(page: Page, panel: Page, name: string, rule = '#E6DAC8'): Promise<void> {
  mkdirSync(out!, { recursive: true });
  const left = await page.screenshot();
  const right = await panel.screenshot();
  await sharp({ create: { width: 1280, height: 800, channels: 3, background: rule } })
    .composite([{ input: left, left: 0, top: 0 }, { input: right, left: 881, top: 0 }]).removeAlpha().png().toFile(`${out}/${name}.png`);
}
async function open(satir: Satir, path: string, theme: 'light' | 'dark'): Promise<Page> {
  await satir.setSettings({ theme });
  const page = await satir.context.newPage();
  await page.setViewportSize(PAGE);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(SITE + path);
  await satir.ready(page);
  return page;
}
async function save(satir: Satir, page: Page, selector: string, word: string, close = true): Promise<void> {
  await doubleClick(page, selector, word);
  await expect.poll(() => satir.cardText(page)).toContain('Geri al');
  if (close) await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
}

test('reading, notebook and review', async ({ satir }) => {
  const page = await open(satir, '/general.html', 'light');
  for (const w of ['village', 'patience']) await save(satir, page, '#queue', w);
  for (const w of ['reluctant', 'harvest']) await save(satir, page, '#storm', w);
  await save(satir, page, '#last', 'kindness');
  await save(satir, page, '#storm', 'storm', false);
  const panel = await satir.panel(page, PANEL);
  await expect(panel.locator('.row')).toHaveCount(6);
  await page.evaluate(() => scrollTo(0, 0));
  await compose(page, panel, '1-anlam');
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await panel.bringToFront();
  await panel.getByRole('tab', { name: 'Tekrar' }).click();
  await panel.getByRole('button', { name: 'Bu yazıyı tekrar et' }).click();
  await panel.getByRole('button', { name: 'Tanım ipucu' }).click();
  await panel.getByRole('button', { name: 'Cevabı göster' }).click();
  await panel.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await compose(page, panel, '3-tekrar');
});

test('phrase', async ({ satir }) => {
  const page = await open(satir, '/general.html', 'light');
  await save(satir, page, '#storm', 'reluctant');
  await save(satir, page, '#queue', 'gave', false);
  await satir.clickCard(page, 'gave up');
  await expect.poll(() => satir.cardText(page)).toContain('pes etmek');
  const panel = await satir.panel(page, PANEL);
  await expect(panel.locator('.row')).toHaveCount(2);
  await panel.locator('.row-more').first().click();
  await compose(page, panel, '2-ifade');
});

test('summary', async ({ satir, openrouter }) => {
  // A hand-written example answer about our own demo text; no model produced it.
  openrouter.handler = (body) => {
    if (body.model === 'test/word') return lookupReply(body);
    const [a, b, c] = body.messages[1].content.split('\n').flatMap((line: string, i: number) => (line.includes('] (heading) ') ? [] : [i + 1]));
    return streamReply([[
      '# A village helps its baker through a hard winter, and he repays them with bread.',
      '= Bir köy, sevdiği fırıncıya zor bir kışta yardım eder; o da karşılığını ekmekle verir.',
      `- [${a}] The baker never gave up, and he still lights the oven his grandfather built in 1921.`,
      '= Fırıncı zor yıllarda bile pes etmedi; dedesinin 1921’de yaptığı fırını hâlâ yakıyor.',
      `- [${b}] When a storm tore off half the roof, thirty neighbours were helping by noon.`,
      '= Fırtına çatının yarısını uçurunca öğlene kadar otuz komşu yardıma geldi.',
      `- [${c}] For a month, no one paid for bread.`,
      '= Fırıncı bir ay boyunca ekmek için kimseden para almadı.',
    ].join('\n')]);
  };
  await satir.useOpenRouter({ summary: 'ornek/model' });
  const page = await open(satir, '/general.html', 'light');
  const panel = await satir.panel(page, PANEL);
  await panel.getByRole('tab', { name: 'Özet' }).click();
  await panel.getByRole('button', { name: 'Yazının tamamını özetle' }).click();
  await panel.getByRole('button', { name: 'Gönder ve özetle' }).click();
  await expect(panel.locator('.summary')).toContainText('Yazının tamamının özeti');
  await panel.mouse.move(1, 1);
  await compose(page, panel, '4-ozet');
});

test('Turkish source, dark', async ({ satir }) => {
  const page = await open(satir, '/genel.html', 'dark');
  for (const w of ['çatının', 'komşular']) await save(satir, page, '#kis', w);
  await save(satir, page, '#kis', 'hasat', false);
  const panel = await satir.panel(page, PANEL);
  await expect(panel.locator('.row')).toHaveCount(3);
  await compose(page, panel, '5-turkce', '#4C3B31');
});

test('small promo tile', async ({ context }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 440, height: 280 });
  const logo = readFileSync(new URL('../../public/icon/128.png', import.meta.url)).toString('base64');
  const font = (name: string) => `url(data:font/woff2;base64,${readFileSync(new URL(`../../src/ui/font/${name}.woff2`, import.meta.url)).toString('base64')})`;
  await page.setContent(`<style>@font-face{font-family:T;font-weight:200 800;src:${font('latin')}}@font-face{font-family:T;font-weight:200 800;src:${font('latin-ext')};unicode-range:U+100-24F}
    body{margin:0;width:440px;height:280px;background:#fff;color:#332117;font-family:T,sans-serif;display:flex;flex-direction:column;justify-content:center;padding-left:40px;box-sizing:border-box}
    h1{margin:0 0 22px;font-size:60px;line-height:1;letter-spacing:-.015em}small{display:block;font-size:28px;font-weight:600;letter-spacing:0;color:#764329}
    p{margin:0;font-size:25px;line-height:1.5}b{text-decoration:underline 3px #764329;text-underline-offset:5px}</style>
    <h1><img alt="" width="82" height="82" style="float:left;margin:4px 16px 0 0" src="data:image/png;base64,${logo}">Satır<small>line</small></h1><p>Okurken <b>kelimeyi</b> tanı,<br>defterine al, hatırla.</p>`);
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(out!, { recursive: true });
  await page.screenshot({ path: `${out}/tanitim-440x280.png` });
});
