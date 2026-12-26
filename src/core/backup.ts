import { z } from 'zod';
import { settingsSchema } from './settings';

/** 2: an encounter synced without its page has an empty docKey. */
export const BACKUP_FORMAT = 2;

const text = z.string().max(4000);
const id = z.string().min(1).max(100);
const time = z.number().int().nonnegative();
const source = z.enum(['manual', 'glossary', 'dictionary', 'wordnet', 'chrome-translator', 'openrouter']);
const lang = z.string().regex(/^[a-z]{2,3}$/);

export const word = z.object({
  id, key: text, sourceLang: lang, targetLang: lang, normalized: text.min(1), surface: text, lemma: text, note: z.string().max(20_000), difficult: z.boolean(),
  review: z.object({ step: z.number().int().min(0).max(6), dueAt: time.nullable(), lastAt: time.nullable(), reps: z.number().int().min(0), lapses: z.number().int().min(0) }),
  createdAt: time, updatedAt: time,
});
export const sense = z.object({
  id, wordId: id, senseKey: text, translation: text.nullable(), translationSource: source.nullable(),
  definitions: z.array(z.object({ lang, text, source })).max(12), partOfSpeech: text.nullable(), domain: text.nullable(),
  alternatives: z.array(z.object({ translation: text, cue: text })).max(12), metaSource: source.nullable(), createdAt: time, updatedAt: time,
});
const errorCode = z.enum([
  'no_key', 'no_model', 'no_permission', 'offline', 'timeout', 'cancelled', 'unauthorized', 'credits', 'rate_limited',
  'no_endpoint', 'invalid_schema', 'provider_down', 'budget', 'quota', 'interrupted',
]);
export const encounter = z.object({
  id, wordId: id, senseId: id.nullable(), senseStatus: z.enum(['matched', 'general', 'ambiguous', 'chosen', 'unresolved']),
  docKey: z.string().max(4000).regex(/^(https?:\/\/|$)/), docTitle: text, host: z.string().max(260), surface: text, contextKey: text, sentence: text.nullable(),
  quote: z.object({ prefix: text, exact: text, suffix: text }).nullable(),
  contextNote: z.object({ text, source }).nullable(), surfaceTranslation: text.nullable(), selectionCount: z.number().int().min(1),
  enrichment: z.object({ state: z.enum(['pending', 'sent', 'done', 'partial', 'uncertain', 'failed']), error: errorCode.nullable(), attemptId: z.string().nullable() }),
  createdAt: time, lastAt: time,
});
export const review = z.object({ id, wordId: id, grade: z.enum(['again', 'hard', 'good']), at: time });

export const backupSchema = z.object({
  app: z.literal('satir'),
  format: z.union([z.literal(1), z.literal(BACKUP_FORMAT)]),
  exportedAt: z.string(),
  settings: settingsSchema.optional(),
  words: z.array(word).max(200_000),
  senses: z.array(sense).max(400_000),
  encounters: z.array(encounter).max(1_000_000),
  reviews: z.array(review).max(2_000_000),
});
export type Backup = z.infer<typeof backupSchema>;

export type BackupProblem = 'not_json' | 'not_satir' | 'newer_format' | 'invalid';

export function parseBackup(raw: string): { ok: true; data: Backup } | { ok: false; problem: BackupProblem; detail?: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, problem: 'not_json' };
  }
  const head = z.object({ app: z.string(), format: z.number() }).safeParse(json);
  if (!head.success || head.data.app !== 'satir') return { ok: false, problem: 'not_satir' };
  if (head.data.format > BACKUP_FORMAT) return { ok: false, problem: 'newer_format' };
  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) return { ok: false, problem: 'invalid', detail: parsed.error.issues[0]?.path.join('.') };
  const words = new Set(parsed.data.words.map((w) => w.id));
  const senses = new Map(parsed.data.senses.map((s) => [s.id, s.wordId]));
  const consistent =
    parsed.data.senses.every((s) => words.has(s.wordId)) &&
    parsed.data.encounters.every((e) => words.has(e.wordId) && (e.senseId === null || senses.get(e.senseId) === e.wordId)) &&
    parsed.data.reviews.every((r) => words.has(r.wordId)) &&
    parsed.data.words.every((w) => w.key === `${w.sourceLang}|${w.targetLang}|${w.normalized}`);
  return consistent ? { ok: true, data: parsed.data } : { ok: false, problem: 'invalid', detail: 'references' };
}
