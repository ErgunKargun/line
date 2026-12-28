import type { Availability } from '../providers/chrome-ai';

export interface PairSupport {
  sourceLang: string;
  targetLang: string;
  glossary: boolean;
  wordnet: boolean;
  chrome: Availability;
  online: boolean;
}

/** A direction is usable when something can produce a translation. Definitions alone do not count. */
export const isUsable = (p: PairSupport): boolean => p.glossary || p.online || p.chrome !== 'unavailable';

export async function pairSupport(
  sourceLang: string, targetLang: string, online: boolean, chrome: (s: string, t: string) => Promise<Availability>,
): Promise<PairSupport> {
  return {
    sourceLang, targetLang, online,
    glossary: (sourceLang === 'en' && targetLang === 'tr') || (sourceLang === 'tr' && targetLang === 'en'),
    wordnet: sourceLang === 'en' || targetLang === 'en',
    chrome: await chrome(sourceLang, targetLang),
  };
}
