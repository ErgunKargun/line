import { z } from 'zod';
import { PROVIDERS, type ProviderId, type TokenPrice } from '../core/online-providers';
import type { ProviderErrorCode } from '../core/types';

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  costUsd: number | null;
}

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    /** True when the request may have been processed and billed although no usable answer arrived. */
    readonly maybeBilled = false,
    readonly usage: Usage | null = null,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(code);
  }
}

export interface ChatRequest<T> {
  provider: ProviderId;
  key: string;
  model: string;
  system: string;
  user: unknown;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  validate: (value: unknown) => T | null;
  maxTokens: number;
  timeoutMs: number;
  allowDataCollection: boolean;
  signal?: AbortSignal;
}

const API_PATH: Record<ProviderId, string> = {
  openrouter: '/api/v1', openai: '/v1', anthropic: '/v1', gemini: '/v1beta/openai', groq: '/openai/v1', xai: '/v1', deepseek: '', mistral: '/v1',
};
const apiUrl = (provider: ProviderId, path: string): string => PROVIDERS[provider].origin + API_PATH[provider] + path;

const keyHeaders = (provider: ProviderId, key: string): Record<string, string> =>
  provider === 'anthropic'
    ? { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' }
    : { Authorization: `Bearer ${key}` };

// ---- request -------------------------------------------------------------------

/** Ways to avoid paid thinking, best first. Models differ in what they accept, and refuse the rest before doing any work. */
const LESS_THINKING: Record<ProviderId, readonly Record<string, unknown>[]> = (() => {
  const effort = [{ reasoning_effort: 'none' }, { reasoning_effort: 'low' }, {}];
  return {
    openrouter: [{ reasoning: { effort: 'none' } }, { reasoning: { effort: 'low' } }, {}],
    anthropic: [{ thinking: { type: 'disabled' } }, { output_config: { effort: 'low' } }, {}],
    deepseek: [{ thinking: { type: 'disabled' } }, {}],
    openai: effort, gemini: effort, groq: effort, xai: effort, mistral: effort,
  };
})();
/** Thinking counts towards the answer limit; without room the paid answer would arrive cut off. */
const THINKING_ROOM = 2000;

/** Which of the ways above a model accepted. Kept for the browser session, because the worker often stops between two words. */
const session = (): chrome.storage.SessionStorageArea | undefined => globalThis.chrome?.storage?.session;
async function acceptedWay(name: string): Promise<number> {
  const value = (await session()?.get(name))?.[name];
  return typeof value === 'number' ? value : 0;
}

function requestBody(req: ChatRequest<unknown>, thinking: Record<string, unknown>, maxTokens: number): Record<string, unknown> {
  const { provider, model, jsonSchema: schema } = req;
  const user = { role: 'user', content: JSON.stringify(req.user) };
  if (provider === 'anthropic') {
    const { output_config: effort, ...rest } = thinking;
    return { model, system: req.system, messages: [user], max_tokens: maxTokens, ...rest, output_config: { ...(effort as object | undefined), format: { type: 'json_schema', schema } } };
  }
  const takesSchema = provider !== 'deepseek';
  return {
    model,
    messages: [{ role: 'system', content: takesSchema ? req.system : `${req.system} Answer with one JSON object that follows this JSON schema: ${JSON.stringify(schema)}` }, user],
    [['openai', 'groq', 'xai'].includes(provider) ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
    response_format: takesSchema ? { type: 'json_schema', json_schema: { name: req.schemaName, strict: true, schema } } : { type: 'json_object' },
    ...thinking,
    ...(provider === 'openai' && { store: false }),
    ...(provider === 'openrouter' && { provider: { require_parameters: true, data_collection: req.allowDataCollection ? 'allow' : 'deny' } }),
  };
}

// ---- answer --------------------------------------------------------------------

interface Answer {
  text: string;
  complete: boolean;
  usage: Usage | null;
}

const count = z.number().nullish();
const parts = z.array(z.looseObject({ type: z.string(), text: z.string().optional() }));
const joined = (list: z.infer<typeof parts>): string => list.map((p) => (p.type === 'text' ? p.text : '')).join('');

const messagesAnswer = z.looseObject({
  content: parts, stop_reason: z.string().nullish(), usage: z.looseObject({ input_tokens: count, output_tokens: count }).nullish(),
});
const completionAnswer = z.looseObject({
  error: z.looseObject({ code: z.union([z.number(), z.string()]).optional() }).optional(),
  choices: z
    .array(z.looseObject({ finish_reason: z.string().nullish(), message: z.looseObject({ content: z.union([z.string(), parts]).nullish() }).optional() }))
    .optional(),
  usage: z.looseObject({ prompt_tokens: count, completion_tokens: count, total_tokens: count, cost: count }).nullish(),
});

function readAnswer(provider: ProviderId, raw: unknown): Answer {
  if (provider === 'anthropic') {
    const parsed = messagesAnswer.safeParse(raw);
    if (!parsed.success) throw new ProviderError('invalid_schema', true);
    const { content, stop_reason, usage: u } = parsed.data;
    return { text: joined(content), complete: stop_reason === 'end_turn', usage: u ? { promptTokens: u.input_tokens ?? 0, completionTokens: u.output_tokens ?? 0, costUsd: null } : null };
  }
  const parsed = completionAnswer.safeParse(raw);
  if (!parsed.success) throw new ProviderError('invalid_schema', true);
  const { usage: u, error, choices } = parsed.data;
  const promptTokens = u?.prompt_tokens ?? 0;
  // Some providers bill thinking but show it only in the total.
  const completionTokens = Math.max(u?.completion_tokens ?? 0, (u?.total_tokens ?? 0) - promptTokens);
  const usage: Usage | null = u ? { promptTokens, completionTokens, costUsd: u.cost ?? null } : null;
  // OpenRouter can report an upstream failure inside a 200 response.
  if (error) throw statusError(Number(error.code) || 502, '', null, usage);
  const content = choices?.[0]?.message?.content ?? '';
  return { text: typeof content === 'string' ? content : joined(content), complete: choices?.[0]?.finish_reason !== 'length', usage };
}

/** `detail` only tells apart cases that share a status code. It is never shown or stored. */
function statusError(status: number, detail = '', retryAfter: string | null = null, usage: Usage | null = null): ProviderError {
  const wait = retryAfter && Number.isFinite(Number(retryAfter)) ? Number(retryAfter) : null;
  if (status === 402 || (status < 500 && /insufficient[_ ](quota|balance)|credit balance|any credits/i.test(detail))) return new ProviderError('credits', false, usage);
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail))) return new ProviderError('unauthorized', false, usage);
  if (status === 429) return new ProviderError('rate_limited', false, usage, wait);
  if (status === 408 || status === 504 || status === 524) return new ProviderError('timeout', true, usage);
  // 503 and 529 mean "too busy": the work never started.
  if (status >= 500) return new ProviderError('provider_down', status !== 503 && status !== 529, usage);
  return new ProviderError('no_endpoint', false, usage);
}
const refusal = async (response: Response): Promise<ProviderError> =>
  statusError(response.status, (await response.text().catch(() => '')).slice(0, 2000), response.headers.get('retry-after'));

const isOffline = (): boolean => globalThis.navigator?.onLine === false;

/** Sends once. Only a request that was refused for its settings, and so never ran, is sent again with fewer of them. */
async function send(req: ChatRequest<unknown>, signal: AbortSignal, fetchFn: typeof fetch): Promise<Response> {
  const settings = LESS_THINKING[req.provider];
  const name = `thinking:${req.provider}:${req.model}`;
  const known = await acceptedWay(name);
  for (let i = known; ; i++) {
    const response = await fetchFn(apiUrl(req.provider, req.provider === 'anthropic' ? '/messages' : '/chat/completions'), {
      method: 'POST',
      headers: { ...keyHeaders(req.provider, req.key), 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal,
      body: JSON.stringify(requestBody(req, settings[i]!, req.maxTokens + (i > 0 ? THINKING_ROOM : 0))),
    });
    if (response.ok) {
      if (i !== known) await session()?.set({ [name]: i });
      return response;
    }
    const error = await refusal(response);
    if (error.code !== 'no_endpoint' || i === settings.length - 1) throw error;
  }
}

export async function chatJson<T>(req: ChatRequest<T>, fetchFn: typeof fetch = fetch): Promise<{ data: T; usage: Usage | null }> {
  if (!req.key) throw new ProviderError('no_key');
  if (!req.model) throw new ProviderError('no_model');
  if (isOffline()) throw new ProviderError('offline');
  const timeout = AbortSignal.timeout(req.timeoutMs);
  const signal = req.signal ? AbortSignal.any([timeout, req.signal]) : timeout;
  let raw: unknown;
  try {
    raw = await (await send(req, signal, fetchFn)).json();
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (req.signal?.aborted) throw new ProviderError('cancelled', true);
    if (timeout.aborted) throw new ProviderError('timeout', true);
    if (error instanceof SyntaxError) throw new ProviderError('invalid_schema', true);
    // The connection failed; whether the request got through is unknown.
    throw new ProviderError(isOffline() ? 'offline' : 'provider_down', true);
  }
  const { text, complete, usage } = readAnswer(req.provider, raw);
  let value: T | null = null;
  try {
    if (complete) value = req.validate(JSON.parse(text));
  } catch {
    /* handled below */
  }
  if (value === null) throw new ProviderError('invalid_schema', true, usage);
  return { data: value, usage };
}

// ---- models ------------------------------------------------------------------

export interface ModelInfo {
  id: string;
  name: string;
  /** Null where the provider's list carries no prices. */
  price: TokenPrice | null;
}

const pricedModel = z.looseObject({
  id: z.string().max(200), name: z.string().optional(), supported_parameters: z.array(z.string()),
  pricing: z.looseObject({ prompt: z.coerce.number().min(0), completion: z.coerce.number().min(0) }),
});
const plainModel = z.looseObject({ id: z.string().max(200), display_name: z.string().optional() });
const NOT_FOR_TEXT = /embed|whisper|tts|speech|audio|transcri|voxtral|realtime|image|imagen|imagine|dall-e|video|veo|sora|moderation|guard|ocr|rerank/i;

function readModel(provider: ProviderId, raw: unknown): ModelInfo[] {
  if (provider === 'openrouter') {
    const m = pricedModel.safeParse(raw);
    if (!m.success || !m.data.supported_parameters.includes('structured_outputs')) return [];
    const { id, name, pricing } = m.data;
    return [{ id, name: name ?? id, price: { prompt: pricing.prompt, completion: pricing.completion } }];
  }
  const m = plainModel.safeParse(raw);
  if (!m.success || NOT_FOR_TEXT.test(m.data.id)) return [];
  const id = m.data.id.replace(/^models\//, '');
  return [{ id, name: m.data.display_name ?? id, price: null }];
}

/** OpenRouter's list is public and asked for without the key. */
export async function listModels(provider: ProviderId, key: string, fetchFn: typeof fetch = fetch): Promise<ModelInfo[]> {
  const isPublic = provider === 'openrouter';
  if (!isPublic && !key) throw new ProviderError('no_key');
  let response: Response;
  try {
    response = await fetchFn(apiUrl(provider, provider === 'anthropic' ? '/models?limit=1000' : '/models'), {
      headers: isPublic ? {} : keyHeaders(provider, key), credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ProviderError(isOffline() ? 'offline' : 'provider_down');
  }
  if (!response.ok) throw await refusal(response);
  const body = z.object({ data: z.array(z.unknown()) }).safeParse(await response.json().catch(() => null));
  if (!body.success) throw new ProviderError('invalid_schema');
  return body.data.data.flatMap((m) => readModel(provider, m)).sort((a, b) => a.id.localeCompare(b.id));
}

// ---- cost --------------------------------------------------------------------

/** Rough size; Turkish needs more tokens per character than English. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 3.3);

export function estimateCost(price: TokenPrice | undefined, promptTokens: number, completionTokens: number): number | null {
  return price ? promptTokens * price.prompt + completionTokens * price.completion : null;
}
