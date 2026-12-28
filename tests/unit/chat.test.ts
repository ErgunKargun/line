import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isServiceOrigin, PROVIDER_IDS, PROVIDERS, type ProviderId } from '../../src/core/online-providers';
import { modelsFor, parseSettings, settingsSchema } from '../../src/core/settings';
import { chatJson, chatStream, listModels, type JsonRequest, type StreamRequest } from '../../src/providers/chat';

type Call = { url: string; headers: Record<string, string>; body: any };
const calls: Call[] = [];
/** Answers each request with the next reply and keeps what was sent. Test data only. */
const server = (...replies: Array<Response | Error>) =>
  vi.fn<typeof fetch>(async (url, init) => {
    calls.push({ url: url as string, headers: init!.headers as Record<string, string>, body: init!.body ? JSON.parse(init!.body as string) : null });
    const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
    if (reply instanceof Error) throw reply;
    return reply.clone();
  });
const openAi = (content: unknown = '{"ok":true}', usage: object = { prompt_tokens: 100, completion_tokens: 20 }) =>
  Response.json({ choices: [{ finish_reason: 'stop', message: { content } }], usage });
const claude = (stop_reason = 'end_turn') =>
  Response.json({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"ok":true}' }], stop_reason, usage: { input_tokens: 100, output_tokens: 20 } });
const refused = (message: string, status = 400) => Response.json({ error: { message } }, { status });
const answer = (provider: ProviderId) => (provider === 'anthropic' ? claude() : openAi());
const ask = (provider: ProviderId, patch: Partial<JsonRequest<{ ok: boolean }>> = {}): JsonRequest<{ ok: boolean }> => ({
  provider, key: `key-of-${provider}`, model: 'some-model', system: 'Rules.', user: '{"selection":"word"}', schemaName: 'test',
  jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } }, validate: (v) => ((v as any)?.ok === true ? { ok: true } : null),
  maxTokens: 900, timeoutMs: 1000, allowDataCollection: false, ...patch,
});

beforeEach(() => {
  calls.length = 0;
  const session: Record<string, unknown> = {};
  vi.stubGlobal('chrome', { storage: { session: { get: async (k: string) => ({ [k]: session[k] }), set: async (v: object) => void Object.assign(session, v) } } });
});

describe('one key, one address', () => {
  it.each(PROVIDER_IDS)('%s receives its own key at its own address only', async (provider) => {
    await expect(chatJson(ask(provider), server(answer(provider)))).resolves.toMatchObject({ data: { ok: true }, usage: { promptTokens: 100, completionTokens: 20 } });
    await listModels(provider, `key-of-${provider}`, server(Response.json({ data: [] })));
    for (const call of calls) expect(new URL(call.url).origin).toBe(PROVIDERS[provider].origin);
    expect(JSON.stringify(calls[0]!.headers)).toContain(`key-of-${provider}`);
    expect(JSON.stringify(calls.map((c) => [c.url, c.body]))).not.toContain('key-of-');
  });

  it('keeps provider addresses and the Satır server out of the list of reading sites', () => {
    for (const provider of PROVIDER_IDS) expect(isServiceOrigin(`${PROVIDERS[provider].origin}/*`)).toBe(true);
    expect(isServiceOrigin('https://blog.test/*')).toBe(false);
    expect(isServiceOrigin('https://api.openai.com.evil.test/*')).toBe(false);
    expect(isServiceOrigin('https://*/*')).toBe(false);
  });
});

describe('request forms', () => {
  it('asks OpenRouter for private endpoints and others for nothing they do not know', async () => {
    await chatJson(ask('openrouter'), server(openAi()));
    await chatJson(ask('groq'), server(openAi()));
    expect(calls[0]!.body.provider).toEqual({ require_parameters: true, data_collection: 'deny' });
    expect(calls[1]!.body).not.toHaveProperty('provider');
    expect(calls[1]!.body.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true } });
  });

  it('asks OpenAI not to keep the conversation', async () => {
    await chatJson(ask('openai'), server(openAi()));
    expect(calls[0]!.body).toMatchObject({ store: false, max_completion_tokens: 900 });
  });

  it('speaks the Messages format to Anthropic', async () => {
    await chatJson(ask('anthropic'), server(claude()));
    expect(calls[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0]!.headers).toMatchObject({ 'x-api-key': 'key-of-anthropic', 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' });
    expect(calls[0]!.headers).not.toHaveProperty('Authorization');
    expect(calls[0]!.body).toMatchObject({ system: 'Rules.', messages: [{ role: 'user', content: '{"selection":"word"}' }], output_config: { format: { type: 'json_schema' } } });
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])('counts but does not use an Anthropic answer that stopped with %s', async (stop) => {
    await expect(chatJson(ask('anthropic'), server(claude(stop)))).rejects.toMatchObject({ code: 'invalid_schema', maybeBilled: true, usage: { completionTokens: 20 } });
  });

  it('gives DeepSeek the schema in words, because it takes no schema', async () => {
    await chatJson(ask('deepseek'), server(openAi()));
    expect(calls[0]!.body.response_format).toEqual({ type: 'json_object' });
    expect(calls[0]!.body.messages[0].content).toContain('"ok":{"type":"boolean"}');
  });

  it('reads an answer that arrives in parts', async () => {
    await expect(chatJson(ask('mistral'), server(openAi([{ type: 'thinking', thinking: [] }, { type: 'text', text: '{"ok":true}' }])))).resolves.toMatchObject({ data: { ok: true } });
  });

  it('counts thinking that a provider reports only in the total', async () => {
    const { usage } = await chatJson(ask('xai'), server(openAi('{"ok":true}', { prompt_tokens: 100, completion_tokens: 20, total_tokens: 520 })));
    expect(usage).toMatchObject({ promptTokens: 100, completionTokens: 420 });
  });
});

describe('paid thinking', () => {
  it.each([
    ['openrouter', { reasoning: { effort: 'none' } }], ['openai', { reasoning_effort: 'none' }], ['anthropic', { thinking: { type: 'disabled' } }], ['gemini', { reasoning_effort: 'none' }],
    ['groq', { reasoning_effort: 'none' }], ['xai', { reasoning_effort: 'none' }], ['deepseek', { thinking: { type: 'disabled' } }], ['mistral', { reasoning_effort: 'none' }],
  ] as const)('%s is asked not to think', async (provider, sent) => {
    await chatJson(ask(provider), server(answer(provider)));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject(sent);
  });

  it('thinks as little as the model allows, leaves room for it, and remembers', async () => {
    const fetchFn = server(refused("'none' is not supported with this model"), openAi());
    await chatJson(ask('openai'), fetchFn);
    await chatJson(ask('openai'), fetchFn);
    expect(calls.map((c) => c.body.reasoning_effort)).toEqual(['none', 'low', 'low']);
    expect(calls[1]!.body.max_completion_tokens).toBeGreaterThan(900);
  });

  it('leaves the setting out for a model that does not know it, then reports a refusal', async () => {
    await expect(chatJson(ask('groq'), server(refused('unknown model')))).rejects.toMatchObject({ code: 'no_endpoint', maybeBilled: false });
    expect(calls.map((c) => c.body.reasoning_effort)).toEqual(['none', 'low', undefined]);
  });

  it.each([
    ['a wrong key', refused('x', 401)], ['a rate limit', refused('x', 429)], ['a server error', refused('x', 500)], ['a lost connection', new TypeError('failed')],
  ])('never sends again after %s', async (_, reply) => {
    await expect(chatJson(ask('openai'), server(reply))).rejects.toBeTruthy();
    expect(calls).toHaveLength(1);
  });
});

describe('refusals', () => {
  it.each([
    ['gemini', 400, 'API key not valid. Please pass a valid API key.', 'unauthorized'],
    ['xai', 400, 'Incorrect API key provided: ab***cd.', 'unauthorized'],
    ['openai', 429, 'You exceeded your current quota (insufficient_quota)', 'credits'],
    ['anthropic', 400, 'Your credit balance is too low to access the Anthropic API.', 'credits'],
    ['openrouter', 429, 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock more.', 'rate_limited'],
  ] as const)('%s %i "%s" is reported as %s', async (provider, status, message, code) => {
    await expect(chatJson(ask(provider), server(refused(message, status)))).rejects.toMatchObject({ code });
    expect(calls).toHaveLength(1);
  });
});

describe('model lists', () => {
  it('needs no key at OpenRouter and carries prices', async () => {
    const list = await listModels('openrouter', '', server(Response.json({ data: [
      { id: 'a/one', name: 'One', supported_parameters: ['structured_outputs'], pricing: { prompt: '0.0000001', completion: '0.0000005' } },
      { id: 'a/no-schema', supported_parameters: [], pricing: { prompt: '0', completion: '0' } },
    ] })));
    expect(list).toEqual([{ id: 'a/one', name: 'One', price: { prompt: 1e-7, completion: 5e-7 } }]);
    expect(calls[0]!.headers).not.toHaveProperty('Authorization');
  });

  it('lists text models of the others without a price', async () => {
    const list = await listModels('gemini', 'k', server(Response.json({ data: [{ id: 'models/gemini-3.5-flash-lite' }, { id: 'models/gemini-embedding-001' }, { id: 7 }] })));
    expect(list).toEqual([{ id: 'gemini-3.5-flash-lite', name: 'gemini-3.5-flash-lite', price: null }]);
    await expect(listModels('gemini', '', server(Response.json({ data: [] })))).rejects.toMatchObject({ code: 'no_key' });
  });
});

describe('settings', () => {
  it('moves the models of an older version under OpenRouter', () => {
    const pricing = { 'a/word': { prompt: 1e-7, completion: 2e-7 } };
    const old = parseSettings({ online: { enabled: true, wordModel: 'a/word', summaryModel: 'a/sum', pricing, monthlyBudgetUsd: 3 } });
    expect(old.online).toMatchObject({ enabled: true, provider: 'openrouter', monthlyBudgetUsd: 3 });
    expect(modelsFor(old.online)).toEqual({ word: 'a/word', summary: 'a/sum', pricing });
    expect(settingsSchema.parse(old)).toEqual(old);
  });

  it('starts every provider without public prices with a priced model', () => {
    const { online } = parseSettings({});
    expect(online.enabled).toBe(false);
    for (const provider of PROVIDER_IDS.filter((p) => p !== 'openrouter')) {
      const { word, summary, pricing } = modelsFor({ ...online, provider });
      expect(pricing[word]!.prompt).toBeGreaterThan(0);
      expect(summary).toBe(word);
    }
    expect(modelsFor(online)).toEqual({ word: '', summary: '', pricing: {} });
  });

  it('remembers the models of each provider', () => {
    const { online } = parseSettings({ online: { provider: 'groq', models: { groq: { word: 'g' }, openai: { word: 'o' } } } });
    expect(modelsFor(online).word).toBe('g');
    expect(modelsFor({ ...online, provider: 'openai' }).word).toBe('o');
  });
});

describe('streamed answers', () => {
  const event = (value: unknown) => `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\n\n`;
  /** Sends the text in the given pieces, whatever the borders of the events are. */
  const stream = (chunks: Array<string | Error>) =>
    new Response(new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = chunks.shift();
        if (next instanceof Error) controller.error(next);
        else if (next === undefined) controller.close();
        else controller.enqueue(new TextEncoder().encode(next));
      },
    }));
  const piece = (content: string | null, finish_reason: string | null = null) => event({ choices: [{ delta: { content }, finish_reason }] });
  const listen = async (provider: ProviderId, chunks: Array<string | Error>, patch: Partial<StreamRequest> = {}) => {
    const { schemaName: _n, jsonSchema: _s, validate: _v, ...request } = ask(provider);
    let text = '';
    const fetchFn = vi.fn<typeof fetch>(async (url, init) => {
      calls.push({ url: url as string, headers: init!.headers as Record<string, string>, body: JSON.parse(init!.body as string) });
      return stream(chunks);
    });
    const result = await chatStream({ ...request, ...patch }, (t) => (text += t), fetchFn).then((r) => ({ usage: r.usage, code: null }), (e) => ({ usage: e.usage, code: e.code }));
    return { text, ...result };
  };

  it('puts events back together wherever the network cut them, and skips keep-alive comments', async () => {
    const whole = `: OPENROUTER PROCESSING\n\n${piece('Kısa ')}${piece('özet.')}${piece(null, 'stop')}${event({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 } })}${event('[DONE]')}`;
    const bytes = [...whole];
    expect(await listen('openrouter', bytes)).toEqual({ text: 'Kısa özet.', code: null, usage: { promptTokens: 100, completionTokens: 20, costUsd: 0.001 } });
    expect(calls).toHaveLength(1);
  });

  it('asks for usage where it is not sent by itself, and for no thinking and no schema', async () => {
    for (const provider of PROVIDER_IDS) await listen(provider, [piece('x', 'stop')]);
    for (const { body, url } of calls) {
      expect(body.stream).toBe(true);
      expect(body).not.toHaveProperty('response_format');
      const own = /openrouter|anthropic/.test(url);
      expect(body.stream_options).toEqual(own ? undefined : { include_usage: true });
    }
    expect(calls.find((c) => c.url.includes('anthropic'))!.body).toMatchObject({ thinking: { type: 'disabled' } });
    expect(calls.find((c) => c.url.includes('anthropic'))!.body).not.toHaveProperty('output_config');
  });

  it('reads the Anthropic events', async () => {
    const chunks = [
      event({ type: 'message_start', message: { usage: { input_tokens: 90, output_tokens: 1 } } }),
      event({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hmm' } }),
      event({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Özet.' } }),
      event({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 12 } }),
      event({ type: 'message_stop' }),
    ];
    expect(await listen('anthropic', chunks)).toEqual({ text: 'Özet.', code: null, usage: { promptTokens: 90, completionTokens: 12, costUsd: null } });
  });

  it('counts a broken answer from what was sent and received, so the budget still sees it', async () => {
    const broken = await listen('openai', [piece('A sentence that arrived. '), new TypeError('network')]);
    expect(broken).toMatchObject({ text: 'A sentence that arrived. ', code: 'provider_down' });
    expect(broken.usage!.promptTokens).toBeGreaterThan(0);
    expect(broken.usage!.completionTokens).toBeGreaterThan(0);
    // Closed without an end marker, cut by the length limit, or an error inside the stream.
    expect(await listen('openai', [piece('Half')])).toMatchObject({ code: 'provider_down' });
    expect(await listen('openai', [piece('Half', 'length')])).toMatchObject({ code: 'invalid_schema' });
    expect(await listen('openrouter', [piece('Half'), event({ error: { code: 502 }, choices: [{ delta: { content: '' }, finish_reason: 'error' }] })])).toMatchObject({ code: 'provider_down' });
    expect(calls).toHaveLength(4);
  });

  it('gives up on silence, not on a long answer', async () => {
    const slow = (ms: number, n: number) => {
      const chunks = [...Array.from({ length: n }, (_, i) => piece(`${i}`)), piece(null, 'stop')];
      return new Response(new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((r) => setTimeout(r, ms));
          const next = chunks.shift();
          if (next) controller.enqueue(new TextEncoder().encode(next));
          else controller.close();
        },
      }));
    };
    const { schemaName: _n, jsonSchema: _s, validate: _v, ...request } = ask('openai', { timeoutMs: 120 });
    const honours = (response: Response) => async (_: unknown, init?: RequestInit) => new Response(response.body!.pipeThrough(new TransformStream(), { signal: init!.signal! }));
    await expect(chatStream(request, () => undefined, honours(slow(30, 8)))).resolves.toBeTruthy();
    await expect(chatStream(request, () => undefined, honours(slow(400, 2)))).rejects.toMatchObject({ code: 'timeout', maybeBilled: true });
  });
});
