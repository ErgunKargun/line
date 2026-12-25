// Turns the pinned English–Turkish dictionary package into small lazily-loaded shards, one set per direction.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('@langle/en-tr/package.json'));
const wordnet = dirname(require.resolve('wordnet-db/package.json'));
const out = new URL('../public/dictionary/', import.meta.url).pathname;
const VERSION = `${JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version}-5`;
if (existsSync(join(out, 'version.txt')) && readFileSync(join(out, 'version.txt'), 'utf8') === VERSION && !process.argv.includes('--force')) process.exit(0);
rmSync(out, { recursive: true, force: true });

const read = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const clean = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
/** Index into the package's source list → trust: translation tables, reversed Turkish entries, explanations in Turkish. */
const TRUST = [2, 0, 1, 1, 0, 2];
const MAX_SENSES = 6;
const WORD_CLASSES = new Set(['noun', 'verb', 'adjective', 'adverb']);

// How often a word was seen in WordNet's hand-tagged texts; orders English candidates for a Turkish word.
const frequency = new Map();
const CLASS = { 1: 'noun', 2: 'verb', 3: 'adjective', 4: 'adverb', 5: 'adjective' };
for (const line of readFileSync(join(wordnet, 'dict', 'index.sense'), 'utf8').split('\n')) {
  const [sense, , , count] = line.split(' ');
  if (!count) continue;
  const [lemma, rest] = sense.split('%');
  const key = `${CLASS[rest[0]]}|${lemma.replaceAll('_', ' ')}`;
  frequency.set(key, (frequency.get(key) ?? 0) + Number(count));
}
const american = (w) => w.replace(/our(s|ed|ing|hood|able|ite|)$/, 'or$1').replace(/is(e|ing|ation)$/, 'iz$1').replace(/([bt])re$/, '$1er').replace(/ence$/, 'ense');
/** Tagged count, also under the American spelling; undefined when WordNet does not know the word in this class. */
const seen = (pos, word) => {
  const as = pos === 'proper noun' ? 'noun' : pos;
  const counts = [word, american(word)].map((w) => frequency.get(`${as}|${w}`)).filter((n) => n !== undefined);
  return counts.length ? Math.max(...counts) : undefined;
};

const en = new Map();
const add = (word, [senses, source]) => {
  const key = word.toLowerCase();
  if (!/^[a-z]/.test(key) || key.length > 60 || en.has(key)) return;
  const list = senses.slice(0, MAX_SENSES)
    .map(([pos, translation, gloss]) => [clean(pos), clean(translation), clean(gloss)])
    .filter(([, translation]) => translation && translation.length <= 160);
  if (list.length) en.set(key, { word, trust: TRUST[source] ?? 0, list });
};
for (const file of ['dict-1.json', 'dict-2.json']) for (const [word, entry] of Object.entries(read(file))) add(word, entry);
// Capitalised words such as Monday or Turkish; names of single people, places and brands are left out.
for (const [word, entry] of Object.entries(read('capital.json'))) if (entry[2] === 'word' && entry[1] === 0) add(word, entry);

const tr = new Map();
for (const { word, trust, list } of en.values()) {
  if (!trust) continue;
  list.forEach(([pos, translation, gloss], senseIndex) => {
    translation.split(/[,;]\s*/).forEach((term, i) => {
      const key = term.replace(/\s*\(.*?\)\s*/g, ' ').trim().toLocaleLowerCase('tr');
      if (!key || key.split(' ').length > 4 || !/^\p{L}/u.test(key)) return;
      const score = i * 1.5 + senseIndex * 2 + (trust === 2 ? 0 : 1) - 0.6 * Math.log2(1 + (seen(pos, word.toLowerCase()) ?? 0))
        // Inflected forms such as "ran" are not in WordNet's word list.
        + (WORD_CLASSES.has(pos) && !word.includes(' ') && seen(pos, word.toLowerCase()) === undefined ? 8 : 0);
      const found = tr.get(key) ?? [];
      if (!found.some((f) => f.word === word)) found.push({ word, pos, gloss, score });
      tr.set(key, found);
    });
  });
}

// Inflected Turkish forms listed as headwords would hide their stem: "yıllar" → "yıl", "okudu" → "okumak".
for (const key of [...tr.keys()]) {
  const plural = /^(.{2,})l[ae]r$/.exec(key)?.[1];
  const past = /^(.{2,})[dt][ıiuü]$/.exec(key)?.[1];
  const possessed = /^(.{2,})y[ıiuü]$/.exec(key)?.[1];
  if ((plural && tr.has(plural)) || (past && (tr.has(`${past}mak`) || tr.has(`${past}mek`))) || (possessed && tr.has(possessed))) tr.delete(key);
}

const shardKey = (word) => [...word.slice(0, 2)].map((c) => (/\p{L}/u.test(c) ? c.codePointAt(0).toString(36) : '_')).join('-');
const write = (lang, entries) => {
  const shards = new Map();
  for (const [word, value] of entries) {
    const key = shardKey(word);
    if (!shards.has(key)) shards.set(key, {});
    shards.get(key)[word] = value;
  }
  mkdirSync(join(out, lang), { recursive: true });
  for (const [key, shard] of shards) writeFileSync(join(out, lang, `${key}.json`), JSON.stringify(shard));
  return shards.size;
};
const enShards = write('en', [...en].map(([key, { word, trust, list }]) => [key, [word, trust, list.map((s) => (s[2] ? s : s.slice(0, 2)))]]));
const trShards = write('tr', [...tr].map(([key, found]) => [key, found.sort((a, b) => a.score - b.score).slice(0, MAX_SENSES).map(({ word, pos, gloss }) => (gloss ? [pos, word, gloss] : [pos, word]))]));
writeFileSync(join(out, 'LICENSE.txt'), `${readFileSync(join(root, 'LICENSE'), 'utf8').trim()}

Changes made for Satır: names of single people, places and brands were left out, long entries were dropped,
a Turkish–English index was derived, and the data was split into smaller files.
These adapted files are available under the same license, CC BY-SA 4.0.
`);
writeFileSync(join(out, 'version.txt'), VERSION);
console.log(`Dictionary: ${en.size} English, ${tr.size} Turkish entries in ${enShards + trShards} shards`);
