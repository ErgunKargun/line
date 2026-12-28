import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { savedCard } from '../../src/cards/card';
import { Notebook } from '../../src/background/notebook';
import type { SelectionInput } from '../../src/core/types';
import { parseBackup } from '../../src/core/backup';
import { toCsv } from '../../src/core/csv';
import { filterEntries, NO_FILTERS } from '../../src/core/filter';
import { parseSettings, type Settings } from '../../src/core/settings';
import { DAY } from '../../src/core/srs';
import { Store } from '../../src/db/store';
import { setShardLoader } from '../../src/providers/shards';

let store: Store;
let notebook: Notebook;
let settings: Settings;
let clock: number;
let dbName: string;
let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
let n = 0;

const RETRY = 'Adding jitter spreads retries over time.';
const CALL = 'High network jitter made the call sound choppy.';
const pick = (surface: string, sentence: string, extra: Partial<SelectionInput> = {}): SelectionInput => ({
  surface, sentence, quote: { prefix: sentence.slice(0, sentence.indexOf(surface)), exact: surface, suffix: sentence.slice(sentence.indexOf(surface) + surface.length) },
  declaredLang: 'en', detectedLang: null, url: 'https://blog.test/a', title: 'A', ...extra,
});
const asked = (call: number) => {
  const body = JSON.parse(fetchFn.mock.calls[call]![1]!.body as string);
  return { body, user: JSON.parse(body.messages[1].content) };
};
const reply = (patch: Record<string, unknown> = {}, langs = ['en']) => (_: unknown, init?: RequestInit) => {
  const user = JSON.parse(JSON.parse(init!.body as string).messages[1].content);
  const content = JSON.stringify({
    surface: user.selection, lemma: user.selection, sourceLang: user.sourceLang, targetLang: user.targetLang, translation: 'ayrıntılı',
    definitions: langs.map((lang) => ({ lang, text: `Definition ${lang}.` })), partOfSpeech: 'adjective', domain: null, contextNote: 'Not.', alternatives: [{ translation: 'titiz', cue: 'kişi için' }], ambiguous: false, ...patch,
  });
  return Promise.resolve(Response.json({ choices: [{ finish_reason: 'stop', message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 } }));
};
const settle = () => vi.waitFor(async () => expect((await store.all()).flatMap((e) => e.encounters).every((e) => !['sent', 'pending'].includes(e.enrichment.state))).toBe(true));
const make = () => new Notebook({ store, settings: async () => settings, apiKey: async () => 'sk-test', onlineAllowed: async () => true, changed: () => undefined, fetchFn: fetchFn as unknown as typeof fetch });

beforeEach(async () => {
  setShardLoader(async (path) => JSON.parse(await readFile(new URL(`../../public/${path}`, import.meta.url), 'utf8')));
  clock = Date.UTC(2026, 0, 1);
  dbName = `t${++n}`;
  store = await Store.open(dbName, () => clock);
  settings = parseSettings({});
  fetchFn = vi.fn<typeof fetch>();
  notebook = make();
});
afterEach(() => store.close());

const goOnline = (patch: Partial<Settings['online']> = {}) => {
  settings = parseSettings({ online: { enabled: true, sendSentence: true, models: { openrouter: { word: 'test/word' } }, ...patch } });
};

describe('saving', () => {
  it('keeps one word for ten rapid selections and counts each', async () => {
    await Promise.all(Array.from({ length: 10 }, () => notebook.save(pick('jitter', RETRY))));
    const all = await store.all();
    expect(all).toHaveLength(1);
    expect(all[0]!.encounters).toHaveLength(1);
    expect(all[0]!.encounters[0]!.selectionCount).toBe(10);
  });

  it('stores two contexts with two meanings under one word', async () => {
    await notebook.save(pick('jitter', RETRY));
    const card = await notebook.save(pick('jitter', CALL, { url: 'https://other.test/b' }));
    expect(card.translation?.text).toBe('paket gecikmesindeki değişkenlik');
    expect(card.senseStatus).toBe('matched');
    expect(card.options.map((o) => o.origin)).toContain('notebook');
    const [entry] = await store.all();
    expect(entry!.encounters).toHaveLength(2);
    expect(new Set(entry!.encounters.map((e) => e.senseId)).size).toBe(2);
  });

  it('does not present an old meaning as certain in a new context, and lets the user choose', async () => {
    await notebook.save(pick('jitter', RETRY));
    const card = await notebook.save(pick('jitter', 'We measured jitter again.', { url: 'https://other.test/c' }));
    expect(card.senseStatus).toBe('ambiguous');
    expect(card.fromOtherContext).toBe(true);
    expect(card.contextNote).toBeNull();
    const network = card.options.find((o) => o.translation === 'paket gecikmesindeki değişkenlik')!;
    await notebook.choose(card.encounterId!, network.ref);
    const chosen = (await notebook.card(card.encounterId!))!;
    expect(chosen).toMatchObject({ senseStatus: 'chosen', fromOtherContext: false });
    expect(chosen.translation!.text).toBe(network.translation);
    // The first article keeps its own meaning.
    const first = (await store.all())[0]!.encounters.find((e) => e.docKey === 'https://blog.test/a')!;
    expect((await notebook.card(first.id))!.translation!.text).toContain('Yeniden deneme');
  });

  it('reads Turkish into the language being learned', async () => {
    const card = await notebook.save(pick('kuyrukta', 'İstekler kuyrukta bekliyor.', { declaredLang: 'tr' }));
    expect(card).toMatchObject({ sourceLang: 'tr', targetLang: 'en', lemma: 'kuyruk', surfaceTranslation: 'in the queue' });
    expect(card.translation!.text).toBe('queue');
    expect(card.learningDefinition!.text).toBe('A structure that holds requests until they can be processed.');
    expect(card.sourceExplanation!.lang).toBe('tr');
  });

  it('gives an English definition from WordNet and says the translation is missing', async () => {
    const card = await notebook.save(pick('perspicuous', 'The author gives a perspicuous explanation.'));
    expect(card.translation).toBeNull();
    expect(card.learningDefinition).toMatchObject({ lang: 'en', source: 'wordnet' });
    expect(card.enrichment.state).toBe('partial');
  });

  it('refiles a selection when the direction is corrected', async () => {
    const card = await notebook.save(pick('servis', 'Bu servis yavaş.', { declaredLang: 'tr' }));
    await store.updateWord(card.wordId!, { note: 'notum' });
    const moved = (await notebook.redirect(card.encounterId!, { sourceLang: 'en', targetLang: 'tr' }, null))!;
    expect(moved).toMatchObject({ sourceLang: 'en', targetLang: 'tr', selectionCount: 1 });
    const all = await store.all();
    expect(all).toHaveLength(1);
    expect(all[0]!.word.note).toBe('notum');
  });

  it('keeps no sentence when storing is off', async () => {
    settings = parseSettings({ storeSentences: false });
    const card = await notebook.save(pick('jitter', RETRY));
    expect(card.example).toBe(RETRY); // still visible in this visit
    expect(JSON.stringify(await store.exportAll())).not.toContain('spreads');
  });

  it('definition only when source and target are the same', async () => {
    const card = await notebook.save(pick('thorough', 'A thorough look.', { direction: { sourceLang: 'en', targetLang: 'en' } }));
    expect(card.translation).toBeNull();
    expect(card.enrichment.state).toBe('done');
  });
});

describe('remote lookup', () => {
  it('is never called unless enabled, nor for a glossary match', async () => {
    await notebook.save(pick('thorough', 'A thorough look.'));
    goOnline();
    await notebook.save(pick('jitter', RETRY));
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends one request for repeated and simultaneous selections, then uses the cache', async () => {
    goOnline();
    fetchFn.mockImplementation(reply());
    await Promise.all(Array.from({ length: 10 }, () => notebook.save(pick('thorough', 'A thorough look.'))));
    await settle();
    await notebook.save(pick('thorough', 'A thorough look.', { url: 'https://other.test/z' }));
    await settle();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [entry] = await store.all();
    expect(entry!.encounters.map((e) => e.selectionCount).sort()).toEqual([1, 10]);
    expect(savedCard(entry!, entry!.encounters[0]!, settings).translation).toEqual({ text: 'ayrıntılı', source: 'openrouter' });
  });

  it('sends only the selection, language codes and the allowed sentence', async () => {
    goOnline();
    fetchFn.mockImplementation(reply());
    await notebook.save(pick('thorough', 'A thorough look.', { title: 'Secret title', url: 'https://blog.test/a?id=9' }));
    await settle();
    const { body, user } = asked(0);
    expect(user).toEqual({ selection: 'thorough', sourceLang: 'en', targetLang: 'tr', nativeLang: 'tr', learningLang: 'en', definitionLangs: ['en'], sentence: 'A thorough look.' });
    expect(body.response_format.type).toBe('json_schema');
    expect(body.provider).toEqual({ require_parameters: true, data_collection: 'deny' });
    expect(JSON.stringify(body)).not.toMatch(/blog\.test|Secret title/);
    goOnline({ sendSentence: false });
    await notebook.save(pick('reluctant', 'A reluctant scheduler.'));
    await settle();
    expect(asked(1).user).not.toHaveProperty('sentence');
  });

  it('never revives a deleted word or caches its late answer', async () => {
    goOnline();
    let release!: () => void;
    fetchFn.mockImplementation(async (u, i) => { await new Promise<void>((r) => (release = r)); return reply()(u, i); });
    const card = await notebook.save(pick('thorough', 'A thorough look.'));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const undoId = await store.remove(card.wordId!);
    release();
    await new Promise((r) => setTimeout(r, 30));
    expect(await store.all()).toHaveLength(0);
    // Bringing it back must not send a second request by itself.
    await store.restore(undoId!);
    await notebook.recover();
    expect((await store.all())[0]!.encounters[0]!.enrichment).toMatchObject({ state: 'uncertain' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('after a restart resumes unsent work but not a request that may have been billed', async () => {
    goOnline();
    fetchFn.mockImplementation(() => new Promise(() => undefined));
    const sent = await notebook.save(pick('thorough', 'A thorough look.'));
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    const base = { sourceLang: 'en', targetLang: 'tr', docKey: 'https://blog.test/a', docTitle: 'A', host: 'blog.test', quote: null };
    const waiting = await store.capture({ ...base, normalized: 'reluctant', surface: 'reluctant', lemma: 'reluctant', contextKey: 'k', sentence: 'A reluctant scheduler.' });
    store.close();
    store = await Store.open(dbName, () => clock);
    notebook = make();
    fetchFn.mockImplementation(reply());
    await notebook.recover();
    await settle();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(asked(1).user.selection).toBe('reluctant');
    expect((await notebook.card(sent.encounterId!))!.enrichment).toEqual({ state: 'uncertain', error: 'interrupted' });
    expect((await notebook.card(waiting.encounter.id))!.enrichment.state).toBe('done');
    await notebook.retry(sent.encounterId!, null);
    await settle();
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it.each([
    // A refused request is offered again without the settings the model may not know; nothing else is.
    [401, 'unauthorized', 'failed', 1], [402, 'credits', 'failed', 1], [404, 'no_endpoint', 'failed', 3], [429, 'rate_limited', 'failed', 1], [502, 'provider_down', 'uncertain', 1],
  ] as const)('HTTP %i becomes %s and keeps the record', async (status, error, state, requests) => {
    goOnline();
    fetchFn.mockImplementation(async () => new Response('{}', { status }));
    const card = await notebook.save(pick('thorough', 'A thorough look.'));
    await settle();
    const after = (await notebook.card(card.encounterId!))!;
    expect(after.enrichment).toEqual({ state, error });
    expect(after.learningDefinition?.source).toBe('wordnet');
    await notebook.save(pick('thorough', 'A thorough look.'));
    expect(fetchFn).toHaveBeenCalledTimes(requests);
  });

  it.each([
    ['wrong language', { targetLang: 'de' }], ['extra field', { id: 'x1' }], ['empty answer', { translation: null, definitions: [] }], ['wrong type', { ambiguous: 'no' }],
  ])('rejects an answer with %s but records its cost', async (_, patch) => {
    goOnline();
    fetchFn.mockImplementation(reply(patch));
    const card = await notebook.save(pick('thorough', 'A thorough look.'));
    await settle();
    expect((await notebook.card(card.encounterId!))!.enrichment.error).toBe('invalid_schema');
    expect((await store.usage()).monthUsd).toBeCloseTo(0.001);
  });

  it('stops at the budget and the daily limit', async () => {
    goOnline({ monthlyBudgetUsd: 0.001 });
    fetchFn.mockImplementation(reply());
    await notebook.save(pick('thorough', 'A thorough look.'));
    await settle();
    const blocked = await notebook.save(pick('reluctant', 'A reluctant scheduler.'));
    await settle();
    expect((await notebook.card(blocked.encounterId!))!.enrichment.error).toBe('budget');
    goOnline({ dailyRequests: 1 });
    await notebook.retry(blocked.encounterId!, null);
    await settle();
    expect((await notebook.card(blocked.encounterId!))!.enrichment.error).toBe('quota');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('asks the chosen provider, and only with a known price', async () => {
    const card = async (surface: string) => {
      const { encounterId } = await notebook.save(pick(surface, `A ${surface} look.`));
      await settle();
      return (await notebook.card(encounterId!))!.enrichment;
    };
    goOnline({ provider: 'openai', models: { openai: { word: 'unpriced', summary: '', pricing: {} } } });
    fetchFn.mockImplementation(reply());
    expect(await card('thorough')).toEqual({ state: 'failed', error: 'no_model' });
    expect(fetchFn).not.toHaveBeenCalled();
    goOnline({ provider: 'openai' });
    expect((await card('reluctant')).state).toBe('done');
    expect(fetchFn.mock.calls.map((c) => c[0])).toEqual(['https://api.openai.com/v1/chat/completions']);
    // The answer names no cost here, so it is worked out from the price: 10 tokens in, 5 out.
    fetchFn.mockImplementation(async (u, i) => { const r = await (await reply()(u, i)).json(); delete r.usage.cost; return Response.json(r); });
    const before = (await store.usage()).monthUsd;
    await card('meticulous');
    expect((await store.usage()).monthUsd - before).toBeCloseTo(10 * 0.1e-6 + 5 * 0.5e-6, 9);
  });

  it('can be cancelled', async () => {
    goOnline();
    fetchFn.mockImplementation((_, init) => new Promise((_r, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')))));
    const card = await notebook.save(pick('thorough', 'A thorough look.'));
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    notebook.cancel(card.encounterId!);
    await settle();
    expect((await notebook.card(card.encounterId!))!.enrichment.error).toBe('cancelled');
  });
});

describe('editing, undo and moving data', () => {
  it('protects manual corrections and notes from regenerated text', async () => {
    const card = await notebook.save(pick('jitter', RETRY));
    await store.editMeaning(card.encounterId!, { translation: 'titreme payı' });
    await store.updateWord(card.wordId!, { note: 'mülakat sorusu' });
    const again = await notebook.save(pick('jitter', 'Use jitter with every retry.', { url: 'https://other.test/d' }));
    expect(again.translation).toEqual({ text: 'titreme payı', source: 'manual' });
    expect((await store.all())[0]!.word.note).toBe('mülakat sorusu');
  });

  it('keeps meanings the user wrote for unknown words selectable elsewhere', async () => {
    const card = await notebook.save(pick('flumox', 'The flumox failed.'));
    await store.editMeaning(card.encounterId!, { translation: 'uydurma' });
    const other = await notebook.save(pick('flumox', 'Another flumox here.'));
    expect(other.translation).toBeNull();
    expect(other.options).toMatchObject([{ origin: 'notebook', translation: 'uydurma' }]);
  });

  it('undoes one selection at a time', async () => {
    const card = await notebook.save(pick('jitter', RETRY));
    await notebook.save(pick('jitter', RETRY));
    expect(await store.undoCapture(card.encounterId!)).toMatchObject({ removed: false });
    const { undoId } = await store.undoCapture(card.encounterId!);
    expect(await store.all()).toHaveLength(0);
    await store.restore(undoId!);
    expect((await notebook.card(card.encounterId!))!.translation!.text).toContain('Yeniden deneme');
  });

  it('removes a word from one article only', async () => {
    const card = await notebook.save(pick('jitter', RETRY));
    await notebook.save(pick('jitter', CALL, { url: 'https://other.test/b' }));
    const undoId = await store.remove(card.wordId!, 'https://blog.test/a');
    expect((await store.all())[0]!.encounters.map((e) => e.docKey)).toEqual(['https://other.test/b']);
    await store.restore(undoId!);
    expect((await store.all())[0]!.encounters).toHaveLength(2);
  });

  it('round-trips meanings, notes, review dates and logs through JSON', async () => {
    const card = await notebook.save(pick('jitter', RETRY));
    await notebook.save(pick('jitter', CALL, { url: 'https://other.test/b' }));
    await notebook.save(pick('kuyrukta', 'İstekler kuyrukta bekliyor.', { declaredLang: 'tr' }));
    await store.updateWord(card.wordId!, { note: '"tırnak", satır\nsonu', difficult: true });
    await store.review(card.wordId!, 'good');
    const before = await store.exportAll();
    const parsed = parseBackup(JSON.stringify(before));
    expect(parsed.ok).toBe(true);
    const other = await Store.open(`${dbName}-b`, () => clock);
    if (parsed.ok) expect(await other.importAll(parsed.data)).toEqual({ added: 2, updated: 0 });
    expect(await other.exportAll()).toEqual(before);
    expect(before.words.find((w) => w.id === card.wordId)!.review.dueAt).toBe(clock + DAY);
    // Importing twice changes nothing.
    if (parsed.ok) await other.importAll(parsed.data);
    expect(await other.exportAll()).toEqual(before);
    other.close();
  });

  it('merges into a word created separately under another id', async () => {
    await notebook.save(pick('jitter', RETRY));
    const other = await Store.open(`${dbName}-c`, () => clock + 5);
    const second = new Notebook({ store: other, settings: async () => settings, apiKey: async () => '', onlineAllowed: async () => false, changed: () => undefined });
    await second.save(pick('jitter', CALL, { url: 'https://other.test/b' }));
    expect(await other.importAll(await store.exportAll())).toEqual({ added: 0, updated: 1 });
    const all = await other.all();
    expect(all).toHaveLength(1);
    expect(all[0]!.encounters).toHaveLength(2);
    expect(all[0]!.senses).toHaveLength(2);
    other.close();
  });

  it('refuses broken backups without touching data', async () => {
    await notebook.save(pick('jitter', RETRY));
    const good = await store.exportAll();
    expect(parseBackup('{')).toMatchObject({ problem: 'not_json' });
    expect(parseBackup('{"app":"x","format":1}')).toMatchObject({ problem: 'not_satir' });
    expect(parseBackup(JSON.stringify({ ...good, format: 3 }))).toMatchObject({ problem: 'newer_format' });
    expect(parseBackup(JSON.stringify({ ...good, senses: [] }))).toMatchObject({ problem: 'invalid' });
    const script = { ...good, encounters: good.encounters.map((e) => ({ ...e, docKey: 'javascript:alert(1)' })) };
    expect(parseBackup(JSON.stringify(script))).toMatchObject({ problem: 'invalid' });
  });

  it('exports CSV with BOM and one row per meaning', async () => {
    const card = await notebook.save(pick('jitter', RETRY));
    await notebook.save(pick('jitter', CALL, { url: 'https://other.test/b' }));
    await store.updateWord(card.wordId!, { note: '=1+1' });
    const csv = toCsv(await store.all());
    expect(csv.startsWith('\uFEFFword,')).toBe(true);
    expect(csv.trim().split('\r\n')).toHaveLength(3);
    expect(csv).toContain("'=1+1");
  });

  it('finds words by either language, note, sentence, site, date and state', async () => {
    const card = await notebook.save(pick('jitter', RETRY));
    clock += 10 * DAY;
    await notebook.save(pick('kuyrukta', 'İstekler kuyrukta bekliyor.', { declaredLang: 'tr', url: 'https://tr.test/x' }));
    await store.review(card.wordId!, 'good');
    const all = await store.all();
    const find = (f: Partial<typeof NO_FILTERS>) => filterEntries(all, { ...NO_FILTERS, ...f }, clock).map((e) => e.word.lemma);
    expect(find({ query: 'QUEUE' })).toEqual(['kuyruk']);
    expect(find({ query: 'YENİDEN DENEME' })).toEqual(['jitter']);
    expect(find({ query: 'spreads' })).toEqual(['jitter']);
    expect(find({ lang: 'tr' })).toEqual(['kuyruk']);
    expect(find({ since: 'week' })).toEqual(['kuyruk']);
    expect(find({ host: 'blog.test' })).toEqual(['jitter']);
    expect(find({ status: 'learning' })).toEqual(['jitter']);
  });
});
