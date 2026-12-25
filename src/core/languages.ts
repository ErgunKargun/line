export interface LanguageOption {
  code: string;
  tr: string;
  en: string;
}

/** Languages offered in the pickers. Any BCP 47 code can be added here; capabilities are checked at run time. */
export const LANGUAGES: readonly LanguageOption[] = [
  { code: 'tr', tr: 'Türkçe', en: 'Turkish' },
  { code: 'en', tr: 'İngilizce', en: 'English' },
  { code: 'id', tr: 'Endonezce', en: 'Indonesian' },
  { code: 'de', tr: 'Almanca', en: 'German' },
  { code: 'es', tr: 'İspanyolca', en: 'Spanish' },
  { code: 'fr', tr: 'Fransızca', en: 'French' },
  { code: 'it', tr: 'İtalyanca', en: 'Italian' },
  { code: 'pt', tr: 'Portekizce', en: 'Portuguese' },
  { code: 'nl', tr: 'Felemenkçe', en: 'Dutch' },
  { code: 'pl', tr: 'Lehçe', en: 'Polish' },
  { code: 'ru', tr: 'Rusça', en: 'Russian' },
  { code: 'uk', tr: 'Ukraynaca', en: 'Ukrainian' },
  { code: 'ar', tr: 'Arapça', en: 'Arabic' },
  { code: 'ja', tr: 'Japonca', en: 'Japanese' },
  { code: 'ko', tr: 'Korece', en: 'Korean' },
  { code: 'zh', tr: 'Çince', en: 'Chinese' },
];

export function languageName(code: string, uiLang: 'tr' | 'en'): string {
  return LANGUAGES.find((l) => l.code === code)?.[uiLang] ?? code;
}
