import { beforeEach, describe, expect, it } from 'vitest';
import type { NotebookEntry } from '../../src/db/store';
import { otherMeaning } from '../../src/cards/card';
import { ARTICLE_LIMIT, articleWords, blankOut, buildQuestion, dueWords, questionsFor } from '../../src/cards/quiz';
import { parseSettings } from '../../src/core/settings';
import { DAY, newReview, schedule, upcoming } from '../../src/core/srs';
import { Notebook } from '../../src/background/notebook';
import { Store } from '../../src/db/store';
import { setShardLoader } from '../../src/providers/shards';

const T0 = Date.UTC(2026, 0, 1);
let clock = T0;
let n = 0;
let store: Store;
let settings = parseSettings({});
let notebook: Notebook;
const save = (surface: string, sentence: string, declaredLang = 'en', url = 'https://blog.test/a') => {
  const i = sentence.indexOf(surface);
  return notebook.save({ surface, sentence, quote: { prefix: sentence.slice(0, i), exact: surface, suffix: sentence.slice(i + surface.length) }, declaredLang, detectedLang: null, url, title: 'A' });
};

beforeEach(async () => {
  clock = T0;
  settings = parseSettings({});
  setShardLoader(async () => ({}));
  store = await Store.open(`r${++n}`, () => clock);
  notebook = new Notebook({ store, settings: async () => settings, apiKey: async () => '', onlineAllowed: async () => false, changed: () => undefined });
});

describe('questions', () => {
  it('hides whole words only', () => {
    expect(blankOut('Queue the queue, not queueing.', ['queue'], 'en')).toEqual(['', ' the ', ', not queueing.']);
    expect(blankOut('We use C++ here.', ['C++'], 'en')).toEqual(['We use ', ' here.']);
  });

  it('asks in the original sentence and keeps the answer out of the question and hints', async () => {
    await save('jitter', 'Adding jitter spreads retries over time.');
    const [entry] = await store.all();
    const q = buildQuestion(entry!, entry!.encounters[0]!.docKey, settings)!;
    expect(q).toMatchObject({ kind: 'blank', parts: ['Adding ', ' spreads retries over time.'], answer: 'jitter' });
    expect(q.definition!.lang).toBe('en');
    expect(q.definition!.text.toLowerCase()).not.toMatch(/\bjitter\b/);
    expect(q.translation!.text).toContain('Yeniden deneme');
  });

  it('asks a native-language word for its translation', async () => {
    await save('kuyrukta', 'İstekler kuyrukta bekliyor.', 'tr');
    const [entry] = await store.all();
    const q = buildQuestion(entry!, null, settings)!;
    expect(q).toMatchObject({ kind: 'produce', prompt: 'kuyrukta', answerLang: 'en' });
    expect(q.answer.toLowerCase()).toContain('queue');
    expect(q.definition?.text.toLowerCase() ?? '').not.toMatch(/\bqueue\b/);
  });

  it('falls back to the definition when sentences are not stored', async () => {
    settings = parseSettings({ storeSentences: false });
    await save('jitter', 'Adding jitter spreads retries over time.');
    const [entry] = await store.all();
    expect(entry!.encounters[0]!.sentence).toBeNull();
    const q = buildQuestion(entry!, null, settings)!;
    expect(q.kind).toBe('definition');
    expect(q.prompt).toBeTruthy();
    expect(q.definition).toBeNull();
  });

  it('takes at most five words: difficult first, then most selected', async () => {
    const words = ['queue', 'latency', 'jitter', 'outage', 'backoff', 'throughput'];
    for (const [i, w] of words.entries()) for (let k = 0; k <= i; k++) await save(w, `The ${w} was discussed in the ${w} chapter.`);
    const all = await store.all();
    const docKey = all[0]!.encounters[0]!.docKey;
    await store.updateWord(all.find((e) => e.word.lemma === 'queue')!.word.id, { difficult: true });
    const ordered = articleWords(await store.all(), docKey);
    expect(ordered.map((e: NotebookEntry) => e.word.lemma).slice(0, 3)).toEqual(['queue', 'throughput', 'backoff']);
    expect(questionsFor(ordered, docKey, settings, ARTICLE_LIMIT)).toHaveLength(5);
    expect(articleWords(await store.all(), 'other')).toEqual([]);
  });
});

describe('second meaning in a list row', () => {
  it('names one meaning the row does not say yet', () => {
    expect(otherMeaning('hasat', ['hasıla, rekolte'])).toBe('hasıla');
    expect(otherMeaning('incelik, kibarlık, naziklik', ['incelik, kibarlık', 'iyilik'])).toBe('iyilik');
  });
  it('stays silent when the other entries repeat the first', () => {
    expect(otherMeaning('incelik, kibarlık, naziklik', ['Kibarlık'])).toBeNull();
    expect(otherMeaning('hasat', [])).toBeNull();
  });
});

describe('upcoming reviews', () => {
  const at = (day: number, hour: number) => new Date(2026, 0, day, hour).getTime();
  const words = (...due: Array<number | null>) => due.map((dueAt) => ({ review: { ...newReview(), dueAt } }));

  it('counts tomorrow by the calendar, not by 24 hours', () => {
    expect(upcoming(words(at(5, 23), at(6, 0), at(6, 23), at(7, 0)), at(5, 22))).toEqual({ tomorrow: 2, week: 4 });
  });

  it('leaves out words that are due already, further than a week away or never reviewed', () => {
    expect(upcoming(words(at(5, 22), at(4, 0), at(13, 0), null), at(5, 22))).toEqual({ tomorrow: 0, week: 0 });
  });
});

describe('due words with a fixed clock', () => {
  it('becomes due by grade, never by viewing', async () => {
    const { wordId } = await save('jitter', 'Adding jitter spreads retries over time.');
    const due = async () => dueWords(await store.all(), clock).length;
    clock += 100 * DAY;
    expect(await due()).toBe(0);
    await store.review(wordId!, 'good');
    clock += DAY - 1;
    expect(await due()).toBe(0);
    clock += 1;
    expect(await due()).toBe(1);
    await store.review(wordId!, 'good');
    clock += 2 * DAY;
    expect(await due()).toBe(0);
    clock += DAY;
    expect(await due()).toBe(1);
    await store.review(wordId!, 'again');
    clock += 10 * 60_000;
    expect(await due()).toBe(1);
    const review = (await store.all())[0]!.word.review;
    expect(schedule(review, 'good', clock).dueAt).toBe(clock + DAY);
  });
});
