import type { Direction } from '../core/types';
import { englishLemmas, matchTurkishStem, matchTurkishVerb, normalize, tokenize } from '../core/text';
import { findInWordNet, type WordNetHit } from './wordnet';
import { lookUp } from './shards';

/** General English ↔ Turkish dictionary derived from Wiktionary; see public/dictionary/LICENSE.txt. */
type RawSense = [pos: string, translation: string, gloss?: string];
/** Trust: 2 translation table, 1 reversed Turkish entry, 0 explanation written in Turkish. */
type EnglishEntry = [headword: string, trust: 0 | 1 | 2, senses: RawSense[]];

export interface DictionarySense {
  partOfSpeech: string;
  translation: string;
  /** Short English description of this meaning. */
  gloss: string | null;
}
export interface DictionaryHit {
  lemma: string;
  trust: 0 | 1 | 2;
  senses: DictionarySense[];
}

const path = (lang: string, word: string): string =>
  `dictionary/${lang}/${[...word.slice(0, 2)].map((c) => (/\p{L}/u.test(c) ? c.codePointAt(0)!.toString(36) : '_')).join('-')}.json`;
const toSense = ([partOfSpeech, translation, gloss]: RawSense): DictionarySense => ({
  partOfSpeech, translation, gloss: gloss?.replace(/^\d+\.\s*/, '').replace(/\s*—\s*see also.*$/i, '').trim() || null,
});

export const supportsDictionary = ({ sourceLang, targetLang }: Direction): boolean =>
  (sourceLang === 'en' && targetLang === 'tr') || (sourceLang === 'tr' && targetLang === 'en');

async function findEnglish(lemmas: readonly string[]): Promise<DictionaryHit | null> {
  let best: DictionaryHit | null = null;
  for (const lemma of lemmas) {
    const entry = await lookUp<EnglishEntry>(path('en', lemma), lemma);
    if (!entry) continue;
    // "-er" and "-est" lead back to a base form only in comparisons: "colder" is cold, "scheduler" is not schedule.
    const compared = lemma !== lemmas[0] && /(er|est)$/.test(lemmas[0]!);
    const senses = entry[2].map(toSense).filter((s) => !compared || s.partOfSpeech === 'adjective' || s.partOfSpeech === 'adverb');
    if (senses.length && (!best || entry[1] > best.trust)) best = { lemma: entry[0], trust: entry[1], senses };
    if (best?.trust === 2) break;
  }
  return best;
}

const HARDEN: Record<string, string> = { ğ: 'k', b: 'p', c: 'ç', d: 't' };

/** Tries the written form, then ever shorter stems that a known suffix can complete. */
async function findTurkish(form: string): Promise<DictionaryHit | null> {
  const get = async (lemma: string): Promise<DictionaryHit | null> => {
    const senses = await lookUp<RawSense[]>(path('tr', lemma), lemma);
    return senses ? { lemma, trust: 2, senses: senses.map(toSense) } : null;
  };
  const exact = await get(form);
  if (exact || form.includes(' ')) return exact;
  // Noun endings are stricter than the verb patterns, so they are tried first at every length.
  for (let n = form.length - 1; n >= 2; n--) {
    const stem = form.slice(0, n);
    const hard = HARDEN[stem.at(-1)!];
    for (const noun of hard ? [stem, stem.slice(0, -1) + hard] : [stem]) {
      const hit = matchTurkishStem(form, noun) && (await get(noun));
      // Case and plural endings point to a noun: "komşular" is neighbours, not adjacent.
      if (hit) return { ...hit, senses: [...hit.senses].sort((a, b) => Number(b.partOfSpeech === 'noun') - Number(a.partOfSpeech === 'noun')) };
    }
  }
  for (let n = form.length - 1; n >= 2; n--) {
    for (const verb of matchTurkishVerb(form, form.slice(0, n))) {
      const hit = await get(verb);
      if (hit) return hit;
    }
  }
  return null;
}

/** Base forms of a word or phrase; in a phrase either end can carry the ending ("gave up", "traffic jams"). */
function phraseLemmas(phrase: string): string[] {
  const [first = '', ...rest] = phrase.split(' ');
  return rest.length ? [...new Set([...englishLemmas(phrase), ...englishLemmas(first).map((l) => [l, ...rest].join(' '))])] : englishLemmas(phrase);
}

export async function findInDictionary(surface: string, sourceLang: string): Promise<DictionaryHit | null> {
  const norm = normalize(surface, sourceLang);
  if (sourceLang === 'en') return findEnglish(phraseLemmas(norm));
  return sourceLang === 'tr' ? findTurkish(norm) : null;
}

const BEFORE_VERB = new Set("to will would can could may might must should shall not don't doesn't didn't i you we they let".split(' '));
const BEFORE_NOUN = new Set('a an the my your his her its our their this that these those some any no every each of'.split(' '));
const LINKING = new Set('is are was were be been and or but in on at of for with to from by as that which who than when if'.split(' '));
const contentWords = (text: string): string[] => (text.toLowerCase().match(/[a-z]{4,}/g) ?? []);
const related = (a: string, b: string): boolean => a.slice(0, 5) === b.slice(0, 5);

/** Reorders meanings by simple evidence in the sentence. It never claims certainty; other meanings stay on the card. */
export function orderSenses(hit: DictionaryHit, surface: string, sentence: string | null, lang: string): DictionarySense[] {
  if (lang !== 'en' || !sentence) return hit.senses;
  const tokens = tokenize(sentence, lang);
  const norm = normalize(surface, lang);
  const at = tokens.findIndex((t) => normalize(t.text, lang) === norm);
  const before = at > 0 ? tokens[at - 1]!.text.toLowerCase().replace('’', "'") : '';
  const next = tokens[at + 1];
  const joined = at >= 0 && next !== undefined && sentence.slice(tokens[at]!.end, next.start) === ' ' && !LINKING.has(next.text.toLowerCase());
  const has = (pos: string) => hit.senses.some((s) => s.partOfSpeech === pos);
  const hint =
    BEFORE_NOUN.has(before) ? (joined && has('adjective') ? 'adjective' : 'noun')
    : BEFORE_VERB.has(before) || (norm !== hit.lemma.toLowerCase() && /(ed|ing)$/.test(norm)) ? 'verb'
    : null;
  const words = contentWords(sentence).filter((w) => !related(w, norm));
  const score = (s: DictionarySense) => (s.partOfSpeech === hint ? 2 : 0) + contentWords(s.gloss ?? '').filter((g) => words.some((w) => related(w, g))).length;
  return hit.senses.map((s) => ({ s, n: score(s) })).sort((a, b) => b.n - a.n).map((x) => x.s);
}

/** Short descriptions of other English words with the same Turkish meaning; they identify a meaning that has none itself. */
async function siblingGloss(translation: string): Promise<string> {
  const term = normalize(translation.split(/[,;]/)[0]!, 'tr');
  const siblings = (await lookUp<RawSense[]>(path('tr', term), term)) ?? [];
  return siblings.map(([, word, gloss = '']) => `${word} ${gloss}`).join(' ');
}

/**
 * English definitions for one meaning: the WordNet sentence that matches its short description, else the description.
 * `sure` is false when several definitions exist and nothing ties one of them to this meaning.
 */
export async function definitionsFor(
  sense: DictionarySense, englishWord: string, sourceLang: string,
): Promise<{ definitions: Array<{ text: string; source: 'wordnet' | 'dictionary' }>; sure: boolean }> {
  const wn: WordNetHit | null = await findInWordNet(englishWord).catch(() => null);
  const defs = wn?.byPos[sense.partOfSpeech] ?? [];
  const known = (list: string[]) => list.map((text) => ({ text, source: 'wordnet' as const }));
  if (!sense.gloss && defs.length < 2) return { definitions: known(defs), sure: true };
  const hint = contentWords(sense.gloss ?? (sourceLang === 'en' ? await siblingGloss(sense.translation) : '')).filter((w) => !related(w, englishWord));
  const scored = defs.map((d) => ({ d, n: contentWords(d).filter((w) => hint.some((g) => related(w, g))).length })).sort((a, b) => b.n - a.n);
  const clear = scored.length > 0 && scored[0]!.n > 0 && scored[0]!.n > (scored[1]?.n ?? 0);
  if (clear) return { definitions: known([scored[0]!.d]), sure: true };
  if (sense.gloss) return { definitions: [{ text: sense.gloss, source: 'dictionary' }], sure: true };
  return { definitions: known(scored.map((x) => x.d)), sure: false };
}

/** A longer dictionary phrase around the selection, e.g. "gave" inside "gave up". */
export async function dictionaryPhrase(surface: string, sentence: string | null, lang: string): Promise<string | null> {
  if (!sentence || lang !== 'en') return null;
  const tokens = tokenize(sentence, lang);
  const size = tokenize(surface, lang).length;
  const norm = normalize(surface, lang);
  if (LINKING.has(norm) || BEFORE_NOUN.has(norm)) return null;
  for (let n = 4; n > size; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const text = sentence.slice(tokens[i]!.start, tokens[i + n - 1]!.end);
      const phrase = normalize(text, lang);
      if (/[.,;:!?()]/.test(text) || !` ${phrase} `.includes(` ${norm} `)) continue;
      const hit = await findEnglish(phraseLemmas(phrase));
      if (hit?.trust === 2) return text;
    }
  }
  return null;
}
