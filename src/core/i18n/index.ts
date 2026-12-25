import { en } from './en';
import { tr, type MessageKey } from './tr';

export type { MessageKey };
export type UiLang = 'tr' | 'en';
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export const catalogs: Record<UiLang, Record<MessageKey, string>> = { tr, en };

export const translator = (lang: UiLang): Translate => (key, values) =>
  catalogs[lang][key].replace(/\{(\w+)\}/g, (whole, name: string) => (values && name in values ? String(values[name]) : whole));
