import { z } from 'zod';
import { membership, type AccountErrorCode } from '../core/account';
import type { Block } from '../core/article';
import { SERVER } from '../core/server';
import { syncValue, type SyncValue } from '../core/sync';
import { readStream } from './chat';

export class AccountError extends Error {
  constructor(readonly code: AccountErrorCode) {
    super(code);
  }
}

const profile = z.object({ id: z.string().min(1), email: z.string(), paidUntil: z.number().nullable(), ...membership });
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
    const code = z.object({ error: z.enum(['signed_out', 'plan_required', 'notebook_full', 'payment_down']) }).safeParse(body).data?.error;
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
/** Opens the membership page once, within a minute. The session token itself never gets into an address. */
export const pageCode = async (token: string): Promise<string> => (await call('POST', '/buy/code', z.object({ code: z.string().regex(/^[\w-]{43}$/) }), { token })).code;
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

// ---- summary -----------------------------------------------------------------

const refusal = z.object({ error: z.enum(['signed_out', 'plan_required', 'daily_limit', 'monthly_limit', 'service_limit']) });
type SummaryErrorCode = z.infer<typeof refusal>['error'] | 'not_started' | 'unsure';
/** The server refused; nothing of a summary has arrived. */
export class SummaryError extends Error {
  constructor(readonly code: SummaryErrorCode) {
    super(code);
  }
}

async function summaryRefusal(response: Response): Promise<SummaryError> {
  const { data } = refusal.safeParse(await response.json().catch(() => null));
  // The server counts a summary before it asks the model, and takes it back only when it answers 503.
  return new SummaryError(data?.error ?? (response.status < 500 || response.status === 503 ? 'not_started' : 'unsure'));
}

interface SummaryRequest {
  token: string;
  /** Language codes, or "source" for the language of the article. */
  langs: string[];
  blocks: readonly Block[];
  timeoutMs: number;
  signal: AbortSignal;
}
/** A summary from the membership. Sent once; the answer has the same form as that of the user's own provider. */
export async function streamSummary({ token, langs, blocks, timeoutMs, signal: stop }: SummaryRequest, onText: (text: string) => void, fetchFn: typeof fetch = fetch): Promise<void> {
  let refused: SummaryError | null = null;
  try {
    await readStream({ provider: 'openai', prompt: '', timeoutMs, signal: stop }, async (signal) => {
      const response = await fetchFn(`${SERVER}/summary`, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ langs, blocks: blocks.map(({ kind, text }) => ({ kind, text })) }),
      });
      if (response.ok) return response;
      throw (refused = await summaryRefusal(response));
    }, onText);
  } catch (error) {
    throw refused ?? error;
  }
}
