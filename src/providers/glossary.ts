import { GLOSSARY, type GlossaryEntry } from '../data/glossary';
import type { Direction } from '../core/types';
import { englishLemmas, matchTurkishStem, normalize, pluralizeEnglish, tokenize } from '../core/text';

const spaced = (text: string): string => text.replaceAll('-', ' ');
const byEnglish = new Map<string, GlossaryEntry[]>();
const turkishTerms: Array<{ term: string; entry: GlossaryEntry }> = [];
let longestPhrase = 1;
for (const entry of GLOSSARY) {
  const key = spaced(normalize(entry.en, 'en'));
  byEnglish.set(key, [...(byEnglish.get(key) ?? []), entry]);
  longestPhrase = Math.max(longestPhrase, key.split(' ').length);
  for (const term of entry.trTerms ?? [entry.tr]) turkishTerms.push({ term: normalize(term, 'tr'), entry });
}
turkishTerms.sort((a, b) => b.term.length - a.term.length);

export const glossaryById = (id: string): GlossaryEntry | undefined => GLOSSARY.find((g) => g.id === id);

export interface GlossaryHit {
  lemma: string;
  entries: GlossaryEntry[];
  surfaceTranslation: string | null;
}

export function supportsGlossary({ sourceLang, targetLang }: Direction): boolean {
  return (sourceLang === 'en' && targetLang === 'tr') || (sourceLang === 'tr' && targetLang === 'en');
}

function findEnglish(surface: string): GlossaryHit | null {
  for (const lemma of englishLemmas(spaced(normalize(surface, 'en')))) {
    const entries = byEnglish.get(lemma);
    if (entries) return { lemma: entries[0]!.en, entries, surfaceTranslation: null };
  }
  return null;
}

function findTurkish(surface: string): GlossaryHit | null {
  const norm = normalize(surface, 'tr');
  for (const { term, entry } of turkishTerms) {
    const match = matchTurkishStem(norm, term);
    if (!match) continue;
    const entries = turkishTerms.filter((t) => t.term === term).map((t) => t.entry);
    const noun = match.plural ? pluralizeEnglish(entry.en) : entry.en;
    const preposition = { locative: 'in', ablative: 'from', dative: 'to' };
    const surfaceTranslation =
      entry.pos !== 'noun' ? null
      : match.grammaticalCase ? `${preposition[match.grammaticalCase]} the ${noun}`
      : match.plural ? noun
      : null;
    return { lemma: term, entries: [...new Set(entries)], surfaceTranslation };
  }
  return null;
}

export function findInGlossary(surface: string, sourceLang: string): GlossaryHit | null {
  return sourceLang === 'en' ? findEnglish(surface) : sourceLang === 'tr' ? findTurkish(surface) : null;
}

/** Orders meanings by evidence in the sentence. `matched` only when one meaning clearly leads. */
export function rankByContext(
  entries: readonly GlossaryEntry[], surface: string, sentence: string | null, lang: string,
): { ranked: GlossaryEntry[]; matched: boolean } {
  if (!sentence) return { ranked: [...entries], matched: false };
  const own = new Set(tokenize(surface, lang).map((t) => normalize(t.text, lang)));
  const words = tokenize(sentence, lang).map((t) => normalize(t.text, lang)).filter((w) => !own.has(w));
  const scored = entries
    .map((entry) => ({ entry, score: entry.cues.filter((cue) => words.some((w) => (cue.length > 3 ? w.startsWith(cue) : w === cue))).length }))
    .sort((a, b) => b.score - a.score);
  const matched = scored[0]!.score > 0 && scored[0]!.score > (scored[1]?.score ?? 0);
  return { ranked: scored.map((s) => s.entry), matched };
}

/** Finds a longer known phrase around the selection, e.g. "consistency" inside "eventual consistency". */
export function suggestPhrase(surface: string, sentence: string | null, sourceLang: string): string | null {
  if (!sentence || sourceLang !== 'en') return null;
  const tokens = tokenize(sentence, sourceLang);
  const norm = normalize(surface, sourceLang);
  const size = tokenize(surface, sourceLang).length;
  for (let n = longestPhrase; n > size; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const text = sentence.slice(tokens[i]!.start, tokens[i + n - 1]!.end);
      if (/[.,;:!?()]/.test(text) || !` ${normalize(text, sourceLang)} `.includes(` ${norm} `)) continue;
      const hit = findEnglish(text);
      if (hit && tokenize(hit.lemma, sourceLang).length === n) return text;
    }
  }
  return null;
}
