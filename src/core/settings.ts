import { z } from 'zod';
import type { DirectionPrefs } from './language';

export const CARD_FIELDS = ['partOfSpeech', 'translation', 'learningDefinition', 'sourceExplanation', 'contextNote', 'example'] as const;
export type CardField = (typeof CARD_FIELDS)[number];

const lang = z.string().regex(/^[a-z]{2,3}$/);
const defaultFields = CARD_FIELDS.map((id) => ({ id, visible: id !== 'example' }));

export const settingsSchema = z.object({
  version: z.literal(1).default(1),
  uiLang: z.enum(['tr', 'en']).default('tr'),
  nativeLang: lang.default('tr'),
  learningLangs: z.array(lang).min(1).default(['en']),
  activeLearning: lang.default('en'),
  sourceMode: z.enum(['auto', 'manual']).default('auto'),
  manualSource: lang.default('en'),
  trigger: z
    .object({ action: z.enum(['save', 'ask']).default('save'), modifier: z.enum(['none', 'alt', 'shift', 'ctrl']).default('none') })
    .prefault({}),
  cardFields: z.array(z.object({ id: z.enum(CARD_FIELDS), visible: z.boolean() })).default(defaultFields),
  hoverDelay: z.number().int().min(200).max(300).default(250),
  previewUnsaved: z.boolean().default(false),
  inlineCode: z.boolean().default(false),
  highlightKnown: z.boolean().default(true),
  fadeLearned: z.boolean().default(false),
  storeSentences: z.boolean().default(true),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  blocklist: z.array(z.string().max(253)).max(1000).default([]),
  siteDirections: z.record(z.string(), z.object({ sourceLang: lang, targetLang: lang })).default({}),
  /** Chrome's on-device summary; off until the user turns it on. */
  localSummary: z.boolean().default(false),
  /** Lets sentences and page addresses leave with the synced words. */
  syncContext: z.boolean().default(false),
  online: z
    .object({
      enabled: z.boolean().default(false),
      sendSentence: z.boolean().default(false),
      allowDataCollection: z.boolean().default(false),
      wordModel: z.string().max(200).default(''),
      summaryModel: z.string().max(200).default(''),
      monthlyBudgetUsd: z.number().min(0).max(1000).default(1),
      dailyRequests: z.number().int().min(1).max(5000).default(200),
      /** USD per token, copied from the public model list when the user loads it. */
      pricing: z.record(z.string(), z.object({ prompt: z.number(), completion: z.number() })).default({}),
    })
    .prefault({}),
});

export type Settings = z.infer<typeof settingsSchema>;

export function parseSettings(raw: unknown): Settings {
  const parsed = settingsSchema.safeParse(raw ?? {});
  const s = parsed.success ? parsed.data : settingsSchema.parse({});
  // Keep the language fields consistent whatever was stored.
  const learningLangs = [...new Set(s.learningLangs.filter((l) => l !== s.nativeLang))];
  if (!learningLangs.length) learningLangs.push(s.nativeLang === 'en' ? 'tr' : 'en');
  const activeLearning = learningLangs.includes(s.activeLearning) ? s.activeLearning : learningLangs[0]!;
  const seen = new Set(s.cardFields.map((f) => f.id));
  const cardFields = [...new Map([...s.cardFields, ...defaultFields.filter((f) => !seen.has(f.id))].map((f) => [f.id, f])).values()];
  return { ...s, learningLangs, activeLearning, cardFields };
}

export const directionPrefs = (s: Settings): DirectionPrefs => ({
  nativeLang: s.nativeLang,
  learningLangs: s.learningLangs,
  activeLearning: s.activeLearning,
});

/** The part of the settings a page script needs. Provider and site data stay behind. */
export type ReaderSettings = Pick<
  Settings,
  'uiLang' | 'theme' | 'trigger' | 'cardFields' | 'hoverDelay' | 'previewUnsaved' | 'inlineCode' | 'highlightKnown' | 'fadeLearned'
>;
export const readerSettings = (s: Settings): ReaderSettings => ({
  uiLang: s.uiLang, theme: s.theme, trigger: s.trigger, cardFields: s.cardFields, hoverDelay: s.hoverDelay,
  previewUnsaved: s.previewUnsaved, inlineCode: s.inlineCode, highlightKnown: s.highlightKnown, fadeLearned: s.fadeLearned,
});
