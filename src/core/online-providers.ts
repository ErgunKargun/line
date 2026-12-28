import { SERVER } from './server';

export const PROVIDER_IDS = ['openrouter', 'openai', 'anthropic', 'gemini', 'groq', 'xai', 'deepseek', 'mistral'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** USD per token. */
export interface TokenPrice {
  prompt: number;
  completion: number;
}

interface OnlineProvider {
  name: string;
  /** The only address that ever receives this provider's key. */
  origin: string;
  keysUrl: string;
  pricingUrl: string;
  /** Inexpensive model to begin with; null where the public model list already carries prices. */
  start: { model: string; price: TokenPrice } | null;
}

/** `price` is USD per million tokens: list prices of 28 December 2026, the higher one where a provider has two. */
const start = (model: string, prompt: number, completion: number) => ({ model, price: { prompt: prompt / 1e6, completion: completion / 1e6 } });

export const PROVIDERS: Record<ProviderId, OnlineProvider> = {
  openrouter: { name: 'OpenRouter', origin: 'https://openrouter.ai', keysUrl: 'https://openrouter.ai/settings/keys', pricingUrl: 'https://openrouter.ai/models', start: null },
  openai: {
    name: 'OpenAI', origin: 'https://api.openai.com', keysUrl: 'https://platform.openai.com/api-keys', pricingUrl: 'https://developers.openai.com/api/docs/pricing',
    start: start('gpt-6-luna', 0.1, 0.5),
  },
  anthropic: {
    name: 'Anthropic (Claude)', origin: 'https://api.anthropic.com', keysUrl: 'https://platform.claude.com/settings/keys', pricingUrl: 'https://claude.com/pricing',
    start: start('claude-haiku-5-5', 0.1, 0.5),
  },
  gemini: {
    name: 'Google Gemini', origin: 'https://generativelanguage.googleapis.com', keysUrl: 'https://aistudio.google.com/apikey', pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
    start: start('gemini-3.5-flash-lite', 0.3, 2.5),
  },
  groq: {
    name: 'Groq', origin: 'https://api.groq.com', keysUrl: 'https://console.groq.com/keys', pricingUrl: 'https://console.groq.com/docs/models',
    start: start('openai/gpt-oss-20b', 0.17, 0.36),
  },
  xai: {
    name: 'xAI (Grok)', origin: 'https://api.x.ai', keysUrl: 'https://console.x.ai', pricingUrl: 'https://docs.x.ai/docs/models',
    start: start('grok-4.3', 1.25, 2.5),
  },
  deepseek: {
    name: 'DeepSeek', origin: 'https://api.deepseek.com', keysUrl: 'https://platform.deepseek.com/api_keys', pricingUrl: 'https://api-docs.deepseek.com/quick_start/pricing',
    start: start('deepseek-flash', 0.3, 1.2),
  },
  mistral: {
    name: 'Mistral', origin: 'https://api.mistral.ai', keysUrl: 'https://console.mistral.ai/api-keys', pricingUrl: 'https://docs.mistral.ai/inference/pricing',
    start: start('mistral-small-latest', 0.15, 0.6),
  },
};

export const providerPermission = (provider: ProviderId): string => `${PROVIDERS[provider].origin}/*`;

/** Addresses Satır talks to itself. Their permissions are not sites where the reader runs. */
const SERVICES = new Set([...PROVIDER_IDS.map(providerPermission), `${SERVER}/*`]);
export const isServiceOrigin = (pattern: string): boolean => SERVICES.has(pattern);
