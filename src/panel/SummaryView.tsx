import { useEffect, useState } from 'react';
import type { Block } from '../core/article';
import type { MessageKey } from '../core/i18n';
import { loadApiKey } from '../background/settings-store';
import { PROVIDERS } from '../core/online-providers';
import { modelsFor } from '../core/settings';
import { planSummary, wordCount, type SummaryPoint, type SummaryReply } from '../core/summary';
import type { ExtractReply, ScrollResult } from '../messages';
import { estimateCost } from '../providers/chat';
import { send } from '../send';
import { usePanelEvents } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import type { ViewProps } from './ArticleView';
import { LocalSummary } from './LocalSummary';

type Scope = 'article' | 'selection';
type State =
  | { step: 'idle'; message: string | null; offerSelection: boolean }
  | { step: 'confirm'; scope: Scope; blocks: Block[]; lang: string | null; message: string | null }
  | { step: 'running'; done: number; total: number }
  | { step: 'done'; reply: SummaryReply; scope: Scope; words: number };

const IDLE: State = { step: 'idle', message: null, offerSelection: false };

export function SummaryView(props: ViewProps) {
  const { settings, t, active, docKey, entries } = props;
  const [state, setState] = useState<State>(IDLE);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const { online } = settings;
  const { summary: model, pricing } = modelsFor(online);
  const providerName = PROVIDERS[online.provider].name;
  useEffect(() => void loadApiKey(online.provider).then((k) => setHasKey(Boolean(k))), [online.provider, settings, state.step]);
  usePanelEvents((e) => {
    if (e.event === 'summary') setState((s) => (s.step === 'running' ? { ...s, ...e.progress } : s));
  });
  if (!docKey || active.tabId === null) return <section className="summary"><p>{t('summary_needs_page')}</p></section>;
  const { tabId } = active;
  const ready = online.enabled && hasKey && model !== '';

  const prepare = async (scope: Scope) => {
    const found = await send<ExtractReply | undefined>({ type: 'to-page', tabId, command: { type: 'extract', scope } }).catch(() => undefined);
    if (!found) return setState({ step: 'idle', message: t('action_failed'), offerSelection: false });
    if (scope === 'selection' && !found.blocks.length) return setState({ step: 'idle', message: t('summary_no_selection'), offerSelection: true });
    if (scope === 'article' && found.quality !== 'ok') return setState({ step: 'idle', message: t(found.quality === 'gated' ? 'summary_gated' : 'summary_thin'), offerSelection: true });
    setState({ step: 'confirm', scope, blocks: found.blocks, lang: found.lang, message: null });
  };
  const run = async (scope: Scope, blocks: Block[], lang: string | null) => {
    const plan = planSummary(blocks);
    setState({ step: 'running', done: 0, total: plan.requests });
    try {
      setState({ step: 'done', scope, words: wordCount(blocks), reply: await send<SummaryReply>({ type: 'summarize', tabId, scope, contentHash: plan.hash }) });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'changed') setState({ step: 'idle', message: t('summary_changed'), offerSelection: false });
      else setState({ step: 'confirm', scope, blocks, lang, message: errorText(code, t) });
    }
  };

  if (state.step === 'running') {
    return (
      <section className="summary">
        <p role="status">{t('summary_running', { done: state.done, total: state.total })}</p>
        <button type="button" className="secondary" onClick={() => void send({ type: 'cancel-summary' })}>{t('cancel')}</button>
      </section>
    );
  }
  if (state.step === 'confirm') {
    const heading = <h2>{t(state.scope === 'article' ? 'summary_prepare' : 'summary_prepare_selection')}</h2>;
    const local = settings.localSummary && <LocalSummary blocks={state.blocks} declaredLang={state.lang} settings={settings} t={t} />;
    if (local && !ready) {
      return (
        <section className="summary">
          {heading}
          <p>{t('local_scope', { blocks: state.blocks.length, words: wordCount(state.blocks) })}</p>
          {local}
          <button type="button" className="secondary" onClick={() => setState(IDLE)}>{t('back')}</button>
        </section>
      );
    }
    const plan = planSummary(state.blocks);
    const cost = estimateCost(pricing[model], plan.promptTokens, plan.completionTokens);
    const tokens = (plan.promptTokens + plan.completionTokens).toLocaleString(settings.uiLang);
    return (
      <section className="summary">
        {heading}
        {local && <>{local}<h2>{providerName}</h2></>}
        <p>{t(state.scope === 'article' ? 'summary_scope' : 'summary_scope_selection', { blocks: state.blocks.length, words: wordCount(state.blocks), requests: plan.requests })}</p>
        {ready ? (
          <p>{t('summary_scope_model', { provider: providerName, model })}<br />
            {cost === null ? t('summary_estimate_unknown', { tokens }) : t('summary_estimate', { tokens, usd: cost.toFixed(4) })}</p>
        ) : <p>{t('summary_needs_online')} <button type="button" className="link" onClick={() => void chrome.runtime.openOptionsPage()}>{t('settings')}</button></p>}
        <p className="hint">{t('summary_not_sent')}</p>
        <details><summary>{t('summary_show_text')}<Icon name="down" /></summary><pre>{state.blocks.map((b) => b.text).join('\n\n')}</pre></details>
        {state.message && <p className="warn" role="alert">{state.message}</p>}
        <div className="actions">
          <button type="button" className="primary" disabled={!ready} onClick={() => void run(state.scope, state.blocks, state.lang)}>{t('summary_send')}</button>
          <button type="button" onClick={() => setState(IDLE)}>{t('cancel')}</button>
        </div>
      </section>
    );
  }
  const terms = entries.filter((e) => e.encounters.some((x) => x.docKey === docKey));
  if (state.step === 'done') {
    const { summary, fromCache } = state.reply;
    return (
      <section className="summary">
        <h2>{t('summary_main_idea')}</h2>
        <div>
          <p className="lead" lang={summary.learningLang}>{summary.mainIdea.learning}</p>
          <p className="idea" lang={summary.nativeLang}>{summary.mainIdea.native}</p>
        </div>
        {summary.partial && (
          <p className="warn" role="alert">
            {summary.partial.failed > 0 && `${t('summary_partial', { failed: summary.partial.failed, total: summary.partial.total })} `}
            {!summary.partial.merged && `${t('summary_unmerged')} `}
            {errorText(summary.partial.reason, t)}
          </p>
        )}
        {!summary.points.length && summary.short && <p className="hint">{t('summary_short')}</p>}
        <div>{summary.points.map((p, i) => <Point key={i} point={p} native={summary.nativeLang} learning={summary.learningLang} t={t} tabId={tabId} />)}</div>
        <p className="hint">
          {t(state.scope === 'article' ? 'summary_of_article' : 'summary_of_selection', { words: state.words })}<br />
          {t(fromCache ? 'summary_cached' : 'source_openrouter')} · {summary.model}
        </p>
        {terms.length > 0 && (
          <>
            <h2>{t('summary_terms')}</h2>
            <ul className="terms">
              {terms.map((e) => {
                const enc = e.encounters.find((x) => x.docKey === docKey)!;
                return <li key={e.word.id}><strong lang={e.word.sourceLang}>{enc.surface}</strong> <span className="under" lang={e.word.targetLang}>{e.senses.find((s) => s.id === enc.senseId)?.translation}</span></li>;
              })}
            </ul>
          </>
        )}
        <button type="button" className="secondary" onClick={() => setState(IDLE)}>{t('back')}</button>
      </section>
    );
  }
  return (
    <section className="summary">
      <p>{t('summary_intro')}</p>
      <div className="actions">
        <button type="button" className={state.offerSelection ? 'secondary' : 'primary'} onClick={() => void prepare('article')}>{t('summary_prepare')}</button>
        <button type="button" className={state.offerSelection ? 'primary' : 'secondary'} onClick={() => void prepare('selection')}>{t('summary_prepare_selection')}</button>
      </div>
      {!ready && !settings.localSummary && hasKey !== null && <p className="hint">{t('summary_needs_online')} <button type="button" className="link" onClick={() => void chrome.runtime.openOptionsPage()}>{t('settings')}</button></p>}
      {state.message && <p className="warn" role="alert">{state.message}</p>}
    </section>
  );
}

const ERROR_KEYS = ['no_key', 'no_model', 'no_permission', 'offline', 'timeout', 'cancelled', 'unauthorized', 'credits', 'rate_limited', 'no_endpoint', 'invalid_schema', 'provider_down', 'budget', 'quota'].map((c) => `err_${c}`);
const errorText = (code: string, t: ViewProps['t']): string => t(ERROR_KEYS.includes(`err_${code}`) ? (`err_${code}` as MessageKey) : 'action_failed');

function Point({ point, native, learning, t, tabId }: Pick<ViewProps, 't'> & { point: SummaryPoint; native: string; learning: string; tabId: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const go = async (blockId: string) => {
    const result = await send<ScrollResult | undefined>({ type: 'to-page', tabId, command: { type: 'scroll-to-block', blockId } }).catch(() => undefined);
    setMessage(result === 'found' ? null : t('not_found_in_page'));
  };
  return (
    <div className="pair">
      <p lang={learning}>{point.learning}</p>
      <p className="under" lang={native}>{point.native}</p>
      {point.warnings.map((w) => <p key={w} className="warn">{t(`summary_check_${w}`)}</p>)}
      <div className="actions">
        {point.sourceIds.map((id, i) => <button key={id} type="button" className="link" onClick={() => void go(id)}>{t('summary_go_source')}{point.sourceIds.length > 1 ? ` ${i + 1}` : ''}</button>)}
      </div>
      {message && <p className="warn" role="alert">{message}</p>}
    </div>
  );
}
