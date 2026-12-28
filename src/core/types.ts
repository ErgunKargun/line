/** `openrouter` stands for every AI provider. The value is older than the others and stays, because saved words and older versions use it. */
export type FieldSource = 'manual' | 'glossary' | 'dictionary' | 'wordnet' | 'chrome-translator' | 'openrouter';

/** Provider contract. Providers never return ids, page positions or source quotes. */
export interface Lookup {
  surface: string;
  lemma: string;
  sourceLang: string;
  targetLang: string;
  translation: string | null;
  definitions: Array<{ lang: string; text: string }>;
  partOfSpeech: string | null;
  domain: string | null;
  contextNote: string | null;
  alternatives: Array<{ translation: string; cue: string }>;
  ambiguous: boolean;
}

export interface Direction {
  sourceLang: string;
  targetLang: string;
}

export interface Definition {
  lang: string;
  text: string;
  source: FieldSource;
}

export interface ReviewState {
  step: number;
  dueAt: number | null;
  lastAt: number | null;
  reps: number;
  lapses: number;
}

export interface Word extends Direction {
  id: string;
  /** `${sourceLang}|${targetLang}|${normalized}` — unique. */
  key: string;
  normalized: string;
  surface: string;
  lemma: string;
  /** Personal note; never written by a provider. */
  note: string;
  difficult: boolean;
  review: ReviewState;
  createdAt: number;
  updatedAt: number;
}

export interface Sense {
  id: string;
  wordId: string;
  /** Stable identity of the meaning inside a word, e.g. `g:jitter.retry` or `t:kuyruk`. */
  senseKey: string;
  translation: string | null;
  translationSource: FieldSource | null;
  definitions: Definition[];
  partOfSpeech: string | null;
  domain: string | null;
  alternatives: Array<{ translation: string; cue: string }>;
  metaSource: FieldSource | null;
  createdAt: number;
  updatedAt: number;
}

/**
 * matched: chosen from evidence in this sentence · general: only known meaning, context not checked
 * ambiguous: several meanings fit · chosen: picked by the user · unresolved: no meaning yet
 */
export type SenseStatus = 'matched' | 'general' | 'ambiguous' | 'chosen' | 'unresolved';

export type EnrichmentState = 'pending' | 'sent' | 'done' | 'partial' | 'uncertain' | 'failed';

export interface Quote {
  prefix: string;
  exact: string;
  suffix: string;
}

export interface Encounter {
  id: string;
  wordId: string;
  senseId: string | null;
  senseStatus: SenseStatus;
  /** Address of the page; empty when the record came from another device that keeps pages to itself. */
  docKey: string;
  docTitle: string;
  host: string;
  surface: string;
  contextKey: string;
  sentence: string | null;
  quote: Quote | null;
  contextNote: { text: string; source: FieldSource } | null;
  /** Meaning of the inflected form, e.g. "kuyrukta" → "in the queue". */
  surfaceTranslation: string | null;
  selectionCount: number;
  enrichment: { state: EnrichmentState; error: ProviderErrorCode | null; attemptId: string | null };
  createdAt: number;
  lastAt: number;
}

export type Grade = 'again' | 'hard' | 'good';

export interface ReviewLog {
  id: string;
  wordId: string;
  grade: Grade;
  at: number;
}

export type ProviderErrorCode =
  | 'no_key'
  | 'no_model'
  | 'no_permission'
  | 'offline'
  | 'timeout'
  | 'cancelled'
  | 'unauthorized'
  | 'credits'
  | 'rate_limited'
  | 'no_endpoint'
  | 'invalid_schema'
  | 'provider_down'
  | 'budget'
  | 'quota'
  | 'interrupted';

export interface SenseOption {
  /** `s:<senseId>` notebook sense, `g:<glossaryId>`, or `a:<index>` provider alternative. */
  ref: string;
  translation: string;
  cue: string;
  origin: 'notebook' | 'glossary' | 'provider';
}

export interface CardModel extends Direction {
  wordId: string | null;
  encounterId: string | null;
  saved: boolean;
  surface: string;
  lemma: string;
  partOfSpeech: string | null;
  domain: string | null;
  translation: { text: string; source: FieldSource } | null;
  surfaceTranslation: string | null;
  /** Definition in the language being learned. */
  learningDefinition: Definition | null;
  moreDefinitions: Definition[];
  /** Explanation in the source language when it differs from the learning language. */
  sourceExplanation: Definition | null;
  contextNote: { text: string; source: FieldSource } | null;
  example: string | null;
  senseStatus: SenseStatus;
  options: SenseOption[];
  selectionCount: number;
  enrichment: { state: EnrichmentState; error: ProviderErrorCode | null };
  flipped: Direction | null;
  suggestedPhrase: string | null;
  /** The meaning shown belongs to another context (known word seen elsewhere). */
  fromOtherContext: boolean;
}

/** What the reader reports about a selection. */
export interface SelectionInput {
  surface: string;
  sentence: string | null;
  quote: Quote | null;
  declaredLang: string | null;
  detectedLang: string | null;
  url: string;
  title: string;
  direction?: Direction | undefined;
}
