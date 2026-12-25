import type { NotebookEntry } from '../db/store';
import { savedCard } from './card';
import type { Settings } from '../core/settings';
import { isDue } from '../core/srs';

export const ARTICLE_LIMIT = 5;
export const DUE_LIMIT = 20;

export interface Question {
  wordId: string;
  kind: 'blank' | 'produce' | 'definition';
  /** Text around the gap; the gaps sit between the parts. */
  parts: string[];
  prompt: string;
  promptLang: string;
  answer: string;
  answerLang: string;
  definition: { text: string; lang: string } | null;
  /** Native-language hint, or null when it would be the prompt itself. */
  translation: { text: string; lang: string } | null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits on every whole occurrence of the given words, whatever their case. */
export function blankOut(text: string, words: readonly string[], lang: string): string[] {
  const list = [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length).map(escape);
  if (!list.length) return [text];
  const flags = lang === 'tr' ? 'gu' : 'giu';
  return text.split(new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, flags));
}

export function buildQuestion(entry: NotebookEntry, docKey: string | null, settings: Settings): Question | null {
  const { word, encounters } = entry;
  const encounter = encounters.find((e) => e.docKey === docKey) ?? encounters[0];
  if (!encounter) return null;
  const card = savedCard(entry, encounter, settings);
  const base = { wordId: word.id, promptLang: word.sourceLang };
  const hide = (text: string, answer: string, lang: string) => blankOut(text, [answer, word.lemma, encounter.surface], lang).join('…');
  const definitionOf = (answer: string) => card.learningDefinition && { text: hide(card.learningDefinition.text, answer, card.learningDefinition.lang), lang: card.learningDefinition.lang };

  if (word.sourceLang === settings.nativeLang) {
    if (!card.translation) return null;
    return {
      ...base, kind: 'produce', parts: [], prompt: encounter.surface, answer: card.surfaceTranslation ?? card.translation.text, answerLang: word.targetLang,
      definition: definitionOf(card.translation.text), translation: null,
    };
  }
  const common = {
    ...base, prompt: '', answer: encounter.surface, answerLang: word.sourceLang, definition: definitionOf(encounter.surface),
    translation: card.translation && { text: card.translation.text, lang: word.targetLang },
  };
  const parts = encounter.sentence ? blankOut(encounter.sentence, [encounter.surface], word.sourceLang) : [];
  if (parts.length > 1) return { ...common, kind: 'blank', parts };
  // Without a stored sentence the definition becomes the question.
  return common.definition ? { ...common, kind: 'definition', parts: [], prompt: common.definition.text, promptLang: common.definition.lang, definition: null } : null;
}

/** Difficult words first, then the ones selected most often in this article. Viewing a card has no weight. */
export function articleWords(entries: readonly NotebookEntry[], docKey: string): NotebookEntry[] {
  const count = (e: NotebookEntry) => e.encounters.filter((x) => x.docKey === docKey).reduce((n, x) => n + x.selectionCount, 0);
  return entries.filter((e) => count(e) > 0).sort((a, b) => Number(b.word.difficult) - Number(a.word.difficult) || count(b) - count(a));
}

export const dueWords = (entries: readonly NotebookEntry[], now: number): NotebookEntry[] =>
  entries.filter((e) => isDue(e.word, now)).sort((a, b) => a.word.review.dueAt! - b.word.review.dueAt!);

export function questionsFor(entries: readonly NotebookEntry[], docKey: string | null, settings: Settings, limit: number): Question[] {
  return entries.flatMap((e) => buildQuestion(e, docKey, settings) ?? []).slice(0, limit);
}
