import { englishLemmas, normalize } from '../core/text';

type Shard = Record<string, Array<[tag: string, total: number, ...definitions: string[]]>>;

const POS: Record<string, string> = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };
const shards = new Map<string, Promise<Shard>>();
const MAX_SHARDS = 24;

export interface WordNetHit {
  lemma: string;
  partOfSpeech: string;
  definitions: string[];
  ambiguous: boolean;
}

type Loader = (path: string) => Promise<Shard>;
let load: Loader = async (path) => (await fetch(chrome.runtime.getURL(path))).json();
export const setWordNetLoader = (loader: Loader): void => {
  load = loader;
  shards.clear();
};

function shardFor(lemma: string): Promise<Shard> {
  const key = lemma.slice(0, 2).replace(/[^a-z]/g, '_').padEnd(2, '_');
  let shard = shards.get(key);
  if (!shard) {
    if (shards.size >= MAX_SHARDS) shards.delete(shards.keys().next().value!);
    // Some two-letter prefixes have no words and therefore no file.
    shard = load(`wordnet/${key}.json`).catch(() => ({}));
    shards.set(key, shard);
  }
  return shard;
}

export async function findInWordNet(surface: string): Promise<WordNetHit | null> {
  for (const lemma of englishLemmas(normalize(surface, 'en'))) {
    if (!/^[a-z]/.test(lemma)) continue;
    const shard = await shardFor(lemma);
    const entries = Object.hasOwn(shard, lemma) ? shard[lemma] : undefined;
    if (!entries?.length) continue;
    const [tag, , ...definitions] = entries[0]!;
    return {
      lemma,
      partOfSpeech: POS[tag] ?? 'noun',
      definitions,
      ambiguous: entries.length > 1 || entries[0]![1] > 1,
    };
  }
  return null;
}
