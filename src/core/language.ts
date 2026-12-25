import type { Direction } from './types';
import { findInGlossary } from '../providers/glossary';

/** Canonical primary language ("en-GB" → "en"); null for malformed tags. */
export function primaryLang(tag: string | null | undefined): string | null {
  if (!tag) return null;
  try {
    const lang = new Intl.Locale(tag.trim().replaceAll('_', '-')).language;
    return lang === 'und' ? null : lang;
  } catch {
    return null;
  }
}

export interface LanguageEvidence {
  surface: string;
  sentence: string | null;
  /** Closest `lang` attribute. */
  declared: string | null;
  /** Result of an on-device detector for the sentence, when one ran. */
  detected: string | null;
}

const STOPWORDS: Record<string, Set<string>> = {
  en: new Set('the a an of to and in is are that when for with on as it this be by from can not or at between over'.split(' ')),
  tr: new Set('ve bir bu için ile da de olarak çok daha ne gibi kadar ise ya her en o ama sonra önce olan değil'.split(' ')),
  id: new Set('yang dan di untuk dengan pada ini itu tidak dari ke adalah akan oleh dalam bisa saat'.split(' ')),
  de: new Set('der die das und ist nicht ein eine zu mit von den auf für im wenn dem'.split(' ')),
  es: new Set('el la los las de que y en un una es por con para se no del'.split(' ')),
  fr: new Set('le la les des et est un une dans pour que qui ne pas sur du avec'.split(' ')),
};

export function guessByWords(text: string): string | null {
  const words = text.toLocaleLowerCase('tr').match(/\p{L}+/gu) ?? [];
  let best: string | null = null;
  let top = 1;
  for (const [lang, set] of Object.entries(STOPWORDS)) {
    const score = words.filter((w) => set.has(w)).length + (lang === 'tr' && /[ğşı]/.test(text) ? 2 : 0);
    if (score > top) [best, top] = [lang, score];
  }
  return best;
}

/** Combines the page, the nearest sentence, on-device detection and the term itself. */
export function detectSource(ev: LanguageEvidence): string | null {
  const score = new Map<string, number>();
  const add = (lang: string | null, points: number) => lang && score.set(lang, (score.get(lang) ?? 0) + points);
  add(primaryLang(ev.declared), 2);
  add(primaryLang(ev.detected), 2);
  if (ev.sentence) add(guessByWords(ev.sentence), 3);
  // An English term inside Turkish prose: the term is known in one language only.
  const en = findInGlossary(ev.surface, 'en');
  const tr = findInGlossary(ev.surface, 'tr');
  if (en && !tr) add('en', 8);
  if (tr && !en) add('tr', 8);
  if (/[ğşıİ]/.test(ev.surface)) add('tr', 8);
  return [...score].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export interface DirectionPrefs {
  nativeLang: string;
  learningLangs: readonly string[];
  activeLearning: string;
}

export function targetFor(sourceLang: string, prefs: DirectionPrefs): string {
  return sourceLang === prefs.nativeLang ? prefs.activeLearning : prefs.nativeLang;
}

/** The opposite reading offered by the one-click direction fix. */
export function flippedDirection(dir: Direction, prefs: DirectionPrefs): Direction | null {
  const sourceLang = dir.sourceLang === prefs.nativeLang ? prefs.activeLearning : prefs.nativeLang;
  if (sourceLang === dir.sourceLang) return null;
  return { sourceLang, targetLang: targetFor(sourceLang, prefs) };
}

/** Language the main definition should be written in. */
export function learningLangOf(dir: Direction, prefs: DirectionPrefs): string {
  if (prefs.learningLangs.includes(dir.sourceLang)) return dir.sourceLang;
  if (dir.targetLang !== prefs.nativeLang) return dir.targetLang;
  return prefs.activeLearning;
}
