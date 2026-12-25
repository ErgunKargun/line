import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { Notebook } from '../../src/background/notebook';
import { parseSettings } from '../../src/core/settings';
import { Store } from '../../src/db/store';
import { dictionaryPhrase, findInDictionary } from '../../src/providers/dictionary';
import { setShardLoader } from '../../src/providers/shards';

let n = 0;
let store: Store;
let notebook: Notebook;
const files = async (path: string) => JSON.parse(await readFile(new URL(`../../public/${path}`, import.meta.url), 'utf8'));
const save = (surface: string, sentence: string, lang = 'en') => {
  const i = sentence.indexOf(surface);
  return notebook.save({ surface, sentence, quote: { prefix: sentence.slice(0, i), exact: surface, suffix: sentence.slice(i + surface.length) }, declaredLang: lang, detectedLang: null, url: 'https://news.test/a', title: 'A' });
};

beforeEach(async () => {
  setShardLoader(files);
  store = await Store.open(`d${++n}`);
  notebook = new Notebook({ store, settings: async () => parseSettings({}), apiKey: async () => '', onlineAllowed: async () => false, changed: () => undefined });
});

describe('everyday English', () => {
  it.each([
    ['harvest', 'The harvest had been poor that year.', 'hasat', /crop|harvest/],
    ['reluctant', 'The neighbours were reluctant to help.', 'isteksiz', /want/],
    ['kidney', 'The kidney filters blood.', 'böbrek', /organ/],
    ['inflation', 'Inflation rose again in March.', 'enflasyon', /price|money/],
    ['bank', 'She walked into the bank to open an account.', 'banka', /financial|institution/],
    ['gave', 'He gave her a book.', 'vermek', /./],
    ['figure', 'The figure rose to 40 percent.', 'rakam', /number|numeration/],
    ['gave up', 'He never gave up the oven.', 'pes etmek', /./],
    ['Monday', 'They met on Monday.', 'pazartesi', /day/],
  ])('%s has a Turkish meaning and an English definition offline', async (word, sentence, translation, definition) => {
    const card = await save(word, sentence);
    expect(card.translation).toMatchObject({ source: 'dictionary' });
    expect(card.translation!.text).toContain(translation);
    expect(card.learningDefinition!.text).toMatch(definition);
  });

  it('prefers the everyday meaning unless the sentence is technical', async () => {
    const bakery = await save('queue', 'A long queue forms outside the bakery.');
    expect(bakery.translation).toMatchObject({ text: 'sıra, kuyruk', source: 'dictionary' });
    expect(bakery.options.some((o) => o.origin === 'glossary')).toBe(true);
    const server = await save('queue', 'Consumers read each message from the queue.');
    expect(server.translation!.source).toBe('glossary');
  });

  it('uses the words around the selection to order meanings and keeps the others selectable', async () => {
    expect((await save('run', 'They run every morning.')).partOfSpeech).toBe('verb');
    expect((await save('run', 'After the run he slept.')).partOfSpeech).toBe('noun');
    const card = await save('spring', 'Flowers open in spring.');
    expect(card.senseStatus).toBe('ambiguous');
    const water = card.options.find((o) => o.translation.includes('kaynak'))!;
    await notebook.choose(card.encounterId!, water.ref);
    const chosen = (await notebook.card(card.encounterId!))!;
    expect(chosen).toMatchObject({ senseStatus: 'chosen', translation: { text: water.translation, source: 'dictionary' } });
    expect(chosen.learningDefinition!.text).toMatch(/water|ground/);
    expect(chosen.options.some((o) => o.translation.includes('ilkbahar'))).toBe(true);
  });

  it('does not read a doer as its action', async () => {
    expect(await findInDictionary('scheduler', 'en')).toBeNull();
    expect((await findInDictionary('colder', 'en'))?.lemma).toBe('cold');
    expect((await findInDictionary('gave', 'en'))?.lemma).toBe('give');
  });

  it('notices phrases', async () => {
    expect(await dictionaryPhrase('gave', 'He never gave up the oven.', 'en')).toBe('gave up');
    expect(await dictionaryPhrase('the', 'He never gave up the oven.', 'en')).toBeNull();
  });
});

describe('everyday Turkish', () => {
  it.each([
    ['fırtınada', 'fırtına', 'storm'], ['kitaplarımız', 'kitap', 'book'], ['ağacı', 'ağaç', 'tree'], ['geliyorum', 'gelmek', 'come'],
    ['gidiyor', 'gitmek', 'go'], ['başladı', 'başlamak', 'start'], ['hasat', 'hasat', 'harvest'], ['komşular', 'komşu', 'neighbour'], ['yıllar', 'yıl', 'year'], ['gözleri', 'göz', 'eye'], ['mahkemeden', 'mahkeme', 'court'],
  ])('%s → %s → %s', async (form, lemma, english) => {
    const hit = await findInDictionary(form, 'tr');
    expect(hit?.lemma).toBe(lemma);
    expect(hit!.senses.map((s) => s.translation)).toContain(english);
  });
  it.each([['hastalar', 'patient'], ['güneş', 'sun'], ['suyu', 'water'], ['okudu', 'read'], ['kitap', 'book']])('puts the common word first: %s → %s', async (form, english) => {
    expect((await findInDictionary(form, 'tr'))!.senses[0]!.translation).toBe(english);
  });
  it('gives an English translation and definition', async () => {
    const card = await save('fırtınada', 'Geçen kış fırtınada çatı uçtu.', 'tr');
    expect(card).toMatchObject({ sourceLang: 'tr', targetLang: 'en', lemma: 'fırtına', translation: { text: 'storm' } });
    expect(card.learningDefinition!.lang).toBe('en');
  });
});

it('fills words that an older version saved without a translation', async () => {
  setShardLoader(async (path) => (path.startsWith('dictionary/') ? {} : files(path)));
  const old = await save('harvest', 'The harvest had been poor that year.');
  expect(old.translation).toBeNull();
  setShardLoader(files);
  await notebook.refill();
  expect((await notebook.card(old.encounterId!))!.translation!.text).toContain('hasat');
});
