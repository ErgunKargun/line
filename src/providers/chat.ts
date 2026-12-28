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

interface Request {
  provider: ProviderId;
  key: string;
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  /** For a streamed answer: the longest silence, not the whole duration. */
  timeoutMs: number;
  allowDataCollection: boolean;
  signal?: AbortSignal;
}
interface Schema {
  schemaName: string;
  jsonSchema: Record<string, unknown>;
}
export interface JsonRequest<T> extends Request, Schema {
  validate: (value: unknown) => T | null;
}
export type StreamRequest = Request;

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

/** Without a schema the answer is plain text and is streamed. */
function requestBody(req: Request, format: Schema | null, thinking: Record<string, unknown>, maxTokens: number): Record<string, unknown> {
  const { provider, model } = req;
  const user = { role: 'user', content: req.user };
  if (provider === 'anthropic') {
    const { output_config: effort, ...rest } = thinking;
    const output = { ...(effort as object | undefined), ...(format && { format: { type: 'json_schema', schema: format.jsonSchema } }) };
    return { model, system: req.system, messages: [user], max_tokens: maxTokens, ...rest, ...(Object.keys(output).length && { output_config: output }), ...(!format && { stream: true }) };
  }
  const takesSchema = provider !== 'deepseek';
  const system = format && !takesSchema ? `${req.system} Answer with one JSON object that follows this JSON schema: ${JSON.stringify(format.jsonSchema)}` : req.system;
  return {
    model,
    messages: [{ role: 'system', content: system }, user],
    [['openai', 'groq', 'xai'].includes(provider) ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
    ...(format && { response_format: takesSchema ? { type: 'json_schema', json_schema: { name: format.schemaName, strict: true, schema: format.jsonSchema } } : { type: 'json_object' } }),
    // OpenRouter reports usage and cost at the end of every stream; the others only when asked.
    ...(!format && { stream: true, ...(provider !== 'openrouter' && { stream_options: { include_usage: true } }) }),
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
const message = z.looseObject({ content: z.union([z.string(), parts]).nullish() }).nullish();
/** A whole answer has a `message`, a piece of a streamed one a `delta`. */
const completionAnswer = z.looseObject({
  error: z.looseObject({ code: z.union([z.number(), z.string()]).nullish() }).nullish(),
  choices: z.array(z.looseObject({ finish_reason: z.string().nullish(), message, delta: message })).nullish(),
  usage: z.looseObject({ prompt_tokens: count, completion_tokens: count, total_tokens: count, cost: count }).nullish(),
});
type CompletionUsage = z.infer<typeof completionAnswer>['usage'];

function completionUsage(u: CompletionUsage): Usage | null {
  if (!u) return null;
  const promptTokens = u.prompt_tokens ?? 0;
  // Some providers bill thinking but show it only in the total.
  return { promptTokens, completionTokens: Math.max(u.completion_tokens ?? 0, (u.total_tokens ?? 0) - promptTokens), costUsd: u.cost ?? null };
}
const plain = (content: string | z.infer<typeof parts> | null | undefined): string => (typeof content === 'string' ? content : joined(content ?? []));

function readAnswer(provider: ProviderId, raw: unknown): Answer {
  if (provider === 'anthropic') {
    const parsed = messagesAnswer.safeParse(raw);
    if (!parsed.success) throw new ProviderError('invalid_schema', true);
    const { content, stop_reason, usage: u } = parsed.data;
    return { text: joined(content), complete: stop_reason === 'end_turn', usage: u ? { promptTokens: u.input_tokens ?? 0, completionTokens: u.output_tokens ?? 0, costUsd: null } : null };
  }
  const parsed = completionAnswer.safeParse(raw);
  if (!parsed.success) throw new ProviderError('invalid_schema', true);
  const { error, choices } = parsed.data;
  const usage = completionUsage(parsed.data.usage);
  // OpenRouter can report an upstream failure inside a 200 response.
  if (error) throw statusError(Number(error.code) || 502, '', null, usage);
  return { text: plain(choices?.[0]?.message?.content), complete: choices?.[0]?.finish_reason !== 'length', usage };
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
async function send(req: Request, format: Schema | null, signal: AbortSignal, fetchFn: typeof fetch): Promise<Response> {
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
      body: JSON.stringify(requestBody(req, format, settings[i]!, req.maxTokens + (i > 0 ? THINKING_ROOM : 0))),
    });
    if (response.ok) {
      if (i !== known) await session()?.set({ [name]: i });
      return response;
    }
    const error = await refusal(response);
    if (error.code !== 'no_endpoint' || i === settings.length - 1) throw error;
  }
}

function checkReady({ key, model }: Request): void {
  if (!key) throw new ProviderError('no_key');
  if (!model) throw new ProviderError('no_model');
  if (isOffline()) throw new ProviderError('offline');
}
/** Names what stopped a request that had already left. */
function failure(error: unknown, req: Pick<Request, 'signal'>, timedOut: boolean): ProviderError {
  if (error instanceof ProviderError) return error;
  if (req.signal?.aborted) return new ProviderError('cancelled', true);
  if (timedOut) return new ProviderError('timeout', true);
  if (error instanceof SyntaxError) return new ProviderError('invalid_schema', true);
  // The connection failed; whether the request got through is unknown.
  return new ProviderError(isOffline() ? 'offline' : 'provider_down', true);
}

export async function chatJson<T>(req: JsonRequest<T>, fetchFn: typeof fetch = fetch): Promise<{ data: T; usage: Usage | null }> {
  checkReady(req);
  const timeout = AbortSignal.timeout(req.timeoutMs);
  const signal = req.signal ? AbortSignal.any([timeout, req.signal]) : timeout;
  let raw: unknown;
  try {
    raw = await (await send(req, req, signal, fetchFn)).json();
  } catch (error) {
    throw failure(error, req, timeout.aborted);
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

// ---- streamed answer -------------------------------------------------------------

interface Piece {
  text: string;
  /** Set by the piece that ends the answer. */
  end: 'complete' | 'cut' | null;
  usage: Partial<Usage> | null;
}

const messagesPiece = z.looseObject({
  type: z.string(),
  message: z.looseObject({ usage: z.looseObject({ input_tokens: count }).nullish() }).nullish(),
  delta: z.looseObject({ type: z.string().nullish(), text: z.string().nullish(), stop_reason: z.string().nullish() }).nullish(),
  usage: z.looseObject({ output_tokens: count }).nullish(),
  error: z.looseObject({ type: z.string().nullish() }).nullish(),
});

function readPiece(provider: ProviderId, raw: unknown): Piece {
  const none: Piece = { text: '', end: null, usage: null };
  if (provider === 'anthropic') {
    const { data } = messagesPiece.safeParse(raw);
    if (data?.type === 'error') throw new ProviderError('provider_down', true);
    if (data?.type === 'message_start') return { ...none, usage: { promptTokens: data.message?.usage?.input_tokens ?? 0 } };
    if (data?.type === 'content_block_delta') return { ...none, text: data.delta?.type === 'text_delta' ? (data.delta.text ?? '') : '' };
    if (data?.type === 'message_delta') return { ...none, end: data.delta?.stop_reason === 'end_turn' ? 'complete' : 'cut', usage: { completionTokens: data.usage?.output_tokens ?? 0 } };
    return none;
  }
  const { data } = completionAnswer.safeParse(raw);
  if (!data) return none;
  // The answer had started, so it is billed whatever went wrong.
  if (data.error) throw new ProviderError('provider_down', true, completionUsage(data.usage));
  const [choice] = data.choices ?? [];
  const reason = choice?.finish_reason;
  return { text: plain(choice?.delta?.content), end: reason ? (reason === 'stop' ? 'complete' : 'cut') : null, usage: completionUsage(data.usage) };
}

/** The `data:` lines of a server-sent event stream. Every provider here writes one JSON value per line. */
async function* events(response: Response, heard: () => void): AsyncGenerator<unknown> {
  if (!response.body) return;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  try {
    for (let ended = false; !ended; ) {
      const { done, value } = await reader.read();
      ended = done;
      heard();
      const lines = (rest + (done ? '\n' : value)).split(/\r?\n/);
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        if (data) yield JSON.parse(data);
      }
    }
  } finally {
    // Leaving early also ends the connection. It may already be broken, which is what stopped us.
    void reader.cancel().catch(() => undefined);
  }
}

/** Hands over the text as it arrives. Fails when the answer ends early, although the pieces so far were handed over. */
export async function chatStream(req: StreamRequest, onText: (text: string) => void, fetchFn: typeof fetch = fetch): Promise<{ data: null; usage: Usage | null }> {
  checkReady(req);
  return { data: null, usage: await readStream({ ...req, prompt: req.system + req.user }, (signal) => send(req, null, signal, fetchFn), onText) };
}

interface Stream extends Pick<Request, 'timeoutMs' | 'signal'> {
  /** Whose format the pieces have. */
  provider: ProviderId;
  /** What was asked, to estimate the cost of an answer that broke off. */
  prompt: string;
}
export async function readStream(req: Stream, open: (signal: AbortSignal) => Promise<Response>, onText: (text: string) => void): Promise<Usage | null> {
  const silence = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => silence.abort(), req.timeoutMs);
  };
  const signal = req.signal ? AbortSignal.any([silence.signal, req.signal]) : silence.signal;
  let text = '';
  const seen: { usage: Usage | null; end: Piece['end'] } = { usage: null, end: null };
  /** The provider's own count comes last. A broken answer never gets there, but it was paid for up to that point. */
  const usage = (): Usage | null =>
    seen.usage?.completionTokens || !text ? seen.usage
      : { promptTokens: seen.usage?.promptTokens || estimateTokens(req.prompt), completionTokens: estimateTokens(text), costUsd: null };
  heard();
  try {
    for await (const raw of events(await open(signal), heard)) {
      const piece = readPiece(req.provider, raw);
      if (piece.usage) seen.usage = { promptTokens: 0, completionTokens: 0, costUsd: null, ...seen.usage, ...piece.usage };
      if (piece.end) seen.end = piece.end;
      text += piece.text;
      if (piece.text) onText(piece.text);
    }
  } catch (error) {
    const { code, maybeBilled, usage: counted, retryAfterSeconds } = failure(error, req, silence.signal.aborted);
    throw new ProviderError(code, maybeBilled, counted ?? usage(), retryAfterSeconds);
  } finally {
    clearTimeout(timer);
  }
  if (seen.end !== 'complete') throw new ProviderError(seen.end ? 'invalid_schema' : 'provider_down', true, usage());
  return usage();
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
