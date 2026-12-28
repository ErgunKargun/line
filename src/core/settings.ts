import { z } from 'zod';
import type { DirectionPrefs } from './language';
import { PROVIDER_IDS, PROVIDERS, type ProviderId } from './online-providers';

export const CARD_FIELDS = ['partOfSpeech', 'translation', 'learningDefinition', 'sourceExplanation', 'contextNote', 'example'] as const;
export type CardField = (typeof CARD_FIELDS)[number];

const lang = z.string().regex(/^[a-z]{2,3}$/);
const defaultFields = CARD_FIELDS.map((id) => ({ id, visible: id !== 'example' }));

const modelChoice = z.object({
  word: z.string().max(200).default(''),
  summary: z.string().max(200).default(''),
  /** USD per token: from the provider's public list, or typed by the user. */
  pricing: z.record(z.string(), z.object({ prompt: z.number().min(0), completion: z.number().min(0) })).default({}),
});
export type ModelChoice = z.infer<typeof modelChoice>;

/** Until 0.5 OpenRouter was the only provider and its models sat directly in `online`. */
function nestModels(raw: unknown): unknown {
  const old = z.looseObject({ wordModel: z.string().default(''), summaryModel: z.string().default(''), pricing: z.unknown() }).safeParse(raw);
  if (!old.success || old.data.models || !(old.data.wordModel || old.data.summaryModel)) return raw;
  const { wordModel: word, summaryModel: summary, pricing, ...rest } = old.data;
  return { ...rest, models: { openrouter: { word, summary, pricing } } };
}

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
  /** Both languages of the reader, the language of the article, or one language. */
  summaryLang: z.union([z.enum(['both', 'source']), lang]).default('both'),
  /** Who writes summaries: the user's own provider or the Satır membership. Null until the user picks one. */
  summarySource: z.enum(['key', 'member']).nullable().default(null),
  /** Lets sentences and page addresses leave with the synced words. */
  syncContext: z.boolean().default(false),
  online: z.preprocess(nestModels, z
    .object({
      enabled: z.boolean().default(false),
      provider: z.enum(PROVIDER_IDS).default('openrouter'),
      sendSentence: z.boolean().default(false),
      allowDataCollection: z.boolean().default(false),
      models: z.partialRecord(z.enum(PROVIDER_IDS), modelChoice).default({}),
      monthlyBudgetUsd: z.number().min(0).max(1000).default(1),
      dailyRequests: z.number().int().min(1).max(5000).default(200),
    })
    .prefault({})),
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

/** The models of the chosen provider; before the user picks any, its inexpensive starting model. */
export function modelsFor({ provider, models }: { provider: ProviderId; models: Settings['online']['models'] }): ModelChoice {
  const { start } = PROVIDERS[provider];
  return models[provider] ?? (start ? { word: start.model, summary: start.model, pricing: { [start.model]: start.price } } : { word: '', summary: '', pricing: {} });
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
