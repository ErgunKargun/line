import { z } from 'zod';
import { SERVER } from '../core/server';
import { syncValue, type SyncValue } from '../core/sync';

export type AccountErrorCode = 'offline' | 'no_permission' | 'cancelled' | 'signed_out' | 'plan_required' | 'notebook_full' | 'newer_format' | 'server_down';

export class AccountError extends Error {
  constructor(readonly code: AccountErrorCode) {
    super(code);
  }
}

const profile = z.object({ id: z.string().min(1), email: z.string(), paidUntil: z.number().nullable() });
export type Profile = z.infer<typeof profile>;
const pushed = z.object({ saved: z.array(z.object({ key: z.string(), rev: z.number().int() })), conflicts: z.array(z.string()) });
const page = z.object({ items: z.array(z.object({ key: z.string(), rev: z.number().int(), value: z.unknown() })), cursor: z.string().max(100), more: z.boolean() });

const base64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

async function call<T>(method: string, path: string, schema: z.ZodType<T> | null, options: { token?: string; body?: string } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(SERVER + path, {
      method, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { ...(options.token && { authorization: `Bearer ${options.token}` }) },
      ...(options.body !== undefined && { body: options.body }),
    });
  } catch {
    throw new AccountError('offline');
  }
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const code = z.object({ error: z.enum(['signed_out', 'plan_required', 'notebook_full']) }).safeParse(body).data?.error;
    throw new AccountError(code ?? 'server_down');
  }
  if (!schema) return undefined as T;
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AccountError('server_down');
  return parsed.data;
}

/** Google sign-in in Chrome's own window. The verifier never leaves the extension until the code is exchanged. */
export async function signIn(): Promise<string> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const url = `${SERVER}/auth/google?${new URLSearchParams({ extension: chrome.runtime.id, challenge }).toString()}`;
  // Chrome rejects when the window is closed and when the page cannot load, without telling them apart reliably.
  const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true }).catch(() => undefined);
  const code = back && new URL(back).searchParams.get('code');
  if (!code) throw new AccountError('cancelled');
  return (await call('POST', '/auth/session', z.object({ token: z.string().min(20).max(200) }), { body: JSON.stringify({ code, verifier }) })).token;
}

export const getProfile = (token: string): Promise<Profile> => call('GET', '/me', profile, { token });
export const signOut = (token: string): Promise<void> => call('DELETE', '/auth/session', null, { token });
export const deleteAccount = (token: string): Promise<void> => call('DELETE', '/me', null, { token });

export interface RemoteItem {
  key: string;
  rev: number;
  value: SyncValue | null;
}

export async function pull(token: string, cursor: string): Promise<{ items: RemoteItem[]; cursor: string; more: boolean }> {
  const reply = await call('GET', `/sync?after=${encodeURIComponent(cursor)}`, page, { token });
  return {
    ...reply,
    items: reply.items.map(({ key, rev, value }) => {
      const parsed = syncValue.nullable().safeParse(value);
      const word = parsed.data?.word;
      // Most likely written by a newer version; overwriting it would lose what this one cannot read.
      if (!parsed.success || (word && key !== `${word.sourceLang}|${word.targetLang}|${word.normalized}`)) throw new AccountError('newer_format');
      return { key, rev, value: parsed.data };
    }),
  };
}

export const push = (token: string, items: string): Promise<z.infer<typeof pushed>> => call('POST', '/sync', pushed, { token, body: `{"items":[${items}]}` });
