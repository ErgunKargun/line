// Builds small lazily-loaded definition shards from the Princeton WordNet 3.1 files in `wordnet-db`.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('wordnet-db/package.json'));
const out = new URL('../public/wordnet/', import.meta.url).pathname;
const VERSION = '3.1-2';
if (existsSync(join(out, 'version.txt')) && readFileSync(join(out, 'version.txt'), 'utf8') === VERSION && !process.argv.includes('--force')) process.exit(0);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const POS = { n: 'noun', v: 'verb', a: 'adj', r: 'adv' };
const MAX_PER_POS = 3;
const words = new Map();
for (const [tag, file] of Object.entries(POS)) {
  const data = readFileSync(join(root, 'dict', `data.${file}`));
  const gloss = (offset) => {
    const end = data.indexOf(10, offset);
    const line = data.toString('utf8', offset, end);
    if (!line.startsWith(String(offset).padStart(8, '0'))) throw new Error(`Bad WordNet offset ${file}:${offset}`);
    // Drop usage examples (quoted) and keep the definition itself.
    return line.slice(line.indexOf('|') + 1).split(/;\s*"/)[0].trim();
  };
  for (const line of readFileSync(join(root, 'dict', `index.${file}`), 'utf8').split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const f = line.trim().split(/\s+/);
    const lemma = f[0].replaceAll('_', ' ');
    if (!/^[a-z]/.test(lemma)) continue;
    const pointers = Number(f[3]);
    const tagged = Number(f[5 + pointers]);
    // The reader handles technical prose, so computing senses lead; WordNet's frequency order follows.
    const computing = (g) => (/^\((computer science|computing|telecommunication)/.test(g) ? 0 : 1);
    const senses = f.slice(6 + pointers).map((o) => gloss(Number(o))).sort((a, b) => computing(a) - computing(b)).slice(0, MAX_PER_POS);
    const entry = words.get(lemma) ?? [];
    entry.push([tag, tagged, Number(f[2]), ...senses]);
    words.set(lemma, entry);
  }
}
const shards = new Map();
for (const [lemma, entries] of words) {
  const key = lemma.slice(0, 2).replace(/[^a-z]/g, '_').padEnd(2, '_');
  const shard = shards.get(key) ?? {};
  // Part of speech with the most tagged senses in running text first.
  shard[lemma] = entries.sort((a, b) => b[1] - a[1]).map(([tag, , total, ...senses]) => [tag, total, ...senses]);
  shards.set(key, shard);
}
for (const [key, shard] of shards) writeFileSync(join(out, `${key}.json`), JSON.stringify(shard));
writeFileSync(join(out, 'LICENSE.txt'), 'Definitions derived from WordNet 3.1, Princeton University.\n\n' + readFileSync(join(root, 'dict', 'data.noun'), 'utf8').split('\n').slice(0, 29).map((l) => l.replace(/^\s+\d+ ?/, '').trimEnd()).join('\n') + '\n');
writeFileSync(join(out, 'version.txt'), VERSION);
console.log(`WordNet: ${words.size} lemmas in ${shards.size} shards`);
