import { z } from 'zod';
import type { ProviderId } from '../core/online-providers';
import { parseSettings, type Settings } from '../core/settings';

const SETTINGS = 'settings';
const keyName = (provider: ProviderId): string => `apiKey:${provider}`;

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

// Keys stay in memory-backed session storage, readable by extension pages and the worker only.
export async function loadApiKey(provider: ProviderId): Promise<string> {
  const name = keyName(provider);
  const value = (await chrome.storage.session.get(name))[name];
  return typeof value === 'string' ? value : '';
}
export const saveApiKey = (provider: ProviderId, key: string): Promise<void> =>
  key ? chrome.storage.session.set({ [keyName(provider)]: key }) : chrome.storage.session.remove(keyName(provider));

const ACCOUNT = 'account';
const accountSchema = z.object({
  token: z.string(), id: z.string(), email: z.string(), paidUntil: z.number().nullable(),
  triedAt: z.number().nullable(), syncedAt: z.number().nullable(),
  /** Words too large to sync. */
  skipped: z.number(),
  error: z.enum(['offline', 'no_permission', 'cancelled', 'signed_out', 'plan_required', 'notebook_full', 'newer_format', 'server_down']).nullable(),
});
export type Account = z.infer<typeof accountSchema>;

/** Kept across restarts, so sync goes on without a new sign-in. */
export async function loadAccount(): Promise<Account | null> {
  return accountSchema.safeParse((await chrome.storage.local.get(ACCOUNT))[ACCOUNT]).data ?? null;
}
export const saveAccount = (account: Account | null): Promise<void> =>
  account ? chrome.storage.local.set({ [ACCOUNT]: account }) : chrome.storage.local.remove(ACCOUNT);

/** Page scripts get neither area; they receive a reduced copy of the settings by message. */
export async function lockStorage(): Promise<void> {
  await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
}
