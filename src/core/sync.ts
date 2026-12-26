import { z } from 'zod';
import { encounter, review, sense, word } from './backup';
import type { Encounter, ReviewLog, Sense, Word } from './types';

/** Everything known about one word, as it travels between devices. Local ids of the word stay behind. */
export const syncValue = z.object({
  v: z.literal(1),
  word: word.omit({ id: true, key: true }),
  senses: z.array(sense.omit({ wordId: true })).max(1000),
  encounters: z.array(
    encounter.pick({ id: true, senseId: true, senseStatus: true, surface: true, surfaceTranslation: true, selectionCount: true, createdAt: true, lastAt: true })
      // Null when the sending device keeps sentences and addresses to itself.
      .extend({ page: encounter.pick({ docKey: true, docTitle: true, host: true, contextKey: true, sentence: true, quote: true, contextNote: true }).nullable() }),
  ).max(5000),
  reviews: z.array(review.omit({ wordId: true })).max(20_000),
});
export type SyncValue = z.infer<typeof syncValue>;

export interface WordRecords {
  word: Word;
  senses: Sense[];
  encounters: Encounter[];
  reviews: ReviewLog[];
}

export function toSyncValue({ word: { id: _id, key: _key, ...rest }, senses, encounters, reviews }: WordRecords, withPages: boolean): SyncValue {
  return {
    v: 1,
    word: rest,
    senses: senses.map(({ wordId: _, ...s }) => s),
    encounters: encounters.map((e) => ({
      id: e.id, senseId: e.senseId, senseStatus: e.senseStatus, surface: e.surface, surfaceTranslation: e.surfaceTranslation,
      selectionCount: e.selectionCount, createdAt: e.createdAt, lastAt: e.lastAt,
      page: withPages && e.docKey
        ? { docKey: e.docKey, docTitle: e.docTitle, host: e.host, contextKey: e.contextKey, sentence: e.sentence, quote: e.quote, contextNote: e.contextNote }
        : null,
    })),
    reviews: reviews.map(({ wordId: _, ...r }) => r),
  };
}

/** Turns a received value into local records. Page details this device already has are kept when the sender left them out. */
export function fromSyncValue(value: SyncValue, wordId: string, local: readonly Encounter[], storeSentences: boolean): WordRecords {
  const { sourceLang, targetLang, normalized } = value.word;
  const mine = new Map(local.map((e) => [e.id, e]));
  const complete = new Set(value.senses.filter((s) => s.translation && s.definitions.length).map((s) => s.id));
  return {
    word: { ...value.word, id: wordId, key: `${sourceLang}|${targetLang}|${normalized}` },
    senses: value.senses.map((s) => ({ ...s, wordId })),
    encounters: value.encounters.map(({ page, ...e }) => {
      const old = mine.get(e.id);
      const from = page ?? old;
      return {
        ...e, wordId, docKey: from?.docKey ?? '', docTitle: from?.docTitle ?? '', host: from?.host ?? '', contextKey: from?.contextKey ?? e.id,
        sentence: storeSentences ? (page?.sentence ?? old?.sentence ?? null) : null,
        quote: storeSentences ? (page?.quote ?? old?.quote ?? null) : null,
        contextNote: from?.contextNote ?? null,
        // A received record must never start a request on this device.
        enrichment: old?.enrichment ?? { state: e.senseId && complete.has(e.senseId) ? 'done' : 'partial', error: null, attemptId: null },
      };
    }),
    reviews: value.reviews.map((r) => ({ ...r, wordId })),
  };
}

/** True when the first value holds page details the second one lacks, so sending it again would help other devices. */
export function addsPages(value: SyncValue, to: SyncValue): boolean {
  const there = new Map(to.encounters.map((e) => [e.id, e.page]));
  return value.encounters.some((e) => {
    const page = there.get(e.id);
    return e.page !== null && (!page || (e.page.sentence !== null && page.sentence === null));
  });
}
