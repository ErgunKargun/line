import type { NotebookEntry } from '../db/store';
import { DAY, learningStatus, type LearningStatus } from './srs';

export interface Filters {
  query: string;
  lang: string;
  since: 'any' | 'today' | 'week' | 'month';
  host: string;
  status: 'any' | LearningStatus;
}
export const NO_FILTERS: Filters = { query: '', lang: 'any', since: 'any', host: 'any', status: 'any' };

/** Folds case and marks for both Turkish and English, so "Istek", "İSTEK" and "istek" meet. */
export const fold = (text: string): string =>
  text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

export function filterEntries(entries: readonly NotebookEntry[], f: Filters, now: number): NotebookEntry[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const since = { any: 0, today: midnight, week: now - 7 * DAY, month: now - 30 * DAY }[f.since];
  return entries.filter(({ word, senses, encounters }) => {
    if (f.lang !== 'any' && word.sourceLang !== f.lang) return false;
    if (f.status !== 'any' && learningStatus(word.review) !== f.status) return false;
    if (since && !encounters.some((e) => e.lastAt >= since)) return false;
    if (f.host !== 'any' && !encounters.some((e) => e.host === f.host)) return false;
    if (!words.length) return true;
    const text = fold([
      word.surface, word.lemma, word.note,
      ...senses.flatMap((s) => [s.translation ?? '', s.domain ?? '', ...s.definitions.map((d) => d.text)]),
      ...encounters.flatMap((e) => [e.surface, e.sentence ?? '', e.docTitle]),
    ].join('\n'));
    return words.every((w) => text.includes(w));
  });
}
