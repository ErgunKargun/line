import { englishLemmas, normalize } from '../core/text';
import { lookUp } from './shards';

type Entries = Array<[tag: string, total: number, ...definitions: string[]]>;

const POS: Record<string, string> = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };
export interface WordNetHit {
  lemma: string;
  partOfSpeech: string;
  definitions: string[];
  /** Definitions grouped by part of speech, most frequent meaning first. */
  byPos: Record<string, string[]>;
  ambiguous: boolean;
}

const path = (lemma: string): string => `wordnet/${lemma.slice(0, 2).replace(/[^a-z]/g, '_').padEnd(2, '_')}.json`;

export async function findInWordNet(surface: string): Promise<WordNetHit | null> {
  for (const lemma of englishLemmas(normalize(surface, 'en'))) {
    if (!/^[a-z]/.test(lemma)) continue;
    const entries = await lookUp<Entries>(path(lemma), lemma);
    if (!entries?.length) continue;
    const [tag, , ...definitions] = entries[0]!;
    return {
      lemma,
      partOfSpeech: POS[tag] ?? 'noun',
      definitions,
      byPos: Object.fromEntries(entries.map(([t, , ...d]) => [POS[t] ?? 'noun', d])),
      ambiguous: entries.length > 1 || entries[0]![1] > 1,
    };
  }
  return null;
}
