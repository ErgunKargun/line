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

/** The user's own decisions at the last agreement. Comparing with it shows which side changed what. */
export interface SyncBase {
  note: string;
  difficult: boolean;
  /** Encounter id → meaning and how it was found. */
  choices: Record<string, string>;
  /** Meaning → when the user last corrected it. */
  meanings: Record<string, number>;
}

const choiceOf = (e: Pick<Encounter, 'senseId' | 'senseStatus'>, senses: ReadonlyArray<Pick<Sense, 'id' | 'senseKey'>>): string =>
  `${e.senseStatus}|${senses.find((s) => s.id === e.senseId)?.senseKey ?? ''}`;

export const syncBase = ({ word: { note, difficult }, encounters, senses }: Pick<SyncValue, 'word' | 'encounters' | 'senses'>): SyncBase => ({
  note, difficult, choices: Object.fromEntries(encounters.map((e) => [e.id, choiceOf(e, senses)])),
  meanings: Object.fromEntries(senses.map((s) => [s.senseKey, s.updatedAt])),
});

export interface SyncPlan {
  /** Changed only on the other device, so its value wins. */
  word: Partial<Pick<Word, 'note' | 'difficult'>>;
  /** Encounters whose meaning was changed only there, with the meaning's key. */
  choices: Array<{ encounter: Encounter; senseKey: string }>;
  /** Encounters deleted there and untouched here. */
  gone: string[];
  /** Encounters deleted here and untouched there. */
  dropped: string[];
}

/** Splits a two-sided change into the parts only one side made. What both sides changed is left to the ordinary merge. */
export function planJoin(base: SyncBase, local: WordRecords, incoming: WordRecords): SyncPlan {
  // A corrected meaning leaves its record 'chosen'. Other records of that meaning were not edited and may go.
  const corrected = (e: Encounter, senses: readonly Sense[]): boolean => {
    const meaning = e.senseStatus === 'chosen' ? senses.find((s) => s.id === e.senseId) : undefined;
    return meaning !== undefined && meaning.updatedAt !== base.meanings[meaning.senseKey];
  };
  const plan: SyncPlan = { word: {}, choices: [], gone: [], dropped: [] };
  if (local.word.note === base.note) plan.word.note = incoming.word.note;
  else if (incoming.word.note === base.note) plan.word.note = local.word.note;
  if (local.word.difficult === base.difficult) plan.word.difficult = incoming.word.difficult;
  else plan.word.difficult = local.word.difficult;
  const mine = new Map(local.encounters.map((e) => [e.id, e]));
  const theirs = new Map(incoming.encounters.map((e) => [e.id, e]));
  for (const [id, agreed] of Object.entries(base.choices)) {
    const here = mine.get(id);
    const there = theirs.get(id);
    const untouchedHere = here && choiceOf(here, local.senses) === agreed;
    const untouchedThere = there && choiceOf(there, incoming.senses) === agreed;
    if (!there && untouchedHere && !corrected(here, local.senses)) plan.gone.push(id);
    if (!here && untouchedThere && !corrected(there, incoming.senses)) plan.dropped.push(id);
    if (there && untouchedHere && !untouchedThere) plan.choices.push({ encounter: there, senseKey: incoming.senses.find((s) => s.id === there.senseId)?.senseKey ?? '' });
  }
  return plan;
}
