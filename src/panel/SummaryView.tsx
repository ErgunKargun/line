import { useEffect, useState } from 'react';
import type { Block } from '../core/article';
import type { MessageKey } from '../core/i18n';
import { loadApiKey } from '../background/settings-store';
import { languageName, LANGUAGES } from '../core/languages';
import { PROVIDERS } from '../core/online-providers';
import { modelsFor, type Settings } from '../core/settings';
import { MAX_CHARS, outputLangs, planSummary, summaryCacheKey, wordCount, type SummaryDraft, type SummaryReply, type Warning } from '../core/summary';
import type { ExtractReply, ScrollResult } from '../messages';
import { estimateCost } from '../providers/chat';
import { send } from '../send';
import { usePanelEvents } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import type { ViewProps } from './ArticleView';
import { LocalSummary } from './LocalSummary';

type Scope = 'article' | 'selection';
type Langs = SummaryReply['summary']['langs'];
type State =
  | { step: 'idle'; message: string | null; offerSelection: boolean }
  | { step: 'confirm'; scope: Scope; blocks: Block[]; lang: string | null; message: string | null }
  | { step: 'running'; key: string; langs: Langs; draft: SummaryDraft }
  | { step: 'done'; reply: SummaryReply; scope: Scope; words: number };

const IDLE: State = { step: 'idle', message: null, offerSelection: false };

export function SummaryView(props: ViewProps & { update: (patch: Partial<Settings>) => Promise<void> }) {
  const { settings, t, active, docKey, entries, update } = props;
  const [state, setState] = useState<State>(IDLE);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const { online } = settings;
  const { summary: model, pricing } = modelsFor(online);
  const providerName = PROVIDERS[online.provider].name;
  useEffect(() => void loadApiKey(online.provider).then((k) => setHasKey(Boolean(k))), [online.provider, settings, state.step]);
  usePanelEvents((e) => {
    if (e.event === 'summary') setState((s) => (s.step === 'running' && s.key === e.key ? { ...s, draft: e.draft } : s));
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
    const langs = outputLangs(settings, lang);
    const { hash } = planSummary(blocks, langs.length);
    setState({ step: 'running', key: summaryCacheKey(hash, langs, online.provider, model), langs: langs.map((l) => l.code), draft: { mainIdea: [], points: [] } });
    try {
      setState({ step: 'done', scope, words: wordCount(blocks), reply: await send<SummaryReply>({ type: 'summarize', tabId, scope, contentHash: hash }) });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'changed') setState({ step: 'idle', message: t('summary_changed'), offerSelection: false });
      else setState({ step: 'confirm', scope, blocks, lang, message: errorText(code, t) });
    }
  };

  if (state.step === 'running') {
    return (
      <section className="summary" aria-busy="true">
        <Written {...state.draft} langs={state.langs} t={t} tabId={tabId} />
        <p className="hint" role="status">{t(state.draft.mainIdea.length ? 'summary_writing' : 'summary_reading')}</p>
        <button type="button" className="secondary" onClick={() => void send({ type: 'cancel-summary', key: state.key })}>{t('cancel')}</button>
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
    const plan = planSummary(state.blocks, outputLangs(settings, state.lang).length);
    const cost = estimateCost(pricing[model], plan.promptTokens, plan.completionTokens);
    const tokens = (plan.promptTokens + plan.completionTokens).toLocaleString(settings.uiLang);
    return (
      <section className="summary">
        {heading}
        {local && <>{local}<h2>{providerName}</h2></>}
        <p>{t(state.scope === 'article' ? 'summary_scope' : 'summary_scope_selection', { blocks: state.blocks.length, words: wordCount(state.blocks) })}</p>
        <SummaryLanguage settings={settings} t={t} update={update} />
        {ready ? (
          <p>{t('summary_scope_model', { provider: providerName, model })}<br />
            {cost === null ? t('summary_estimate_unknown', { tokens }) : t('summary_estimate', { tokens, usd: cost.toFixed(4) })}</p>
        ) : <p>{t('summary_needs_online')} <button type="button" className="link" onClick={() => void chrome.runtime.openOptionsPage()}>{t('settings')}</button></p>}
        <p className="hint">{t('summary_not_sent')}</p>
        <details><summary>{t('summary_show_text')}<Icon name="down" /></summary><pre>{state.blocks.map((b) => b.text).join('\n\n')}</pre></details>
        {plan.tooLong && <p className="warn" role="alert">{t('summary_too_long', { chars: MAX_CHARS.toLocaleString(settings.uiLang) })}</p>}
        {state.message && <p className="warn" role="alert">{state.message}</p>}
        <div className="actions">
          <button type="button" className="primary" disabled={!ready || plan.tooLong} onClick={() => void run(state.scope, state.blocks, state.lang)}>{t('summary_send')}</button>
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
        <Written {...summary} t={t} tabId={tabId} />
        {summary.cut && <p className="warn" role="alert">{t('summary_cut')}</p>}
        {!summary.points.length && summary.short && <p className="hint">{t('summary_short')}</p>}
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

function SummaryLanguage({ settings, t, update }: Pick<ViewProps, 'settings' | 't'> & { update: (patch: Partial<Settings>) => Promise<void> }) {
  const name = (code: string) => languageName(code, settings.uiLang);
  return (
    <label className="stack">
      {t('summary_lang')}
      <select value={settings.summaryLang} onChange={(e) => void update({ summaryLang: e.target.value })}>
        <option value="both">{t('summary_lang_both', { first: name(settings.activeLearning), second: name(settings.nativeLang) })}</option>
        <option value="source">{t('summary_lang_source')}</option>
        {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l[settings.uiLang]}</option>)}
      </select>
    </label>
  );
}

/** The summary itself, the same while it is being written and afterwards. */
function Written({ mainIdea, points, langs, t, tabId }: Pick<ViewProps, 't'> & { mainIdea: string[]; points: Array<PointProps['point']>; langs: Langs; tabId: number }) {
  if (!mainIdea.length) return null;
  return (
    <>
      <h2>{t('summary_main_idea')}</h2>
      <div>{mainIdea.map((text, i) => <p key={i} className={i ? 'idea' : 'lead'} lang={langs[i] ?? undefined}>{text}</p>)}</div>
      {points.length > 0 && <div>{points.map((p, i) => <Point key={i} point={p} langs={langs} t={t} tabId={tabId} />)}</div>}
    </>
  );
}

interface PointProps {
  point: { texts: string[]; sourceIds: string[]; warnings?: Warning[] };
  langs: Langs;
  tabId: number;
}

function Point({ point, langs, t, tabId }: Pick<ViewProps, 't'> & PointProps) {
  const [message, setMessage] = useState<string | null>(null);
  const go = async (blockId: string) => {
    const result = await send<ScrollResult | undefined>({ type: 'to-page', tabId, command: { type: 'scroll-to-block', blockId } }).catch(() => undefined);
    setMessage(result === 'found' ? null : t('not_found_in_page'));
  };
  return (
    <div className="pair">
      {point.texts.map((text, i) => <p key={i} className={i ? 'under' : undefined} lang={langs[i] ?? undefined}>{text}</p>)}
      {point.warnings?.map((w) => <p key={w} className="warn">{t(`summary_check_${w}`)}</p>)}
      <div className="actions">
        {point.sourceIds.map((id, i) => <button key={id} type="button" className="link" onClick={() => void go(id)}>{t('summary_go_source')}{point.sourceIds.length > 1 ? ` ${i + 1}` : ''}</button>)}
      </div>
      {message && <p className="warn" role="alert">{message}</p>}
    </div>
  );
}
