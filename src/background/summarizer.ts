import type { Block } from '../core/article';
import { modelsFor, type Settings } from '../core/settings';
import {
  checkPoint, mergePrompt, planSummary, pointLimits, sectionHash, sectionPrompt, summaryCacheKey, summaryJsonSchema, validateSummary,
  type RawSummary, type Summary, type SummaryReply,
} from '../core/summary';
import type { Store } from '../db/store';
import { chatJson, ProviderError } from '../providers/chat';
import type { Notebook } from './notebook';

interface Deps {
  store: Store;
  notebook: Notebook;
  progress: (done: number, total: number) => void;
  fetchFn?: typeof fetch;
}

const TIMEOUT = 60_000;
/** Errors that would repeat for every section; stop at once instead of paying or failing again. */
const FATAL = new Set(['no_key', 'no_model', 'no_permission', 'offline', 'cancelled', 'unauthorized', 'credits', 'rate_limited', 'no_endpoint', 'budget', 'quota']);

export class Summarizer {
  private readonly running = new Map<string, Promise<SummaryReply>>();
  private abort: AbortController | null = null;

  constructor(private readonly deps: Deps) {}

  cancel(): void {
    this.abort?.abort();
  }

  /** Runs only after an explicit click. Text lives in memory for the call; only summaries are cached. */
  async summarize(blocks: readonly Block[], settings: Settings): Promise<SummaryReply> {
    const { nativeLang, activeLearning: learningLang } = settings;
    const model = `${settings.online.provider}:${modelsFor(settings.online).summary}`;
    const plan = planSummary(blocks);
    const finalKey = summaryCacheKey(plan.hash, `${nativeLang}-${learningLang}`, model, 'final');
    const cached = (await this.deps.store.cached(finalKey)) as Summary | undefined;
    if (cached) return { summary: cached, fromCache: true };
    let job = this.running.get(finalKey);
    if (!job) {
      job = this.run(blocks, plan, settings, finalKey).finally(() => this.running.delete(finalKey));
      this.running.set(finalKey, job);
    }
    return job;
  }

  private async run(blocks: readonly Block[], plan: ReturnType<typeof planSummary>, settings: Settings, finalKey: string): Promise<SummaryReply> {
    const abort = new AbortController();
    this.abort = abort;
    // Long model calls outlast the worker's idle limit; touching an extension API resets it.
    const awake = setInterval(() => void globalThis.chrome?.runtime?.getPlatformInfo?.(), 20_000);
    try {
      const { nativeLang, activeLearning: learningLang } = settings;
      const model = modelsFor(settings.online).summary;
      const { sections } = plan;
      const single = sections.length === 1;
      const parts: RawSummary[] = [];
      let failed = 0;
      let lastError: ProviderError | null = null;
      this.deps.progress(0, plan.requests);
      for (const [i, section] of sections.entries()) {
        const limits = single ? pointLimits(blocks) : { min: 0, max: 4 };
        const key = summaryCacheKey(sectionHash(section, limits), `${nativeLang}-${learningLang}`, `${settings.online.provider}:${model}`, 'section');
        const known = (await this.deps.store.cached(key)) as RawSummary | undefined;
        try {
          const part = known ?? (await this.call(sectionPrompt(limits), { nativeLang, learningLang, blocks: section }, new Set(section.map((b) => b.id)), limits, settings, abort.signal));
          if (!known) await this.deps.store.cache(key, part);
          parts.push(part);
        } catch (error) {
          if (!(error instanceof ProviderError)) throw error;
          failed++;
          lastError = error;
          if (FATAL.has(error.code)) {
            failed = sections.length - parts.length;
            break;
          }
        }
        this.deps.progress(i + 1, plan.requests);
      }
      if (!parts.length || abort.signal.aborted) throw lastError ?? new ProviderError('cancelled');

      let result = parts[0]!;
      let mergeFailed = false;
      if (parts.length > 1) {
        const ids = new Set(parts.flatMap((p) => p.points.flatMap((x) => x.sourceIds)));
        const limits = { min: Math.min(3, ids.size), max: 5 };
        try {
          result = await this.call(mergePrompt(limits), { nativeLang, learningLang, sections: parts }, ids, limits, settings, abort.signal);
        } catch (error) {
          if (!(error instanceof ProviderError) || abort.signal.aborted) throw error;
          // The section results are paid for and valid: show the first points and say the summary is incomplete.
          mergeFailed = true;
          lastError = error;
          result = { mainIdea: parts[0]!.mainIdea, points: parts.flatMap((p) => p.points.slice(0, 1)).slice(0, 5) };
        }
        this.deps.progress(plan.requests, plan.requests);
      }
      const byId = new Map(blocks.map((b) => [b.id, b]));
      const summary: Summary = {
        nativeLang, learningLang, model, mainIdea: result.mainIdea,
        points: result.points.map((p) => ({ ...p, warnings: checkPoint(p, byId, nativeLang, learningLang) })),
        short: pointLimits(blocks).min === 0,
        partial: lastError && { failed, total: sections.length, reason: lastError.code, merged: !mergeFailed },
      };
      if (!summary.partial) await this.deps.store.cache(finalKey, summary);
      return { summary, fromCache: false };
    } finally {
      clearInterval(awake);
      if (this.abort === abort) this.abort = null;
    }
  }

  private async call(system: string, user: unknown, ids: ReadonlySet<string>, limits: { min: number; max: number }, settings: Settings, signal: AbortSignal): Promise<RawSummary> {
    const { provider, allowDataCollection } = settings.online;
    const model = modelsFor(settings.online).summary;
    if (signal.aborted) throw new ProviderError('cancelled');
    const key = await this.deps.notebook.authorize(settings, model, Math.ceil(JSON.stringify(user).length / 3.3) + 600, 900);
    return this.deps.notebook.metered('summary', model, settings, () =>
      chatJson({
        provider, key, model, system, user, schemaName: 'satir_summary', jsonSchema: summaryJsonSchema,
        validate: (v) => validateSummary(v, ids, limits), maxTokens: 3000, timeoutMs: TIMEOUT, allowDataCollection, signal,
      }, this.deps.fetchFn));
  }
}
