/**
 * Chrome's built-in Translator. Exists only in some documents of some Chrome builds, never in the worker,
 * so every call starts with a feature check.
 */
export type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface TranslatorInstance {
  translate(text: string): Promise<string>;
  destroy(): void;
}
interface TranslatorApi {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>;
  create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: EventTarget) => void }): Promise<TranslatorInstance>;
}

const api = (): TranslatorApi | null => (globalThis as { Translator?: TranslatorApi }).Translator ?? null;

export async function translatorAvailability(sourceLanguage: string, targetLanguage: string): Promise<Availability> {
  if (sourceLanguage === targetLanguage) return 'unavailable';
  return (await api()?.availability({ sourceLanguage, targetLanguage }).catch(() => null)) ?? 'unavailable';
}

/** Call directly from a click: Chrome requires user activation for the download. */
export async function downloadTranslator(sourceLanguage: string, targetLanguage: string, onProgress: (percent: number) => void): Promise<void> {
  const translator = api();
  if (!translator) throw new Error('unavailable');
  const instance = await translator.create({
    sourceLanguage, targetLanguage,
    monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress(Math.round((e as ProgressEvent).loaded * 100))),
  });
  instance.destroy();
}

/** Translates only when the pair is already on the device; never triggers a download. */
export async function translateLocally(text: string, sourceLanguage: string, targetLanguage: string): Promise<string | null> {
  if ((await translatorAvailability(sourceLanguage, targetLanguage)) !== 'available') return null;
  const instance = await api()!.create({ sourceLanguage, targetLanguage });
  try {
    return (await instance.translate(text)).trim() || null;
  } finally {
    instance.destroy();
  }
}

interface DetectorInstance {
  detect(text: string): Promise<Array<{ detectedLanguage: string; confidence: number }>>;
}
interface DetectorApi {
  availability(): Promise<Availability>;
  create(): Promise<DetectorInstance>;
}
let detector: Promise<DetectorInstance | null> | null = null;

/** Chrome's LanguageDetector when its model is already on the device; null otherwise. Never starts a download. */
export async function detectWithModel(text: string): Promise<string | null> {
  const found = (globalThis as { LanguageDetector?: DetectorApi }).LanguageDetector;
  if (!found) return null;
  detector ??= found.availability().then((a) => (a === 'available' ? found.create() : null)).catch(() => null);
  const top = (await (await detector)?.detect(text))?.[0];
  return top && top.confidence >= 0.6 ? top.detectedLanguage : null;
}
