import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Notebook } from '../../src/background/notebook';
import { Summarizer } from '../../src/background/summarizer';
import { withIds, type Block } from '../../src/core/article';
import { parseSettings, type Settings } from '../../src/core/settings';
import { checkPoint, numbersIn, planSummary, pointLimits, validateSummary } from '../../src/core/summary';
import { Store } from '../../src/db/store';

const filler = (i: number, size: number) => `Paragraph ${i} explains queues. `.repeat(Math.ceil(size / 30));
const article = (n: number, size: number): Block[] =>
  withIds(Array.from({ length: n }, (_, i) => [{ kind: 'heading' as const, text: `Part ${i}` }, { kind: 'paragraph' as const, text: filler(i, size) }]).flat());

let store: Store;
let settings: Settings;
let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
let summarizer: Summarizer;
let n = 0;
const progress = vi.fn();
const answer = (value: unknown) => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 } });
const point = (id: string, text = 'Kuyruk iş yükünü ayırır.') => ({ native: text, learning: 'The queue separates work.', sourceIds: [id] });
const summaryOf = (points: unknown[]) => ({ mainIdea: { native: 'Ana fikir.', learning: 'Main idea.' }, points });
const userOf = (init?: RequestInit) => JSON.parse(JSON.parse(init!.body as string).messages[1].content);
/** Test double: cites the first paragraphs it was given. */
const good = async (_: unknown, init?: RequestInit) => {
  const user = userOf(init);
  const ids: string[] = user.blocks ? user.blocks.filter((b: Block) => b.kind !== 'heading').map((b: Block) => b.id) : user.sections.flatMap((s: any) => s.points.flatMap((p: any) => p.sourceIds));
  return answer(summaryOf(ids.slice(0, 3).map((id) => point(id))));
};

beforeEach(async () => {
  store = await Store.open(`s${++n}`);
  settings = parseSettings({ online: { enabled: true, models: { openrouter: { summary: 'test/summary', word: 'test/word' } } } });
  fetchFn = vi.fn<typeof fetch>(good);
  progress.mockReset();
  const notebook = new Notebook({ store, settings: async () => settings, apiKey: async () => 'sk-test', onlineAllowed: async () => true, changed: () => undefined, fetchFn: fetchFn as unknown as typeof fetch });
  summarizer = new Summarizer({ store, notebook, progress, fetchFn: fetchFn as unknown as typeof fetch });
});

describe('summary answers', () => {
  const ids = new Set(['p-1']);
  const limits = { min: 0, max: 5 };
  it('rejects ids that were not sent and extra fields, trims extra points', () => {
    expect(validateSummary(summaryOf([point('p-1')]), ids, limits)).not.toBeNull();
    expect(validateSummary(summaryOf([point('p-1'), point('p-9')]), ids, limits)).toBeNull();
    expect(validateSummary({ ...summaryOf([]), extra: 1 }, ids, limits)).toBeNull();
    expect(validateSummary(summaryOf([point('p-1'), point('p-1')]), ids, { min: 0, max: 1 })!.points).toHaveLength(1);
    expect(validateSummary(summaryOf([point('p-1'), point('p-9')]), ids, { min: 0, max: 1 })).toBeNull();
    expect(validateSummary(summaryOf([]), ids, { min: 3, max: 5 })).toBeNull();
    expect(validateSummary(summaryOf([{ ...point('p-1'), sourceIds: [] }]), ids, limits)).toBeNull();
  });

  it('asks for 3 to 5 points only when the text can carry them', () => {
    expect(pointLimits(article(5, 600))).toEqual({ min: 3, max: 5 });
    expect(pointLimits(withIds([{ kind: 'paragraph', text: 'Short note.' }]))).toEqual({ min: 0, max: 0 });
  });

  it('reads numbers across formats and number words', () => {
    expect([...numbersIn('1.500 mesaj, 0,5 sn, iki saat', 'tr')].sort()).toEqual(['0.5', '1500', '2']);
    expect([...numbersIn('1,500 messages, 0.50 s, two hours on call', 'en')].sort()).toEqual(['0.5', '1500', '2']);
  });

  it('flags changed numbers and lost negation', () => {
    const blocks = new Map([['p', { id: 'p', kind: 'paragraph' as const, text: 'Do not retry more than 3 times.' }]]);
    const check = (native: string, learning: string) => checkPoint({ native, learning, sourceIds: ['p'] }, blocks, 'tr', 'en');
    expect(check('3 kereden fazla yeniden denemeyin.', 'Do not retry more than 3 times.')).toEqual([]);
    expect(check('5 kereden fazla yeniden denemeyin.', 'Do not retry more than 3 times.')).toEqual(['numbers']);
    expect(check('5 kereden fazla denemeyin.', 'Do not retry more than 5 times.')).toEqual(['numbers']);
    expect(check('3 kere yeniden deneyin.', 'Do not retry more than 3 times.')).toEqual(['negation']);
  });
});

describe('summarizer', () => {
  it('sends only blocks and bills the same summary once', async () => {
    const blocks = article(4, 300);
    const [a, b] = await Promise.all([summarizer.summarize(blocks, settings), summarizer.summarize(blocks, settings)]);
    expect(a.summary.points).toHaveLength(3);
    expect(b.summary).toEqual(a.summary);
    expect(await summarizer.summarize(blocks, settings)).toMatchObject({ fromCache: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(Object.keys(userOf(fetchFn.mock.calls[0]![1])).sort()).toEqual(['blocks', 'learningLang', 'nativeLang']);
    settings = parseSettings({ online: { enabled: true, models: { openrouter: { summary: 'test/other' } } } });
    await summarizer.summarize(blocks, settings);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('does not mix up two providers that offer the same model', async () => {
    const blocks = article(4, 300);
    const models = { summary: 'same/model', word: 'same/model', pricing: { 'same/model': { prompt: 1e-7, completion: 1e-7 } } };
    for (const provider of ['openrouter', 'groq'] as const) {
      settings = parseSettings({ online: { enabled: true, provider, models: { [provider]: models } } });
      expect(await summarizer.summarize(blocks, settings)).toMatchObject({ fromCache: false });
    }
    expect(fetchFn.mock.calls.map(([url]) => new URL(url as string).host)).toEqual(['openrouter.ai', 'api.groq.com']);
  });

  it('does not keep the article text', async () => {
    await summarizer.summarize(article(4, 300), settings);
    expect(JSON.stringify(await store.exportAll())).not.toContain('explains queues');
    const db = await new Promise<IDBDatabase>((r) => { const o = indexedDB.open(`s${n}`); o.onsuccess = () => r(o.result); });
    const cache = await new Promise((r) => { const g = db.transaction('cache').objectStore('cache').getAll(); g.onsuccess = () => r(g.result); });
    expect(JSON.stringify(cache)).toContain('Ana fikir');
    expect(JSON.stringify(cache)).not.toContain('explains queues');
  });

  it('refuses an answer with an invented id, records the usage and does not cache it', async () => {
    fetchFn.mockResolvedValueOnce(answer(summaryOf([point('p-x'), point('p-y'), point('p-z')])));
    const blocks = article(4, 300);
    await expect(summarizer.summarize(blocks, settings)).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((await store.usage()).monthUsd).toBeCloseTo(0.001, 5);
    expect(await summarizer.summarize(blocks, settings)).toMatchObject({ fromCache: false });
  });

  it('splits long text, merges the evidence and reports progress', async () => {
    const blocks = article(4, 9000);
    const plan = planSummary(blocks);
    expect(plan.sections).toHaveLength(4);
    const { summary } = await summarizer.summarize(blocks, settings);
    expect(fetchFn).toHaveBeenCalledTimes(plan.requests);
    expect(summary.partial).toBeNull();
    expect(progress).toHaveBeenLastCalledWith(5, 5);
    const ids = new Set(blocks.map((b) => b.id));
    expect(summary.points.every((p) => p.sourceIds.every((id) => ids.has(id)))).toBe(true);
  });

  it('marks a partial result and pays only for the missing section next time', async () => {
    const blocks = article(4, 9000);
    fetchFn.mockImplementationOnce(good).mockImplementationOnce(async () => new Response('', { status: 500 }));
    const first = await summarizer.summarize(blocks, settings);
    expect(first.summary.partial).toMatchObject({ failed: 1, total: 4 });
    fetchFn.mockClear();
    const second = await summarizer.summarize(blocks, settings);
    expect(second.summary.partial).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('stops at once when credits run out', async () => {
    fetchFn.mockImplementation(async () => new Response('', { status: 402 }));
    await expect(summarizer.summarize(article(4, 9000), settings)).rejects.toMatchObject({ code: 'credits' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('can be cancelled', async () => {
    fetchFn.mockImplementation((_, init) => new Promise((_r, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))));
    const run = summarizer.summarize(article(4, 300), settings);
    const failed = expect(run).rejects.toMatchObject({ code: 'cancelled' });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    summarizer.cancel();
    await failed;
  });

  it('never calls out while online mode is off', async () => {
    settings = parseSettings({});
    await expect(summarizer.summarize(article(4, 300), settings)).rejects.toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
