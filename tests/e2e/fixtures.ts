import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { PROVIDER_IDS, PROVIDERS } from '../../src/core/online-providers';
import { SERVER } from '../../src/core/server';

export const SITE = 'http://127.0.0.1:4173';
/** The real address, always answered by the local stand-in: see the host rules below. */
const SERVER_HOST = new URL(SERVER).host;
const BUILD = new URL('../../.output/chrome-mv3', import.meta.url).pathname;

export const PAGE_CODE = 'c'.repeat(43);

type Handler = (body: any, n: number) => { status?: number; headers?: Record<string, string>; json?: unknown; stream?: string[]; pause?: number; delay?: number; drop?: boolean };

/** Local stand-in for the sync server: signs in at once and keeps one notebook in memory. */
export class FakeAccountServer {
  readonly requests: Array<{ method: string; path: string; auth: string | undefined; body: any }> = [];
  readonly items = new Map<string, { rev: number; value: any }>();
  rev = 0;
  /** What /me says about the plan; a new account has none. */
  membership: { plan: 'sync' | 'summary' | null; summariesLeft: { today: number; month: number } | null } = { plan: null, summariesLeft: null };
  summary: Handler = () => ({ status: 402, json: { error: 'plan_required' } });
  answer(method: string, url: URL, auth: string | undefined, body: any): { status: number; json?: unknown; location?: string } {
    this.requests.push({ method, path: url.pathname, auth, body });
    switch (`${method} ${url.pathname}`) {
      case 'GET /auth/google': return { status: 302, location: `https://${url.searchParams.get('extension')}.chromiumapp.org/?code=test-code` };
      case 'POST /auth/session': return { status: 200, json: { token: 'test-session-token-0123456789' } };
      case 'GET /me': return { status: 200, json: { id: 'user-1', email: 'reader@example.com', paidUntil: this.membership.plan && 4_000_000_000_000, ...this.membership } };
      case 'POST /buy/code': return { status: 200, json: { code: PAGE_CODE } };
      case 'GET /tr': return { status: 200, json: {} };
      case 'GET /sync': {
        const after = Number(url.searchParams.get('after'));
        return { status: 200, json: { items: [...this.items].filter(([, i]) => i.rev > after).map(([key, i]) => ({ key, ...i })), cursor: String(this.rev), more: false } };
      }
      case 'POST /sync':
        this.rev++;
        for (const { key, value } of body.items) this.items.set(key, { rev: this.rev, value });
        return { status: 200, json: { saved: body.items.map((i: any) => ({ key: i.key, rev: this.rev })), conflicts: [] } };
      default: return { status: 204 };
    }
  }
}

/** Local stand-in for openrouter.ai and the other AI providers. Replies are test data, never recorded from a real service. */
export class FakeOpenRouter {
  readonly requests: Array<{ host: string; path: string; auth: string | undefined; body: any }> = [];
  handler: Handler = () => ({ status: 500 });
  readonly account = new FakeAccountServer();
  constructor(readonly server: Server) {}
  get chats() {
    return this.requests.filter((r) => r.path.endsWith('/chat/completions'));
  }
}

export const chatReply = (value: unknown, usage = { prompt_tokens: 100, completion_tokens: 50, cost: 0.0002 }) => ({
  json: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(value) } }], usage },
});

export const lookupReply = (body: any, patch: Record<string, unknown> = {}) => {
  const asked = JSON.parse(body.messages[1].content);
  return chatReply({
    surface: asked.selection, lemma: asked.selection, sourceLang: asked.sourceLang, targetLang: asked.targetLang, translation: 'TEST KARŞILIĞI',
    definitions: asked.definitionLangs.map((lang: string) => ({ lang, text: `Test definition (${lang}).` })), partOfSpeech: 'adjective', domain: null,
    contextNote: asked.sentence ? 'Test bağlam notu.' : null, alternatives: [], ambiguous: false, ...patch,
  });
};

/** The same test answer in Anthropic's Messages format. */
export const claudeLookupReply = (body: any) => ({
  json: { content: [{ type: 'text', text: lookupReply({ messages: [null, body.messages[0]] }).json.choices[0]!.message.content }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 50 } },
});

/** A streamed chat answer in the given pieces, with a pause between them. */
export const streamReply = (pieces: string[], pause = 0, usage = { prompt_tokens: 100, completion_tokens: 50, cost: 0.0002 }) => ({
  stream: [...pieces.map((content) => ({ choices: [{ delta: { content }, finish_reason: null }] })), { choices: [{ delta: {}, finish_reason: 'stop' }], usage }].map((x) => `data: ${JSON.stringify(x)}\n\n`),
  pause,
});

/** Local fake answer: cites the first paragraphs that were sent. Test data, not a model answer. */
export const summaryReply = (body: any, cite?: number[]) => {
  const blocks: string[] = body.messages[1].content.split('\n');
  const ids = cite ?? blocks.flatMap((line, i) => (line.includes('] (heading) ') ? [] : [i + 1]));
  return streamReply([
    '# A queue smooths sudden load.\n= Kuyruk, ani yükü yumuşatır.\n',
    `- [${ids[2] ?? ids[0]}] Consumers retry a failed message 3 times.\n= Tüketiciler hatalı mesajı 3 kez yeniden dener.\n`,
    `- [${ids[1] ?? ids[0]}] At most 500 messages are processed per second.\n= Saniyede en fazla 500 mesaj işlenir.\n`,
    `- [${ids[3] ?? ids[0]}] The rules kept the queue below 1,800 messages.\n= Kurallar kuyruğu 1.500 mesajın altında tuttu.\n`,
  ]);
};

export interface CardInfo {
  text: string;
  rect: { x: number; y: number; width: number; height: number };
  controls: Array<{ text: string; name: string; x: number; y: number }>;
}

export class Satir {
  constructor(readonly context: BrowserContext, readonly id: string, public dir: string) {}

  async worker(): Promise<Worker> {
    return this.context.serviceWorkers().at(-1) ?? this.context.waitForEvent('serviceworker');
  }

  async tabId(page: Page): Promise<number> {
    // Reached through an extension page so it also works while the worker is stopped.
    const url = page.url();
    return (await this.worker()).evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)!.id!, url);
  }

  async open(path: string): Promise<Page> {
    const page = await this.context.newPage();
    await page.goto(SITE + path);
    await this.ready(page);
    return page;
  }

  async ready(page: Page): Promise<void> {
    await expect.poll(() => this.inReader(page, () => (globalThis as any).__satir?.active === true && Boolean((globalThis as any).__satir.docKey))).toBe(true);
  }

  async panel(page: Page, size = { width: 380, height: 760 }): Promise<Page> {
    const panel = await this.context.newPage();
    await panel.setViewportSize(size);
    await panel.goto(`chrome-extension://${this.id}/sidepanel.html?tab=${await this.tabId(page)}`);
    await panel.locator('main').waitFor();
    return panel;
  }

  async options(section = 'languages'): Promise<Page> {
    const page = await this.context.newPage();
    await page.goto(`chrome-extension://${this.id}/options.html#${section}`);
    await page.locator(`section#${section}`).waitFor();
    return page;
  }

  /** Runs inside the reader's isolated world. */
  async inReader<T, A = undefined>(page: Page, func: (arg: A) => T | Promise<T>, arg?: A): Promise<T> {
    const tabId = await this.tabId(page);
    return (await this.worker()).evaluate(
      async ({ tabId, source, arg }) => {
        const [r] = await chrome.scripting.executeScript({
          target: { tabId }, args: [source, arg ?? null],
          func: (s: string, a: unknown) => {
            // Page CSP does not apply here, but eval is off; only pre-registered probes are allowed.
            const probes: Record<string, (x: any) => unknown> = {
              active: () => (globalThis as any).__satir?.active === true && Boolean((globalThis as any).__satir.docKey),
              stats: () => (globalThis as any).__satir?.stats() ?? null,
              metrics: () => (globalThis as any).__satir?.metrics ?? [],
              stillReading: () => chrome.runtime.sendMessage({ type: 'still-reading' }),
              clearMetrics: () => { (globalThis as any).__satir.metrics.length = 0; },
              card: () => {
                const host = document.querySelector('satir-card') as HTMLElement | null;
                const root = host && (chrome as any).dom.openOrClosedShadowRoot(host);
                const box = root?.querySelector('.box') as HTMLElement | null;
                if (!box) return null;
                const r = box.getBoundingClientRect();
                return {
                  text: box.innerText, rect: { x: r.x, y: r.y, width: r.width, height: r.height },
                  controls: [...box.querySelectorAll('button,input,summary,select')].map((b) => {
                    const c = b.getBoundingClientRect();
                    return { text: (b as HTMLElement).innerText ?? '', name: b.getAttribute('aria-label') ?? '', x: c.x + c.width / 2, y: c.y + c.height / 2 };
                  }),
                };
              },
              scrollCard: () => {
                const root = (chrome as any).dom.openOrClosedShadowRoot(document.querySelector('satir-card'));
                const box = root.querySelector('.box');
                box.scrollTop = box.scrollHeight;
              },
              add: () => {
                const host = document.querySelector('satir-add') as HTMLElement | null;
                const b = host && (chrome as any).dom.openOrClosedShadowRoot(host).querySelector('button');
                if (!b) return null;
                const c = b.getBoundingClientRect();
                return { text: b.textContent, x: c.x + c.width / 2, y: c.y + c.height / 2 };
              },
              focusIn: () => {
                const host = document.querySelector('satir-card');
                return Boolean(host && (chrome as any).dom.openOrClosedShadowRoot(host).activeElement);
              },
            };
            return probes[s]!(a);
          },
        });
        return r!.result as any;
      },
      { tabId, source: probeName(func), arg },
    );
  }

  card = (page: Page) => this.inReader(page, card) as Promise<CardInfo | null>;
  cardText = async (page: Page) => (await this.card(page))?.text ?? '';

  async clickCard(page: Page, label: string): Promise<void> {
    await expect.poll(async () => (await this.card(page))?.controls.some((c) => c.text.includes(label) || c.name === label)).toBe(true);
    let info = (await this.card(page))!;
    let hit = info.controls.find((c) => c.text.includes(label) || c.name === label)!;
    if (hit.y > info.rect.y + info.rect.height - 4) {
      await this.inReader(page, scrollCard);
      info = (await this.card(page))!;
      hit = info.controls.find((c) => c.text.includes(label) || c.name === label)!;
    }
    await page.mouse.click(hit.x, hit.y);
  }

  async words(): Promise<any[]> {
    return this.db('words');
  }
  async db(store: string): Promise<any[]> {
    return (await this.worker()).evaluate((name) => new Promise<any[]>((resolve, reject) => {
      const open = indexedDB.open('satir');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const get = open.result.transaction(name).objectStore(name).getAll();
        get.onsuccess = () => { resolve(get.result); open.result.close(); };
      };
    }), store);
  }

  /** Moves reviews in time: days from now for each word, never reviewed for the rest. */
  async setDue(days: number[]): Promise<void> {
    await (await this.worker()).evaluate((offsets) => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('satir');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('words', 'readwrite');
        const words = tx.objectStore('words');
        const all = words.getAll();
        all.onsuccess = () => all.result.forEach((word, i) => {
          const day = offsets[i];
          words.put({ ...word, review: { ...word.review, reps: day === undefined ? 0 : 1, dueAt: day === undefined ? null : Date.now() + day * 86_400_000 } });
        });
        tx.oncomplete = () => { resolve(); open.result.close(); };
        tx.onerror = () => reject(tx.error);
      };
    }), days);
  }

  async setSettings(patch: Record<string, unknown>): Promise<void> {
    await (await this.worker()).evaluate(async (p) => {
      const { settings = {} } = (await chrome.storage.local.get('settings')) as any;
      const next = { ...settings, ...p };
      if ((p as any).online) next.online = { ...settings.online, ...(p as any).online };
      await chrome.storage.local.set({ settings: next });
    }, patch);
    await new Promise((r) => setTimeout(r, 150));
  }

  async useOpenRouter(models: Record<string, unknown> = {}): Promise<void> {
    await (await this.worker()).evaluate(() => chrome.storage.session.set({ 'apiKey:openrouter': 'sk-or-test' }));
    await this.setSettings({ online: { enabled: true, sendSentence: true, models: { openrouter: { word: 'test/word', summary: 'test/summary', ...models } } } });
  }

  /** Ends the worker the way Chrome does, without reloading the extension. Needs an extension page. */
  async stopWorker(page: Page): Promise<void> {
    await (await this.worker()).evaluate(() => { (globalThis as any).__stoppedByTest = true; });
    const cdp: any = await this.context.newCDPSession(page);
    const stopped = new Promise<void>((resolve) => cdp.on('ServiceWorker.workerVersionUpdated', (e: any) => {
      if (e.versions.some((v: any) => v.runningStatus === 'stopped')) resolve();
    }));
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await stopped;
    await page.evaluate(() => chrome.runtime.sendMessage({ type: 'cancel', encounterId: 'none' }));
    await expect.poll(async () => (await this.worker()).evaluate(() => (globalThis as any).__stoppedByTest ?? false).catch(() => true)).toBe(false);
  }
}

// Named probes: function identity is mapped to a name, because code cannot be passed into an isolated world.
export const stats = () => null as any;
export const metrics = () => null as any;
export const clearMetrics = () => null as any;
export const stillReading = () => null as any;
export const card = () => null as any;
export const scrollCard = () => null as any;
export const add = () => null as any;
export const focusIn = () => null as any;
const names = new Map<unknown, string>([[stats, 'stats'], [metrics, 'metrics'], [clearMetrics, 'clearMetrics'], [card, 'card'], [stillReading, 'stillReading'], [scrollCard, 'scrollCard'], [add, 'add'], [focusIn, 'focusIn']]);
const probeName = (f: unknown) => names.get(f) ?? 'active';

/** Screen position of the nth occurrence of a word inside an element. */
export async function pointOf(page: Page, selector: string, word: string, nth = 0): Promise<{ x: number; y: number }> {
  return page.locator(selector).first().evaluate((el, { word, nth }) => {
    el.scrollIntoView({ block: 'center' });
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = nth;
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      for (let i = n.data.indexOf(word); i !== -1; i = n.data.indexOf(word, i + 1)) {
        if (left-- > 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + word.length);
        const b = r.getClientRects()[0]!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
    }
    throw new Error(`"${word}" not found`);
  }, { word, nth });
}

export async function doubleClick(page: Page, selector: string, word: string, nth = 0): Promise<void> {
  await page.bringToFront();
  const p = await pointOf(page, selector, word, nth);
  await page.mouse.dblclick(p.x, p.y);
}

export async function dragSelect(page: Page, selector: string, from: string, to: string): Promise<void> {
  await page.bringToFront();
  const box = async (w: string, edge: 'start' | 'end') => page.locator(selector).first().evaluate((el, { w, edge }) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const i = n.data.indexOf(w);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + w.length);
      const b = r.getBoundingClientRect();
      return { x: edge === 'start' ? b.left + 1 : b.right - 1, y: b.y + b.height / 2 };
    }
    throw new Error(w);
  }, { w, edge });
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  const a = await box(from, 'start');
  const b = await box(to, 'end');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, b.y, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Sites the test build may read without a prompt; Chrome's permission dialog cannot be automated. */
interface Options {
  hostPermissions: string[];
}

export const test = base.extend<Options & { openrouter: FakeOpenRouter; satir: Satir }>({
  hostPermissions: [[`${SITE.replace(/:\d+$/, '')}/*`, 'https://openrouter.ai/*', 'https://api.anthropic.com/*', `${SERVER}/*`], { option: true }],
  openrouter: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'satir-cert-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=openrouter.ai', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
    const server = createServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) });
    const fake = new FakeOpenRouter(server);
    server.on('request', (req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
        const { account } = fake;
        const memberSummary = req.headers.host === SERVER_HOST && req.url === '/summary';
        if (req.headers.host === SERVER_HOST && !memberSummary) {
          const { status, json, location } = account.answer(req.method!, new URL(req.url!, SERVER), req.headers.authorization, body);
          return void res.writeHead(status, { 'content-type': 'application/json', ...(location && { location }) }).end(json === undefined ? undefined : JSON.stringify(json));
        }
        if (memberSummary) account.requests.push({ method: req.method!, path: req.url!, auth: req.headers.authorization, body });
        else fake.requests.push({ host: req.headers.host!, path: req.url!, auth: req.headers.authorization ?? (req.headers['x-api-key'] as string | undefined), body });
        const reply = memberSummary ? account.summary(body, account.requests.length) : fake.handler(body, fake.requests.length);
        setTimeout(async () => {
          if (reply.stream) {
            res.writeHead(200, { 'content-type': 'text/event-stream', ...cors });
            for (const [i, piece] of reply.stream.entries()) {
              if (i) await new Promise((r) => setTimeout(r, reply.pause ?? 0));
              res.write(piece);
            }
            // With `drop` the connection breaks instead of ending.
            return reply.drop ? setTimeout(() => req.socket.destroy(), 100) : res.end();
          }
          if (reply.drop) return req.socket.destroy();
          res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...cors, ...reply.headers }).end(JSON.stringify(reply.json ?? {}));
        }, reply.delay ?? 0);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    await use(fake);
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  },
  satir: async ({ openrouter, hostPermissions }, use) => {
    if (!existsSync(BUILD)) throw new Error('Run "npm run build" first.');
    const dir = mkdtempSync(join(tmpdir(), 'satir-e2e-'));
    const extension = join(dir, 'extension');
    cpSync(BUILD, extension, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
    if (hostPermissions.length) {
      manifest.host_permissions = hostPermissions;
      manifest.permissions.push('identity');
    }
    writeFileSync(join(extension, 'manifest.json'), JSON.stringify(manifest));
    const port = (openrouter.server.address() as AddressInfo).port;
    const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
      channel: 'chromium', viewport: { width: 1000, height: 720 }, locale: 'tr-TR',
      args: [
        `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--no-proxy-server', '--enable-unsafe-extension-debugging', '--ignore-certificate-errors',
        `--host-resolver-rules=${[...PROVIDER_IDS.map((id) => new URL(PROVIDERS[id].origin).host), SERVER_HOST].map((host) => `MAP ${host} 127.0.0.1:${port}`).join(', ')}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`,
      ],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const satir = new Satir(context, new URL(worker.url()).host, dir);
    if (hostPermissions.some((h) => h.includes('127.0.0.1'))) {
      await expect.poll(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(1);
    }
    await use(satir);
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  },
});
export { expect };
