import type { Block } from '../core/article';
import { modelsFor, type Settings } from '../core/settings';
import { articleText, checkPoint, isUsable, outputLangs, planSummary, pointLimits, readSummary, summaryCacheKey, summaryPrompt, type Summary, type SummaryDraft, type SummaryPlan, type SummaryReply } from '../core/summary';
import type { Store } from '../db/store';
import { chatStream, ProviderError } from '../providers/chat';
import type { Notebook } from './notebook';

interface Deps {
  store: Store;
  notebook: Notebook;
  /** Receives the summary so far while it is being written. */
  draft: (contentHash: string, draft: SummaryDraft) => void;
  fetchFn?: typeof fetch;
}

const SILENCE = 60_000;
/** Pieces arrive many times a second; the eye needs no more than this. */
const DRAFT_EVERY = 80;

export class Summarizer {
  private readonly running = new Map<string, Promise<SummaryReply>>();
  private abort: AbortController | null = null;

  constructor(private readonly deps: Deps) {}

  cancel(): void {
    this.abort?.abort();
  }

  /** Runs only after an explicit click. Text lives in memory for the call; only summaries are cached. */
  async summarize(blocks: readonly Block[], articleLang: string | null, settings: Settings): Promise<SummaryReply> {
    const langs = outputLangs(settings, articleLang);
    const plan = planSummary(blocks, langs.length);
    const cacheKey = summaryCacheKey(plan.hash, langs, settings.online.provider, modelsFor(settings.online).summary);
    const cached = (await this.deps.store.cached(cacheKey)) as Summary | undefined;
    if (cached) return { summary: cached, fromCache: true };
    let job = this.running.get(cacheKey);
    if (!job) {
      job = this.run(blocks, langs, plan, settings, cacheKey).finally(() => this.running.delete(cacheKey));
      this.running.set(cacheKey, job);
    }
    return job;
  }

  private async run(blocks: readonly Block[], langs: ReturnType<typeof outputLangs>, plan: SummaryPlan, settings: Settings, cacheKey: string): Promise<SummaryReply> {
    const { provider, allowDataCollection } = settings.online;
    const model = modelsFor(settings.online).summary;
    const limits = pointLimits(blocks);
    const abort = new AbortController();
    this.abort = abort;
    // Long model calls outlast the worker's idle limit; touching an extension API resets it.
    const awake = setInterval(() => void globalThis.chrome?.runtime?.getPlatformInfo?.(), 20_000);
    let answer = '';
    let shownAt = 0;
    const read = (finished: boolean) => readSummary(answer, blocks, langs.length, limits.max, finished);
    const onText = (text: string) => {
      answer += text;
      if (Date.now() - shownAt < DRAFT_EVERY) return;
      shownAt = Date.now();
      this.deps.draft(plan.hash, read(false));
    };
    let cut = false;
    try {
      const key = await this.deps.notebook.authorize(settings, model, plan.promptTokens, plan.completionTokens);
      if (abort.signal.aborted) throw new ProviderError('cancelled');
      await this.deps.notebook.metered('summary', model, settings, () =>
        chatStream({
          provider, key, model, system: summaryPrompt(langs, limits), user: articleText(blocks), maxTokens: 1200 * langs.length, timeoutMs: SILENCE, allowDataCollection, signal: abort.signal,
        }, onText, this.deps.fetchFn));
    } catch (error) {
      // What arrived before the connection broke is paid for and readable.
      if (!(error instanceof ProviderError) || abort.signal.aborted || !read(true).points.length) throw error;
      cut = true;
    } finally {
      clearInterval(awake);
      if (this.abort === abort) this.abort = null;
    }
    const { mainIdea, points } = read(true);
    if (!isUsable({ mainIdea, points }, limits)) throw new ProviderError('invalid_schema', true);
    const byId = new Map(blocks.map((b) => [b.id, b]));
    const codes = langs.map((l) => l.code);
    const summary: Summary = {
      langs: codes, model, mainIdea, points: points.map((p) => ({ ...p, warnings: checkPoint(p, byId, codes) })), short: limits.min === 0, cut,
    };
    if (!cut) await this.deps.store.cache(cacheKey, summary);
    return { summary, fromCache: false };
  }
}
