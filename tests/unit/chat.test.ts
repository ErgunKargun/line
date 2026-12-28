import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isServiceOrigin, PROVIDER_IDS, PROVIDERS, type ProviderId } from '../../src/core/online-providers';
import { modelsFor, parseSettings, settingsSchema } from '../../src/core/settings';
import { chatJson, listModels, type ChatRequest } from '../../src/providers/chat';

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
const ask = (provider: ProviderId, patch: Partial<ChatRequest<{ ok: boolean }>> = {}): ChatRequest<{ ok: boolean }> => ({
  provider, key: `key-of-${provider}`, model: 'some-model', system: 'Rules.', user: { selection: 'word' }, schemaName: 'test',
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
