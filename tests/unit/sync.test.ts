import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAccount, type Account } from '../../src/background/settings-store';
import { Syncer } from '../../src/background/syncer';
import { buildQuestion } from '../../src/cards/quiz';
import { parseBackup } from '../../src/core/backup';
import { parseSettings, type Settings } from '../../src/core/settings';
import { Store, type SenseInput } from '../../src/db/store';

/** Same rules as the real server: one revision per push, and a word is stored only on top of the revision the device saw. */
class FakeServer {
  rev = 0;
  items = new Map<string, { rev: number; value: any }>();
  requests: Array<{ method: string; path: string; body: string }> = [];
  fail: (method: string, path: string) => Response | 'network' | null = () => null;
  userId = 'user-1';
  membership: Record<string, unknown> = {};
  beforePush: (() => void) | null = null;
  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method!;
    this.requests.push({ method, path: pathname, body: (init.body as string) ?? '' });
    const failure = this.fail(method, pathname);
    if (failure === 'network') throw new TypeError('network');
    if (failure) return failure;
    if (pathname === '/auth/session') return Response.json({ token: `token-${this.requests.length}`.padEnd(43, 'x') });
    if (pathname === '/me') return Response.json({ id: this.userId, email: 'reader@example.com', paidUntil: 1, ...this.membership });
    if (method === 'GET') {
      const after = Number(searchParams.get('after'));
      const next = [...this.items].filter(([, i]) => i.rev > after).sort((a, b) => a[1].rev - b[1].rev);
      const items = next.filter(([, i]) => i.rev === next[0]![1].rev).map(([key, i]) => ({ key, ...i }));
      return Response.json({ items, cursor: String(items[0]?.rev ?? after), more: items.length < next.length });
    }
    const hook = this.beforePush;
    this.beforePush = null;
    hook?.();
    this.rev++;
    const saved = [];
    const conflicts = [];
    for (const { key, base, value } of JSON.parse(init.body as string).items) {
      if ((this.items.get(key)?.rev ?? 0) !== base) { conflicts.push(key); continue; }
      this.items.set(key, { rev: this.rev, value });
      saved.push({ key, rev: this.rev });
    }
    return Response.json({ saved, conflicts });
  };
  get pushes() { return this.requests.filter((r) => r.method === 'POST'); }
}

let n = 0;
let clock = 0;
let server: FakeServer;
let open: Store[];
const now = () => ++clock;

async function device(patch: Partial<Settings> = {}) {
  const store = await Store.open(`sync${++n}`, now);
  open.push(store);
  let account: Account | null = { token: 'x'.repeat(43), id: 'user-1', email: '', paidUntil: null, plan: null, summariesLeft: null, triedAt: null, syncedAt: null, skipped: 0, error: null };
  const self = {
    store, settings: parseSettings(patch), received: vi.fn(), allowed: true,
    /** Runs whenever the stored account was just read or written, before the caller goes on. */
    atAccount: null as (() => Promise<void>) | null,
    get account() { return account; },
    syncer: null as unknown as Syncer,
    sync: () => self.syncer.sync(),
    async add(word: string, sentence = `The ${word} is here.`) {
      const { encounter, word: w } = await store.capture({
        sourceLang: 'en', targetLang: 'tr', normalized: word, surface: word, lemma: word, docKey: 'https://blog.test/a', docTitle: 'Blog title', host: 'blog.test',
        contextKey: `c:${sentence}`, sentence, quote: { prefix: 'The ', exact: word, suffix: ' is here.' },
      });
      await store.applySense(encounter.id, meaning(word), { status: 'matched', state: 'done', contextNote: { text: 'Bağlam notu', source: 'manual' } });
      return w.id;
    },
    async entry(word: string) { return (await store.all()).find((e) => e.word.normalized === word) ?? null; },
  };
  self.syncer = new Syncer({ store, settings: async () => self.settings, load: async () => { const seen = account; await self.atAccount?.(); return seen; }, save: async (a) => { account = a; await self.atAccount?.(); }, allowed: async () => self.allowed, received: self.received, changed: () => undefined });
  return self;
}
const meaning = (word: string, translation = `${word}-tr`): SenseInput => ({
  senseKey: `t:${translation}`, translation, translationSource: 'dictionary', definitions: [{ lang: 'en', text: `Meaning of ${word}.`, source: 'wordnet' }], partOfSpeech: 'noun', domain: null, alternatives: [], metaSource: null,
});

beforeEach(() => {
  clock = Date.UTC(2026, 0, 1);
  server = new FakeServer();
  open = [];
  vi.stubGlobal('fetch', server.fetch);
});
afterEach(() => { open.forEach((s) => s.close()); vi.unstubAllGlobals(); });

describe('sync between devices', () => {
  it('carries words, notes and reviews without sentences or addresses by default', async () => {
    const [a, b] = [await device(), await device()];
    const id = await a.add('harvest');
    await a.store.updateWord(id, { note: 'my note', difficult: true });
    await a.store.review(id, 'good');
    await a.sync();
    const sent = server.requests.map((r) => r.body).join('');
    for (const secret of ['is here', 'blog.test', 'Blog title', 'Bağlam', 'c:The']) expect(sent, secret).not.toContain(secret);
    await b.sync();
    const entry = (await b.entry('harvest'))!;
    expect(entry.word).toMatchObject({ note: 'my note', difficult: true, review: { step: 1, reps: 1 } });
    expect(entry.senses[0]).toMatchObject({ translation: 'harvest-tr' });
    expect(entry.encounters[0]).toMatchObject({ docKey: '', sentence: null, enrichment: { state: 'done' } });
    expect(buildQuestion(entry, null, b.settings)).toMatchObject({ kind: 'definition', answer: 'harvest' });
    expect(b.received).toHaveBeenCalledOnce();
    const backup = await b.store.exportAll();
    expect(backup.reviews).toHaveLength(1);
    expect(parseBackup(JSON.stringify(backup)).ok).toBe(true);
  });

  it('sends nothing when nothing changed', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    await a.sync();
    await b.sync();
    expect(server.pushes).toHaveLength(1);
  });

  it('brings edits and deletions over, and lets a deleted word come back', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    await b.store.updateWord((await b.entry('harvest'))!.word.id, { note: 'from b' });
    await b.sync();
    await a.sync();
    const mine = (await a.entry('harvest'))!;
    expect(mine.word.note).toBe('from b');
    expect(mine.encounters[0]).toMatchObject({ docKey: 'https://blog.test/a', sentence: 'The harvest is here.', contextNote: { text: 'Bağlam notu' } });
    const undo = (await a.store.remove(mine.word.id))!;
    await a.sync();
    await b.sync();
    expect(await b.store.all()).toEqual([]);
    await a.store.restore(undo);
    await a.sync();
    await b.sync();
    expect((await b.entry('harvest'))?.word.note).toBe('from b');
  });

  it('joins changes made on both devices at once', async () => {
    const [a, b] = [await device({ syncContext: true }), await device({ syncContext: true })];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    const id = (await b.entry('harvest'))!.word.id;
    await a.add('harvest', 'A second harvest came.');
    await b.store.updateWord(id, { note: 'from b' });
    await b.store.review(id, 'good');
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const entry = (await d.entry('harvest'))!;
      expect(entry.encounters.map((e) => e.sentence).sort()).toEqual(['A second harvest came.', 'The harvest is here.']);
      expect(entry.word).toMatchObject({ note: 'from b', review: { reps: 1 } });
      expect(entry.senses).toHaveLength(1);
    }
    const before = server.pushes.length;
    await b.sync();
    await a.sync();
    expect(server.pushes).toHaveLength(before);
  });

  it('does not undo an edit because something else changed on the other device', async () => {
    const [a, b] = [await device({ syncContext: true }), await device({ syncContext: true })];
    const id = await a.add('harvest');
    await a.store.updateWord(id, { note: 'old' });
    await a.add('harvest', 'A second harvest came.');
    await a.sync();
    await b.sync();
    const onB = (await b.entry('harvest'))!;
    // A chooses another meaning, rewrites the note and deletes one record.
    const [second, first] = (await a.entry('harvest'))!.encounters;
    await a.store.chooseSense(first!.id, { sense: meaning('harvest', 'ürün') });
    await a.store.updateWord(id, { note: 'new' });
    await a.store.undoCapture(second!.id);
    // B later marks the word, selects it again and reviews it.
    await b.store.updateWord(onB.word.id, { difficult: true });
    await b.add('harvest', 'A third harvest came.');
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const entry = (await d.entry('harvest'))!;
      expect(entry.word).toMatchObject({ note: 'new', difficult: true });
      expect(entry.encounters.map((e) => e.sentence).sort()).toEqual(['A third harvest came.', 'The harvest is here.']);
      const chosen = entry.encounters.find((e) => e.id === first!.id)!;
      expect(chosen.senseStatus).toBe('chosen');
      expect(entry.senses.find((s) => s.id === chosen.senseId)?.translation).toBe('ürün');
    }
  });

  it('keeps a deletion made here when the other device changed something else', async () => {
    const [a, b] = [await device(), await device()];
    const id = await a.add('harvest');
    await a.add('harvest', 'A second harvest came.');
    await a.sync();
    await b.sync();
    await a.store.updateWord(id, { note: 'a' });
    await a.sync();
    await b.store.undoCapture((await b.entry('harvest'))!.encounters[0]!.id);
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      expect((await d.entry('harvest'))!.encounters).toHaveLength(1);
      expect((await d.entry('harvest'))!.word.note).toBe('a');
    }
  });

  it('keeps a record whose meaning was corrected here while another device deleted it', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.add('harvest', 'A second harvest came.');
    const id = (await a.entry('harvest'))!.encounters[0]!.id;
    await a.store.editMeaning(id, { translation: 'ürün' });
    await a.sync();
    await b.sync();
    await a.store.undoCapture(id);
    await a.sync();
    await b.store.editMeaning(id, { translation: 'hasat' });
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const { encounters, senses } = (await d.entry('harvest'))!;
      const kept = encounters.find((e) => e.id === id);
      expect(senses.find((s) => s.id === kept?.senseId)?.translation).toBe('hasat');
    }
  });

  it('deletes a record although its meaning was corrected through another record', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.add('harvest', 'A second harvest came.');
    const [first, second] = (await a.entry('harvest'))!.encounters.map((e) => e.id);
    await a.sync();
    await b.sync();
    await a.store.undoCapture(first!);
    await a.sync();
    await b.store.editMeaning(second!, { translation: 'hasat' });
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const { encounters, senses } = (await d.entry('harvest'))!;
      expect(encounters.map((e) => e.id)).toEqual([second]);
      expect(senses.map((s) => s.translation)).toEqual(['hasat']);
    }
  });

  it('keeps a correction made here and a choice made there for two records of one meaning', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.add('harvest', 'A second harvest came.');
    const [first, second] = (await a.entry('harvest'))!.encounters.map((e) => e.id);
    await a.sync();
    await b.sync();
    await a.store.chooseSense(first!, { sense: meaning('harvest', 'ürün') });
    await a.sync();
    await b.store.editMeaning(second!, { translation: 'hasat' });
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const { encounters, senses } = (await d.entry('harvest'))!;
      const translation = (id: string) => senses.find((s) => s.id === encounters.find((e) => e.id === id)!.senseId)?.translation;
      expect([translation(first!), translation(second!)]).toEqual(['ürün', 'hasat']);
    }
  });

  it('keeps a definition the other device found meanwhile', async () => {
    const [a, b] = [await device(), await device()];
    const id = await a.add('harvest');
    await a.sync();
    await b.sync();
    await b.store.addDefinition((await b.entry('harvest'))!.encounters[0]!.id, { lang: 'tr', text: 'Ekin toplama.', source: 'openrouter' }, null);
    await b.sync();
    await a.store.updateWord(id, { note: 'a' });
    await a.sync();
    await b.sync();
    for (const d of [a, b]) expect((await d.entry('harvest'))!.senses[0]!.definitions).toHaveLength(2);
  });

  it('joins the same word saved on two devices before the first sync', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest', 'One harvest.');
    await b.add('harvest', 'Two harvest.');
    await b.add('barn');
    for (const d of [a, b, a, b]) await d.sync();
    for (const d of [a, b]) {
      expect((await d.store.all()).map((e) => e.word.normalized).sort()).toEqual(['barn', 'harvest']);
      expect((await d.entry('harvest'))!.encounters).toHaveLength(2);
      expect((await d.entry('harvest'))!.senses).toHaveLength(1);
    }
    expect((await a.entry('harvest'))!.encounters.filter((e) => e.sentence)).toHaveLength(1);
  });

  it('keeps a word that was edited here while another device deleted it', async () => {
    const [a, b] = [await device(), await device()];
    const id = await a.add('harvest');
    await a.sync();
    await b.sync();
    await b.store.remove((await b.entry('harvest'))!.word.id);
    await b.sync();
    await a.store.updateWord(id, { note: 'still learning' });
    await a.sync();
    await b.sync();
    expect((await b.entry('harvest'))?.word.note).toBe('still learning');
  });

  it('retries when another device writes in the middle', async () => {
    const [a, b] = [await device(), await device()];
    const id = await a.add('harvest');
    await a.sync();
    await b.sync();
    await a.store.updateWord(id, { note: 'a' });
    const value = structuredClone(server.items.get('en|tr|harvest')!.value);
    server.beforePush = () => server.items.set('en|tr|harvest', { rev: ++server.rev, value: { ...value, word: { ...value.word, difficult: true, updatedAt: 1 } } });
    await a.sync();
    expect(a.account).toMatchObject({ error: null });
    expect(server.items.get('en|tr|harvest')!.value.word.note).toBe('a');
  });
});

describe('sentences and addresses', () => {
  it('travel only from devices that allow it and are withdrawn when switched off', async () => {
    const [a, b] = [await device({ syncContext: true }), await device()];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    expect((await b.entry('harvest'))!.encounters[0]).toMatchObject({ docKey: 'https://blog.test/a', sentence: 'The harvest is here.' });
    a.settings = parseSettings({});
    await a.sync();
    expect(JSON.stringify([...server.items.values()])).not.toContain('blog.test');
    expect((await a.entry('harvest'))!.encounters[0]!.sentence).toBe('The harvest is here.');
  });

  it('are not stored on a device that keeps no sentences', async () => {
    const [a, b] = [await device({ syncContext: true }), await device({ storeSentences: false, syncContext: true })];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    expect((await b.entry('harvest'))!.encounters[0]).toMatchObject({ sentence: null, quote: null, docKey: 'https://blog.test/a' });
  });

  it('join the record that arrived without them instead of doubling it', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    a.settings = parseSettings({ syncContext: true });
    await a.sync();
    await b.store.updateWord((await b.entry('harvest'))!.word.id, { note: 'b' });
    await b.sync();
    const { encounters, word } = (await b.entry('harvest'))!;
    expect(encounters).toHaveLength(1);
    expect(encounters[0]).toMatchObject({ docKey: 'https://blog.test/a', sentence: 'The harvest is here.' });
    expect(word.note).toBe('b');
  });

  it('are put back when a device without them edits the word, and then it settles', async () => {
    const [a, b] = [await device({ syncContext: true }), await device()];
    await a.add('harvest');
    await a.sync();
    await b.sync();
    await b.store.updateWord((await b.entry('harvest'))!.word.id, { note: 'b' });
    await b.sync();
    expect(JSON.stringify([...server.items.values()])).not.toContain('blog.test');
    await a.sync();
    expect(JSON.stringify([...server.items.values()])).toContain('blog.test');
    const count = server.pushes.length;
    for (const d of [b, a, b, a]) await d.sync();
    expect(server.pushes).toHaveLength(count);
  });
});

describe('a choice made while a sync is running', () => {
  it('stops sentences on their way in', async () => {
    const [a, b] = [await device({ syncContext: true }), await device()];
    await a.add('harvest');
    await a.sync();
    server.fail = (method, path) => {
      if (method === 'GET' && path === '/sync') b.settings = parseSettings({ storeSentences: false });
      return null;
    };
    await b.sync();
    expect((await b.entry('harvest'))!.encounters[0]).toMatchObject({ sentence: null, quote: null });
  });

  it('stops sentences and addresses on their way out, and withdraws what has left', async () => {
    const a = await device({ syncContext: true });
    for (let i = 0; i < 120; i++) await a.add(`w${i}`);
    server.fail = (method, path) => {
      if (method === 'GET' && path === '/sync') a.settings = parseSettings({});
      return null;
    };
    await a.sync();
    expect(server.pushes.map((r) => r.body).join('')).not.toContain('blog.test');

    a.settings = parseSettings({ syncContext: true });
    const before = server.pushes.length;
    server.fail = () => null;
    server.beforePush = () => { a.settings = parseSettings({}); };
    await a.sync();
    expect(server.pushes.slice(before).map((r) => r.body.includes('blog.test'))).toEqual([true, false]);
    expect(JSON.stringify([...server.items.values()])).not.toContain('blog.test');
  });

  it.each(['while words are sent', 'as the run ends'])('does not bring the account back after signing out %s', async (moment) => {
    const a = await device();
    await a.add('harvest');
    let leaving: Promise<void> | null = null;
    const leave = () => { leaving ??= a.syncer.signOut(); };
    if (moment === 'while words are sent') server.beforePush = leave;
    else a.atAccount = async () => {
      if (!server.pushes.length) return;
      a.atAccount = null;
      leave();
      await new Promise((r) => setTimeout(r, 10));
    };
    await a.sync();
    expect(leaving).not.toBeNull();
    await leaving;
    expect(a.account).toBeNull();
  });
});

describe('when something goes wrong', () => {
  it('keeps changes for later and still receives without a plan', async () => {
    const [a, b] = [await device(), await device()];
    await a.add('harvest');
    await a.sync();
    await b.add('barn');
    server.fail = (method) => (method === 'POST' ? Response.json({ error: 'plan_required' }, { status: 402 }) : null);
    await b.sync();
    expect(b.account).toMatchObject({ error: 'plan_required', syncedAt: null });
    expect(await b.entry('harvest')).not.toBeNull();
    server.fail = () => 'network';
    await b.sync();
    expect(b.account?.error).toBe('offline');
    server.fail = () => null;
    await b.sync();
    expect(b.account?.error).toBeNull();
    expect(server.items.has('en|tr|barn')).toBe(true);
  });

  it('does not touch what a newer version wrote', async () => {
    const a = await device();
    await a.add('harvest');
    server.items.set('en|tr|harvest', { rev: ++server.rev, value: { v: 2 } });
    await a.sync();
    expect(a.account?.error).toBe('newer_format');
    expect(server.pushes).toHaveLength(0);
  });

  it('skips a word that is too large and sends the rest in batches', async () => {
    const a = await device();
    const big = await a.add('big');
    await a.store.updateWord(big, { note: 'x'.repeat(191_000) });
    for (let i = 0; i < 120; i++) await a.add(`w${i}`);
    await a.sync();
    expect(a.account).toMatchObject({ skipped: 1, error: null });
    expect(server.items.size).toBe(120);
    expect(server.pushes).toHaveLength(2);
  });

  it('keeps a waiting deletion through a new sign-in to the same account, and joins with a different one', async () => {
    vi.stubGlobal('chrome', { runtime: { id: 'ext' }, identity: { launchWebAuthFlow: async () => 'https://ext.chromiumapp.org/?code=c' } });
    const a = await device();
    await a.store.remove(await a.add('harvest').then(async (id) => { await a.sync(); return id; }));
    server.fail = () => Response.json({ error: 'signed_out' }, { status: 401 });
    await a.sync();
    expect(a.account?.error).toBe('signed_out');
    server.fail = () => null;
    await a.syncer.signIn();
    await a.sync();
    expect(await a.entry('harvest')).toBeNull();
    expect(server.items.get('en|tr|harvest')!.value).toBeNull();

    await a.add('barn');
    await a.sync();
    Object.assign(server, { userId: 'user-2', items: new Map(), rev: 0 });
    await a.syncer.signIn();
    await a.sync();
    expect([...server.items.keys()]).toEqual(['en|tr|barn']);
  });

  it('sends nothing without an account and forgets the last one on sign-out', async () => {
    const a = await device();
    await a.add('harvest');
    await a.sync();
    await a.syncer.signOut();
    expect(await a.store.syncCursor()).toBe('0');
    const count = server.requests.length;
    await a.sync();
    expect(server.requests).toHaveLength(count);
    expect(await a.entry('harvest')).not.toBeNull();
  });
});

it('upgrades a notebook made before sync without losing words', async () => {
  const name = `old${++n}`;
  const old = await openDB(name, 1, {
    upgrade(d) {
      d.createObjectStore('words', { keyPath: 'id' }).createIndex('byKey', 'key', { unique: true });
      for (const s of ['senses', 'encounters', 'reviews']) d.createObjectStore(s, { keyPath: 'id' }).createIndex('byWord', 'wordId');
      d.createObjectStore('trash', { keyPath: 'id' });
    },
  });
  await old.put('words', { id: 'w', key: 'en|tr|harvest', sourceLang: 'en', targetLang: 'tr', normalized: 'harvest', surface: 'harvest', lemma: 'harvest', note: '', difficult: false, review: { step: 0, dueAt: null, lastAt: null, reps: 0, lapses: 0 }, createdAt: 1, updatedAt: 1 });
  old.close();
  const store = await Store.open(name);
  open.push(store);
  expect((await store.all()).map((e) => e.word.id)).toEqual(['w']);
  expect(await store.syncChanges(false)).toHaveLength(1);
});

describe('the membership', () => {
  const summary = { plan: 'summary', summariesLeft: { today: 19, month: 180 } };

  it('is learned with a sync and by asking, without sending words', async () => {
    const a = await device();
    await a.sync();
    expect(a.account).toMatchObject({ plan: null, summariesLeft: null, error: null });
    server.membership = summary;
    server.requests = [];
    await a.add('harvest');
    await a.syncer.check();
    expect(a.account).toMatchObject(summary);
    expect(server.requests.map((r) => r.path)).toEqual(['/me']);
  });

  it('lets waiting changes go once it begins', async () => {
    const a = await device();
    await a.add('harvest');
    server.fail = (method) => (method === 'POST' ? Response.json({ error: 'plan_required' }, { status: 402 }) : null);
    await a.sync();
    expect(a.account?.error).toBe('plan_required');
    server.fail = () => null;
    server.membership = { plan: 'sync' };
    await a.syncer.check();
    await vi.waitFor(() => expect(a.account).toMatchObject({ plan: 'sync', error: null }));
    expect([...server.items.keys()]).toEqual(['en|tr|harvest']);
  });

  it('stays as it was while the server cannot be reached, and shows an ended session', async () => {
    const a = await device();
    server.membership = summary;
    await a.syncer.check();
    server.fail = () => 'network';
    await a.syncer.check();
    expect(a.account).toMatchObject({ ...summary, error: null });
    server.fail = () => Response.json({ error: 'signed_out' }, { status: 401 });
    await a.syncer.check();
    expect(a.account?.error).toBe('signed_out');
  });

  it('works again once the permission is given back', async () => {
    const a = await device();
    server.membership = summary;
    await a.add('harvest');
    a.allowed = false;
    await a.syncer.check();
    expect(a.account?.error).toBe('no_permission');
    a.allowed = true;
    await a.syncer.check();
    expect(a.account).toMatchObject({ ...summary, error: null });
    await vi.waitFor(() => expect([...server.items.keys()]).toEqual(['en|tr|harvest']));
  });

  it('keeps what went wrong with the words when only the account was asked for', async () => {
    const a = await device();
    server.membership = summary;
    await a.add('harvest');
    server.fail = (method) => (method === 'POST' ? Response.json({ error: 'notebook_full' }, { status: 413 }) : null);
    await a.sync();
    expect(a.account?.error).toBe('notebook_full');
    await a.syncer.check();
    expect(a.account?.error).toBe('notebook_full');
  });

  it('does not bring the account back after signing out while it is asked for', async () => {
    const a = await device();
    let leaving: Promise<void> | null = null;
    server.fail = (_, path) => {
      if (path === '/me') leaving ??= a.syncer.signOut();
      return null;
    };
    await a.syncer.check();
    await leaving;
    expect(a.account).toBeNull();
  });

  it('hands out the session only while signed in and allowed to reach the server', async () => {
    const a = await device();
    expect(await a.syncer.token()).toBe(a.account!.token);
    a.allowed = false;
    await expect(a.syncer.token()).rejects.toMatchObject({ code: 'no_permission' });
    await a.syncer.check();
    expect(a.account?.error).toBe('no_permission');
    expect(server.requests).toHaveLength(0);
    a.allowed = true;
    await a.syncer.signOut();
    await expect(a.syncer.token()).rejects.toMatchObject({ code: 'signed_out' });
  });

  it('keeps someone signed in whose account was stored before memberships', async () => {
    const old = { token: 'x'.repeat(43), id: 'user-1', email: 'reader@example.com', paidUntil: null, triedAt: null, syncedAt: null, skipped: 0, error: null };
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ account: old }) } } });
    expect(await loadAccount()).toEqual({ ...old, plan: null, summariesLeft: null });
  });

  it('keeps the account when the payment service could not stop the membership', async () => {
    const a = await device();
    server.fail = (method, path) => (method === 'DELETE' && path === '/me' ? Response.json({ error: 'payment_down' }, { status: 502 }) : null);
    await expect(a.syncer.deleteAccount()).rejects.toMatchObject({ code: 'payment_down' });
    expect(a.account).not.toBeNull();
  });
});
