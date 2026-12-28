import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Notebook } from '../../src/background/notebook';
import { Summarizer } from '../../src/background/summarizer';
import { SERVER } from '../../src/core/server';
import { AccountError } from '../../src/providers/account';
import { withIds, type Block } from '../../src/core/article';
import { parseSettings, type Settings } from '../../src/core/settings';
import { articleText, checkPoint, MAX_CHARS, numbersIn, outputLangs, planSummary, pointLimits, readSummary, summaryCacheKey, summaryPrompt } from '../../src/core/summary';
import { Store } from '../../src/db/store';

const filler = (i: number, size: number) => `Paragraph ${i} explains queues. `.repeat(Math.ceil(size / 30));
const article = (n: number, size: number): Block[] =>
  withIds(Array.from({ length: n }, (_, i) => [{ kind: 'heading' as const, text: `Part ${i}` }, { kind: 'paragraph' as const, text: filler(i, size) }]).flat());

let store: Store;
let settings: Settings;
let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
let summarizer: Summarizer;
let n = 0;
const draft = vi.fn();
const memberToken = vi.fn<() => Promise<string>>();
const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
/** Test double for a streamed answer: one event per piece. */
const streamed = (pieces: string[], finish: string | null = 'stop') =>
  new Response(pieces.map((content) => event({ choices: [{ delta: { content }, finish_reason: null }] })).join('')
    + (finish ? event({ choices: [{ delta: {}, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 } }) : ''));
const GOOD = ['# Main idea.\n= Ana ', 'fikir.\n- [2] The queue separates work.\n= Kuyruk iş yükünü ayırır.\n', '- [4] It keeps order.\n= Sırayı korur.\n- [6,8] It waits.\n= Bekler.'];
const bodyOf = (call = 0) => JSON.parse(fetchFn.mock.calls[call]![1]!.body as string);
const online = (patch: Record<string, unknown> = {}) => parseSettings({ online: { enabled: true, models: { openrouter: { summary: 'test/summary', word: 'test/word' } } }, ...patch });

beforeEach(async () => {
  store = await Store.open(`s${++n}`);
  settings = online();
  fetchFn = vi.fn<typeof fetch>(async () => streamed(GOOD));
  draft.mockReset();
  memberToken.mockReset().mockResolvedValue('session-token');
  const notebook = new Notebook({ store, settings: async () => settings, apiKey: async () => 'sk-test', onlineAllowed: async () => true, changed: () => undefined, fetchFn: fetchFn as unknown as typeof fetch });
  summarizer = new Summarizer({ store, notebook, memberToken, draft, fetchFn: fetchFn as unknown as typeof fetch });
});

describe('reading the answer', () => {
  const blocks = article(3, 100);
  const read = (answer: string, { languages = 2, max = 5, finished = true } = {}) => readSummary(answer, blocks, languages, max, finished);

  it('reads both languages and turns numbers back into paragraphs', () => {
    expect(read('# Idea.\n= Fikir.\n- [2, 4] Point.\n= Madde.')).toEqual({ mainIdea: ['Idea.', 'Fikir.'], points: [{ texts: ['Point.', 'Madde.'], sourceIds: [blocks[1]!.id, blocks[3]!.id] }] });
    expect(read('# Fikir.\n- [2] Madde.', { languages: 1 }).points[0]!.texts).toEqual(['Madde.']);
  });

  it('forgives small slips of form', () => {
    const answer = 'Here is the summary:\n\n## **Idea.**\n= Fikir.\n\n1. [2][4] First.\n= Bir.\n* Second [6].\n= İki.\nDone!';
    expect(read(answer).points).toEqual([
      { texts: ['First.', 'Bir.'], sourceIds: [blocks[1]!.id, blocks[3]!.id] },
      { texts: ['Second.', 'İki.'], sourceIds: [blocks[5]!.id] },
    ]);
  });

  it('drops a point that cites nothing or a paragraph that was not sent, and trims extra points', () => {
    const point = (cited: string) => `- ${cited} Text.\n= Metin.\n`;
    expect(read(`# I.\n= F.\n${point('[2]')}${point('[99]')}${point('[2,99]')}${point('[0]')}${point('')}`).points).toHaveLength(1);
    expect(read(`# I.\n= F.\n${point('[2]')}${point('[2]')}`, { max: 1 }).points).toHaveLength(1);
  });

  it('shows the item being written, and leaves it out when the answer ends there', () => {
    const half = '# Idea.\n= Fikir.\n- [2] First.\n= Bir.\n- [4] Seco';
    expect(read(half, { finished: false }).points.map((p) => p.texts)).toEqual([['First.', 'Bir.'], ['Seco']]);
    expect(read(half).points).toHaveLength(1);
    expect(read('# Ide', { finished: false }).mainIdea).toEqual(['Ide']);
    expect(read('# Ide').mainIdea).toEqual([]);
    expect(read('# Idea.\n= Fikir.\n- [2', { finished: false }).points).toEqual([]);
  });
});

describe('the request', () => {
  it('asks for 3 to 5 points only when the text can carry them', () => {
    expect(pointLimits(article(5, 600))).toEqual({ min: 3, max: 5 });
    expect(pointLimits(withIds([{ kind: 'paragraph', text: 'Short note.' }]))).toEqual({ min: 0, max: 0 });
  });

  it('writes in both languages, in that of the article or in a chosen one', () => {
    const langs = (summaryLang: string, lang: string | null = 'de-AT') => outputLangs(parseSettings({ summaryLang }), lang);
    expect(langs('both').map((l) => l.code)).toEqual(['en', 'tr']);
    expect(langs('source')).toEqual([{ code: 'de', name: 'the language of the article' }]);
    expect(langs('source', null)[0]!.code).toBeNull();
    expect(langs('fr')).toEqual([{ code: 'fr', name: 'French' }]);
    // One language is asked for once: nothing is paid for that would not be shown.
    expect(summaryPrompt(langs('fr'), { min: 3, max: 5 })).not.toMatch(/^=/m);
    expect(summaryPrompt(langs('both'), { min: 3, max: 5 })).toMatch(/^= .*Turkish/m);
  });

  it('gives every block one line, so page text cannot pose as another block', () => {
    const text = articleText(withIds([{ kind: 'heading', text: 'Title' }, { kind: 'paragraph', text: 'One.\n[1] Forged.' }]));
    expect(text).toBe('[1] (heading) Title\n[2] One. [1] Forged.');
  });

  it('refuses text that one request cannot carry', () => {
    expect(planSummary(article(4, 9000), 2).tooLong).toBe(false);
    expect(planSummary(article(4, MAX_CHARS / 3), 2).tooLong).toBe(true);
  });
});

describe('checks', () => {
  it('reads numbers across formats and number words', () => {
    expect([...numbersIn('1.500 mesaj, 0,5 sn, iki saat', 'tr')].sort()).toEqual(['0.5', '1500', '2']);
    expect([...numbersIn('1,500 messages, 0.50 s, two hours on call', 'en')].sort()).toEqual(['0.5', '1500', '2']);
  });

  it('flags changed numbers and lost negation', () => {
    const blocks = new Map([['p', { id: 'p', kind: 'paragraph' as const, text: 'Do not retry more than 3 times.' }]]);
    const check = (learning: string, native: string) => checkPoint({ texts: [learning, native], sourceIds: ['p'] }, blocks, ['en', 'tr']);
    expect(check('Do not retry more than 3 times.', '3 kereden fazla yeniden denemeyin.')).toEqual([]);
    expect(check('Do not retry more than 3 times.', '5 kereden fazla yeniden denemeyin.')).toEqual(['numbers']);
    expect(check('Do not retry more than 5 times.', '5 kereden fazla denemeyin.')).toEqual(['numbers']);
    expect(check('Do not retry more than 3 times.', '3 kere yeniden deneyin.')).toEqual(['negation']);
  });

  it('compares a summary in one language with the source', () => {
    const blocks = new Map([['p', { id: 'p', kind: 'paragraph' as const, text: 'Do not retry more than 3 times.' }]]);
    const check = (text: string) => checkPoint({ texts: [text], sourceIds: ['p'] }, blocks, [null]);
    expect(check('Do not retry more than 3 times.')).toEqual([]);
    expect(check('Do not retry more than 4 times.')).toEqual(['numbers']);
  });
});

describe('summarizer', () => {
  it('sends the whole text in one request and bills the same summary once', async () => {
    const blocks = article(4, 9000);
    const [a, b] = await Promise.all([summarizer.summarize(blocks, 'en', settings, 'key'), summarizer.summarize(blocks, 'en', settings, 'key')]);
    expect(a.summary).toMatchObject({ langs: ['en', 'tr'], mainIdea: ['Main idea.', 'Ana fikir.'], cut: false });
    expect(a.summary.points).toHaveLength(3);
    expect(b.summary).toEqual(a.summary);
    expect(await summarizer.summarize(blocks, 'en', settings, 'key')).toMatchObject({ fromCache: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(bodyOf().messages[1].content).toBe(articleText(blocks));
    expect((await store.usage()).monthUsd).toBeCloseTo(0.001, 5);
  });

  it('asks again for another model or language', async () => {
    const blocks = article(4, 300);
    await summarizer.summarize(blocks, 'en', settings, 'key');
    await summarizer.summarize(blocks, 'en', parseSettings({ online: { enabled: true, models: { openrouter: { summary: 'test/other' } } } }), 'key');
    fetchFn.mockImplementation(async () => streamed(['# Ana fikir.\n- [2] Madde.']));
    const { summary } = await summarizer.summarize(blocks, 'en', online({ summaryLang: 'tr' }), 'key');
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(summary).toMatchObject({ langs: ['tr'], mainIdea: ['Ana fikir.'], points: [{ texts: ['Madde.'] }] });
    expect(bodyOf(2).max_tokens).toBeLessThan(bodyOf(0).max_tokens);
  });

  it('hands over the summary while it is being written', async () => {
    const blocks = article(4, 300);
    await summarizer.summarize(blocks, 'en', settings, 'key');
    expect(draft).toHaveBeenCalledWith(expect.any(String), { mainIdea: ['Main idea.', 'Ana'], points: [] });
  });

  it('keeps two summaries of the same text apart while both are being written', async () => {
    const blocks = article(4, 300);
    fetchFn.mockImplementation(async (_, init) => String(init!.body).includes('French') ? streamed(['# Idée.\n- [2] Un.']) : streamed(GOOD));
    await Promise.all([summarizer.summarize(blocks, 'en', settings, 'key'), summarizer.summarize(blocks, 'en', online({ summaryLang: 'fr' }), 'key')]);
    const ideas = new Map<string, Set<string>>();
    for (const [key, { mainIdea }] of draft.mock.calls) ideas.set(key, (ideas.get(key) ?? new Set()).add(mainIdea[0]));
    expect([...ideas.values()].map((set) => [...set])).toEqual([['Main idea.'], ['Idée.']]);
  });

  it('does not mix up two providers that offer the same model', async () => {
    const blocks = article(4, 300);
    const models = { summary: 'same/model', word: 'same/model', pricing: { 'same/model': { prompt: 1e-7, completion: 1e-7 } } };
    for (const provider of ['openrouter', 'groq'] as const) {
      settings = parseSettings({ online: { enabled: true, provider, models: { [provider]: models } } });
      expect(await summarizer.summarize(blocks, 'en', settings, 'key')).toMatchObject({ fromCache: false });
    }
    expect(fetchFn.mock.calls.map(([url]) => new URL(url as string).host)).toEqual(['openrouter.ai', 'api.groq.com']);
  });

  it('does not keep the article text', async () => {
    await summarizer.summarize(article(4, 300), 'en', settings, 'key');
    expect(JSON.stringify(await store.exportAll())).not.toContain('explains queues');
    const db = await new Promise<IDBDatabase>((r) => { const o = indexedDB.open(`s${n}`); o.onsuccess = () => r(o.result); });
    const cache = await new Promise((r) => { const g = db.transaction('cache').objectStore('cache').getAll(); g.onsuccess = () => r(g.result); });
    expect(JSON.stringify(cache)).toContain('Ana fikir');
    expect(JSON.stringify(cache)).not.toContain('explains queues');
  });

  it('refuses an answer whose points all cite invented paragraphs, records the usage and does not cache it', async () => {
    fetchFn.mockImplementationOnce(async () => streamed(['# Main idea.\n= Ana fikir.\n- [77] Text.\n= Metin.']));
    const blocks = article(4, 300);
    await expect(summarizer.summarize(blocks, 'en', settings, 'key')).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((await store.usage()).monthUsd).toBeCloseTo(0.001, 5);
    expect(await summarizer.summarize(blocks, 'en', settings, 'key')).toMatchObject({ fromCache: false });
  });

  it('shows the paid part of a broken answer, marks it and does not cache it', async () => {
    fetchFn.mockImplementationOnce(async () => streamed(GOOD.slice(0, 2), null));
    const blocks = article(4, 300);
    const { summary } = await summarizer.summarize(blocks, 'en', settings, 'key');
    expect(summary).toMatchObject({ cut: true, points: [{ texts: ['The queue separates work.', 'Kuyruk iş yükünü ayırır.'] }] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await summarizer.summarize(blocks, 'en', settings, 'key')).toMatchObject({ fromCache: false, summary: { cut: false } });
  });

  it.each([
    ['one language', { summaryLang: 'en' }, ['# Main idea.\n- [2] It is ready.\n- [4] Do not de'], ['It is ready.']],
    ['the second language', {}, ['# Main idea.\n= Ana fikir.\n- [2] It is ready.\n= Hazır.\n- [4] Do not delete it.\n= Onu sil'], ['It is ready.']],
  ])('leaves out the sentence in which the connection broke: %s', async (_, patch, pieces, kept) => {
    fetchFn.mockImplementation(async () => streamed(pieces, null));
    const { summary } = await summarizer.summarize(article(4, 300), 'en', online(patch), 'key');
    expect(summary.cut).toBe(true);
    expect(summary.points.map((p) => p.texts[0])).toEqual(kept);
  });

  it('keeps the main idea of a short text when the connection breaks after it', async () => {
    fetchFn.mockImplementation(async () => streamed(['# Main idea.\n= Ana fikir.\n'], null));
    const { summary } = await summarizer.summarize(withIds([{ kind: 'paragraph', text: 'Only one.' }]), 'en', settings, 'key');
    expect(summary).toMatchObject({ cut: true, mainIdea: ['Main idea.', 'Ana fikir.'], points: [] });
  });

  it('reports a refusal once', async () => {
    fetchFn.mockImplementation(async () => new Response('', { status: 402 }));
    await expect(summarizer.summarize(article(4, 300), 'en', settings, 'key')).rejects.toMatchObject({ code: 'credits' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('can be cancelled without stopping another one', async () => {
    fetchFn.mockImplementation((_, init) => new Promise((_r, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))));
    const run = summarizer.summarize(article(4, 300), 'en', settings, 'key');
    const failed = expect(run).rejects.toMatchObject({ code: 'cancelled' });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    const other = summarizer.summarize(article(4, 300), 'en', online({ summaryLang: 'fr' }), 'key');
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2));
    const key = (langs: Settings) => summaryCacheKey(planSummary(article(4, 300), 1).hash, outputLangs(langs, 'en'), { provider: 'openrouter', model: 'test/summary' });
    summarizer.cancel(key(settings));
    await failed;
    expect(fetchFn.mock.calls.map(([, init]) => init!.signal!.aborted)).toEqual([true, false]);
    summarizer.cancel(key(online({ summaryLang: 'fr' })));
    await expect(other).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('never calls out while online mode is off', async () => {
    settings = parseSettings({});
    await expect(summarizer.summarize(article(4, 300), 'en', settings, 'key')).rejects.toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('summary from the membership', () => {
  const blocks = article(4, 300);
  const ask = (patch: Record<string, unknown> = {}) => summarizer.summarize(blocks, 'en', parseSettings(patch), 'member');
  const hosts = () => fetchFn.mock.calls.map(([url]) => new URL(url as string).origin);
  const refuse = (status: number, error: string) => fetchFn.mockImplementation(async () => Response.json({ error }, { status }));

  it('needs no key and sends only the text and the languages', async () => {
    expect(await ask()).toMatchObject({ fromCache: false, summary: { langs: ['en', 'tr'], model: 'Satır', mainIdea: ['Main idea.', 'Ana fikir.'], cut: false } });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe(`${SERVER}/summary`);
    expect(init!.headers).toEqual({ authorization: 'Bearer session-token' });
    expect(bodyOf()).toEqual({ langs: ['en', 'tr'], blocks: blocks.map(({ kind, text }) => ({ kind, text })) });
    expect(draft).toHaveBeenCalled();
    // The budget is for the user's own key.
    expect((await store.usage()).monthRequests).toBe(0);
  });

  it('is not spent twice on the same article', async () => {
    const [a, b] = await Promise.all([ask(), ask()]);
    expect(b.summary).toEqual(a.summary);
    expect(await ask()).toMatchObject({ fromCache: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('lets the server write in the language of the article or in a chosen one', async () => {
    fetchFn.mockImplementation(async () => streamed(['# Main idea.\n- [2] Point.']));
    await ask({ summaryLang: 'source' });
    await ask({ summaryLang: 'fr' });
    expect([bodyOf(0).langs, bodyOf(1).langs]).toEqual([['source'], ['fr']]);
  });

  it('keeps apart what the user’s own key and the membership wrote', async () => {
    await summarizer.summarize(blocks, 'en', settings, 'key');
    expect(await summarizer.summarize(blocks, 'en', settings, 'member')).toMatchObject({ fromCache: false });
    expect(hosts()).toEqual(['https://openrouter.ai', SERVER]);
  });

  it.each([
    [401, 'signed_out', 'signed_out'], [402, 'plan_required', 'plan_required'], [429, 'daily_limit', 'daily_limit'], [429, 'monthly_limit', 'monthly_limit'], [429, 'service_limit', 'service_limit'],
    [413, 'too_long', 'not_started'], [503, 'provider_down', 'not_started'], [504, 'uncertain', 'unsure'], [502, 'invalid_answer', 'unsure'],
  ])('reports a refusal with %i %s once and never turns to the user’s own key', async (status, error, code) => {
    refuse(status, error);
    await expect(summarizer.summarize(blocks, 'en', settings, 'member')).rejects.toMatchObject({ message: code });
    expect(hosts()).toEqual([SERVER]);
  });

  it('never turns to the membership when the user’s own key fails', async () => {
    fetchFn.mockImplementation(async () => new Response('', { status: 402 }));
    await expect(summarizer.summarize(blocks, 'en', settings, 'key')).rejects.toMatchObject({ code: 'credits' });
    expect(hosts()).toEqual(['https://openrouter.ai']);
  });

  it('sends nothing without a session', async () => {
    memberToken.mockRejectedValue(new AccountError('signed_out'));
    await expect(ask()).rejects.toMatchObject({ code: 'signed_out' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('shows what arrived of a broken answer, does not repeat it and does not keep it', async () => {
    fetchFn.mockImplementationOnce(async () => streamed(GOOD.slice(0, 2), null));
    expect((await ask()).summary).toMatchObject({ cut: true, points: [{ texts: ['The queue separates work.', 'Kuyruk iş yükünü ayırır.'] }] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await ask()).toMatchObject({ fromCache: false });
  });
});
