import { parseSettings, type Settings } from '../core/settings';

const SETTINGS = 'settings';
const API_KEY = 'openrouterKey';

export async function loadSettings(): Promise<Settings> {
  return parseSettings((await chrome.storage.local.get(SETTINGS))[SETTINGS]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = parseSettings({ ...(await loadSettings()), ...patch });
  await chrome.storage.local.set({ [SETTINGS]: next });
  return next;
}

export function onSettings(listener: (settings: Settings) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[SETTINGS]) listener(parseSettings(changes[SETTINGS].newValue));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

// The key stays in memory-backed session storage, readable by extension pages and the worker only.
export async function loadApiKey(): Promise<string> {
  const value = (await chrome.storage.session.get(API_KEY))[API_KEY];
  return typeof value === 'string' ? value : '';
}
export const saveApiKey = (key: string): Promise<void> =>
  key ? chrome.storage.session.set({ [API_KEY]: key }) : chrome.storage.session.remove(API_KEY);

/** Page scripts get neither area; they receive a reduced copy of the settings by message. */
export async function lockStorage(): Promise<void> {
  await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
}
