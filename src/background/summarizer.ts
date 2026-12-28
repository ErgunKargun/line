import type { Block } from '../core/article';
import type { Settings } from '../core/settings';
import { articleText, checkPoint, isUsable, outputLangs, planSummary, pointLimits, readSummary, summaryCacheKey, summaryPrompt, writerOf, type Summary, type SummaryDraft, type SummaryPlan, type SummaryReply, type SummarySource } from '../core/summary';
import type { Store } from '../db/store';
import { streamSummary } from '../providers/account';
import { chatStream, ProviderError } from '../providers/chat';
import type { Notebook } from './notebook';

interface Deps {
  store: Store;
  notebook: Notebook;
  /** The session of the signed-in account. */
  memberToken: () => Promise<string>;
  /** Receives the summary so far while it is being written. */
  draft: (key: string, draft: SummaryDraft) => void;
  fetchFn?: typeof fetch;
}

const SILENCE = 60_000;
/** Pieces arrive many times a second; the eye needs no more than this. */
const DRAFT_EVERY = 80;

interface Order {
  source: SummarySource;
  blocks: readonly Block[];
  langs: ReturnType<typeof outputLangs>;
  plan: SummaryPlan;
  settings: Settings;
  cacheKey: string;
}

export class Summarizer {
  private readonly running = new Map<string, { job: Promise<SummaryReply>; abort: AbortController }>();

  constructor(private readonly deps: Deps) {}

  /** `key` is what `summaryCacheKey` gives: two windows can each be writing their own summary. */
  cancel(key: string): void {
    this.running.get(key)?.abort.abort();
  }

  /** Runs only after an explicit click, with the source the user saw; the other one is never tried instead. Only summaries are cached. */
  async summarize(blocks: readonly Block[], articleLang: string | null, settings: Settings, source: SummarySource): Promise<SummaryReply> {
    const langs = outputLangs(settings, articleLang);
    const plan = planSummary(blocks, langs.length);
    const cacheKey = summaryCacheKey(plan.hash, langs, writerOf(source, settings.online));
    const cached = (await this.deps.store.cached(cacheKey)) as Summary | undefined;
    if (cached) return { summary: cached, fromCache: true };
    const running = this.running.get(cacheKey);
    if (running) return running.job;
    const abort = new AbortController();
    const job = this.run({ source, blocks, langs, plan, settings, cacheKey }, abort.signal).finally(() => this.running.delete(cacheKey));
    this.running.set(cacheKey, { job, abort });
    return job;
  }

  private async askMember({ blocks, langs, settings }: Order, signal: AbortSignal, onText: (text: string) => void): Promise<void> {
    const wanted = settings.summaryLang === 'source' ? ['source'] : langs.flatMap(({ code }) => code ?? []);
    await streamSummary({ token: await this.deps.memberToken(), langs: wanted, blocks, timeoutMs: SILENCE, signal }, onText, this.deps.fetchFn);
  }

  private async askProvider({ blocks, langs, plan, settings, source }: Order, signal: AbortSignal, onText: (text: string) => void): Promise<void> {
    const { provider, allowDataCollection } = settings.online;
    const { model } = writerOf(source, settings.online);
    const key = await this.deps.notebook.authorize(settings, model, plan.promptTokens, plan.completionTokens);
    if (signal.aborted) throw new ProviderError('cancelled');
    await this.deps.notebook.metered('summary', model, settings, () =>
      chatStream({
        provider, key, model, system: summaryPrompt(langs, pointLimits(blocks)), user: articleText(blocks), maxTokens: 1200 * langs.length, timeoutMs: SILENCE, allowDataCollection, signal,
      }, onText, this.deps.fetchFn));
  }

  private async run(order: Order, signal: AbortSignal): Promise<SummaryReply> {
    const { source, blocks, langs, settings, cacheKey } = order;
    const limits = pointLimits(blocks);
    // Long model calls outlast the worker's idle limit; touching an extension API resets it.
    const awake = setInterval(() => void globalThis.chrome?.runtime?.getPlatformInfo?.(), 20_000);
    let answer = '';
    let shownAt = 0;
    const read = (finished: boolean) => readSummary(answer, blocks, langs.length, limits.max, finished);
    const onText = (text: string) => {
      answer += text;
      if (Date.now() - shownAt < DRAFT_EVERY) return;
      shownAt = Date.now();
      this.deps.draft(cacheKey, read(false));
    };
    let cut = false;
    try {
      await (source === 'member' ? this.askMember(order, signal, onText) : this.askProvider(order, signal, onText));
    } catch (error) {
      // What arrived before the connection broke is paid for and readable, except the sentence it broke in.
      answer = answer.slice(0, answer.lastIndexOf('\n') + 1);
      if (!(error instanceof ProviderError) || signal.aborted || !isUsable(read(true), limits)) throw error;
      cut = true;
    } finally {
      clearInterval(awake);
    }
    const { mainIdea, points } = read(true);
    if (!isUsable({ mainIdea, points }, limits)) throw new ProviderError('invalid_schema', true);
    const byId = new Map(blocks.map((b) => [b.id, b]));
    const codes = langs.map((l) => l.code);
    const summary: Summary = {
      langs: codes, model: writerOf(source, settings.online).model, mainIdea, points: points.map((p) => ({ ...p, warnings: checkPoint(p, byId, codes) })), short: limits.min === 0, cut,
    };
    if (!cut) await this.deps.store.cache(cacheKey, summary);
    return { summary, fromCache: false };
  }
}
