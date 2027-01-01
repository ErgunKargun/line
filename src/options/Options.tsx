import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { loadApiKey, saveApiKey } from '../background/settings-store';
import { accountProblem } from '../core/account';
import { isUsable, pairSupport, type PairSupport } from '../core/capabilities';
import { toCsv } from '../core/csv';
import type { MessageKey, Translate } from '../core/i18n';
import { languageName, LANGUAGES } from '../core/languages';
import { isServiceOrigin, PROVIDER_IDS, providerPermission, PROVIDERS, type ProviderId, type TokenPrice } from '../core/online-providers';
import { SERVER } from '../core/server';
import { modelsFor, type ModelChoice, type Settings } from '../core/settings';
import { parseHostRule } from '../core/url';
import { downloadTranslator, translatorAvailability } from '../providers/chrome-ai';
import { localSummaryStatus, type LocalSummaryStatus } from '../providers/chrome-summary';
import type { ModelInfo } from '../providers/chat';
import { send } from '../send';
import { FreeDiskSpace } from '../ui/FreeDiskSpace';
import { openShared, useAccount, usePanelEvents, useSettings } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { ThemePicker } from '../ui/ThemePicker';
import { Info } from './Info';

interface SectionProps {
  settings: Settings;
  t: Translate;
  update: (patch: Partial<Settings>) => Promise<void>;
}

/** The menu. Each id is also the section's address: options.html#reading. */
const GROUPS = [
  { title: null, items: [{ id: 'languages', name: 'section_languages' }, { id: 'reading', name: 'section_reading' }, { id: 'card', name: 'section_card', info: 'card_help' }, { id: 'privacy', name: 'section_privacy' }] },
  { title: 'group_optional', items: [{ id: 'local-summary', name: 'section_local_summary', info: 'local_requirements' }, { id: 'ai', name: 'section_online' }, { id: 'account', name: 'section_account' }] },
  { title: 'group_data', items: [{ id: 'data', name: 'section_data' }, { id: 'about', name: 'section_about' }] },
] as const;
type SectionId = (typeof GROUPS)[number]['items'][number]['id'];
const SECTIONS: readonly { id: SectionId; name: MessageKey; info?: MessageKey }[] = GROUPS.flatMap((g) => [...g.items]);
const fromAddress = (): SectionId => SECTIONS.find((x) => `#${x.id}` === location.hash)?.id ?? 'languages';

export function Options() {
  const { settings, t, update } = useSettings();
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(fromAddress);
  const timer = useRef(0);
  const menu = useRef<HTMLElement>(null);
  const change = useCallback(async (patch: Partial<Settings>) => {
    await update(patch);
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), 1500);
  }, [update]);
  useEffect(() => void (document.title = t('options_title')), [t]);
  useEffect(() => {
    const follow = () => setOpen(fromAddress());
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);
  // On a narrow window the menu is a strip that scrolls sideways.
  useEffect(() => {
    void menu.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [open, settings]);
  if (!settings) return null;
  const props = { settings, t, update: change };
  const show = (id: SectionId, content: ReactNode) => <Section id={id} t={t} open={id === open} onFound={() => { flushSync(() => setOpen(id)); location.hash = id; }}>{content}</Section>;
  return (
    <div className="settings-page">
      <nav ref={menu} aria-label={t('options_title')}>
        <h1 className="logo" aria-label={t('options_title')}>Satır<small>{t('settings').toLocaleLowerCase(settings.uiLang)}</small></h1>
        <div className="links">
          {GROUPS.map((group) => (
            <div key={group.items[0].id}>
              {group.title && <p>{t(group.title)}</p>}
              <ul>
                {group.items.map(({ id, name }) => <li key={id}><a href={`#${id}`} aria-current={id === open ? 'page' : undefined}>{t(name)}</a></li>)}
              </ul>
            </div>
          ))}
        </div>
        <ThemePicker t={t} theme={settings.theme} update={change} />
      </nav>
      <main>
        {show('languages', <Languages {...props} />)}
        {show('reading', <Reading {...props} />)}
        {show('card', <Card {...props} />)}
        {show('privacy', <Privacy {...props} />)}
        {show('local-summary', <LocalSummary {...props} />)}
        {show('ai', <Online {...props} />)}
        {show('account', <AccountSection {...props} />)}
        {show('data', <Data {...props} />)}
        {show('about', <About {...props} />)}
      </main>
      <div role="status">{saved && <span className="saved"><Icon name="check" />{t('settings_saved')}</span>}</div>
    </div>
  );
}

/** Closed sections stay in the page, so the browser's own search still finds them and opens the right one. */
function Section({ id, t, open, onFound, children }: { id: SectionId; t: Translate; open: boolean; onFound: () => void; children: ReactNode }) {
  const node = useRef<HTMLElement>(null);
  const found = useRef(onFound);
  useLayoutEffect(() => {
    found.current = onFound;
    // React writes `hidden` as a plain flag, which would keep the text out of the browser's search.
    if (open) node.current!.removeAttribute('hidden');
    else node.current!.setAttribute('hidden', 'until-found');
  });
  useEffect(() => {
    const section = node.current!;
    const reveal = () => found.current();
    section.addEventListener('beforematch', reveal);
    return () => section.removeEventListener('beforematch', reveal);
  }, []);
  const { name, info } = SECTIONS.find((x) => x.id === id)!;
  return (
    <section ref={node} id={id} aria-labelledby={`${id}-title`}>
      <div className="heading">
        <h2 id={`${id}-title`}>{t(name)}</h2>
        {info && <Info name={t(name)} text={t(info)} t={t} />}
      </div>
      {children}
    </section>
  );
}

function About({ t }: SectionProps) {
  const file = (path: string) => ({ href: chrome.runtime.getURL(path), target: '_blank', rel: 'noreferrer' });
  return (
    <>
      <p>{t('about_what')}</p>
      <p>{t('about_how')}</p>
      <p className="hint">
        {t('about_sources')} <a {...file('dictionary/LICENSE.txt')}>{t('about_license_dictionary')}</a>, <a {...file('wordnet/LICENSE.txt')}>{t('about_license_wordnet')}</a>
      </p>
      <p className="hint">{t('about_font')} <a {...file('font/LICENSE.txt')}>OFL-1.1</a></p>
      <p className="hint">
        {t('about_code')} <a {...file('LICENSE.txt')}>AGPL-3.0</a> · <a href="https://github.com/ErgunKargun/line" target="_blank" rel="noreferrer">{t('about_source')}</a>
      </p>
      <div className="heading"><h3>{t('shortcuts')}</h3><Info name={t('shortcuts')} text={t('shortcuts_help')} t={t} /></div>
    </>
  );
}

/** `info` waits behind an "i". The `help` of a Field or Check is always readable. */
type Explained = { info?: string; t: Translate } | { info?: undefined; t?: undefined };

function Name({ id, label, info, t }: { id: string; label: string } & Explained) {
  return <span className="name"><label htmlFor={id}>{label}</label>{info && <Info name={label} text={info} t={t} />}</span>;
}

function Field({ label, help, warn, children, ...explained }: { label: string; help?: ReactNode; warn?: string | null; children: (id: string) => ReactNode } & Explained) {
  const id = useId();
  return (
    <div className="field">
      <Name id={id} label={label} {...explained} />
      {children(id)}
      {help && <p className="hint">{help}</p>}
      {warn && <p className="warn" role="alert">{warn}</p>}
    </div>
  );
}

function Check({ label, help, checked, disabled, inList = false, onChange, ...explained }: { label: string; help?: string | undefined; checked: boolean; disabled?: boolean; inList?: boolean; onChange: (on: boolean) => void } & Explained) {
  const id = useId();
  return (
    <div className={inList ? 'choice in-list' : 'choice'}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <Name id={id} label={label} {...explained} />
      {help && <span className="hint">{help}</span>}
    </div>
  );
}

// ---- languages ---------------------------------------------------------------

function Languages({ settings, t, update }: SectionProps) {
  const { nativeLang, learningLangs, uiLang } = settings;
  const [support, setSupport] = useState<PairSupport[]>([]);
  const [progress, setProgress] = useState<Record<string, number | 'failed'>>({});
  const online = settings.online.enabled;
  const refresh = useCallback(async () => {
    const others = LANGUAGES.map((l) => l.code).filter((c) => c !== nativeLang);
    setSupport(await Promise.all(others.flatMap((c) => [pairSupport(c, nativeLang, online, translatorAvailability), pairSupport(nativeLang, c, online, translatorAvailability)])));
  }, [nativeLang, online]);
  useEffect(() => void refresh(), [refresh]);
  const usable = (code: string) => support.some((p) => (p.sourceLang === code || p.targetLang === code) && isUsable(p));
  const name = (code: string) => languageName(code, uiLang);
  const download = (p: PairSupport) => {
    const key = `${p.sourceLang}-${p.targetLang}`;
    setProgress((x) => ({ ...x, [key]: 0 }));
    downloadTranslator(p.sourceLang, p.targetLang, (n) => setProgress((x) => ({ ...x, [key]: n }))).then(
      () => { setProgress(({ [key]: _done, ...rest }) => rest); void refresh(); },
      () => setProgress((x) => ({ ...x, [key]: 'failed' })),
    );
  };
  const shown = support.filter((p) => learningLangs.includes(p.sourceLang) || learningLangs.includes(p.targetLang));
  return (
    <>
      <Field label={t('ui_language')}>{(id) => (
        <select id={id} value={uiLang} onChange={(e) => void update({ uiLang: e.target.value as Settings['uiLang'] })}>
          <option value="tr">Türkçe</option>
          <option value="en">English</option>
        </select>
      )}</Field>
      <Field label={t('native_language')}>{(id) => (
        <select id={id} value={nativeLang} onChange={(e) => {
          const next = e.target.value;
          const rest = learningLangs.filter((l) => l !== next);
          const langs = rest.length ? rest : [nativeLang];
          void update({ nativeLang: next, learningLangs: langs, activeLearning: langs.includes(settings.activeLearning) ? settings.activeLearning : langs[0]! });
        }}>
          {LANGUAGES.map((l) => <option key={l.code} value={l.code} disabled={l.code !== nativeLang && !usable(l.code)}>{l[uiLang]}</option>)}
        </select>
      )}</Field>
      <fieldset>
        <legend>{t('learning_languages')}</legend>
        {LANGUAGES.filter((l) => l.code !== nativeLang).map((l) => {
          const on = learningLangs.includes(l.code);
          const works = usable(l.code);
          return (
            <Check key={l.code} inList label={l[uiLang]} checked={on} disabled={(!on && !works) || (on && learningLangs.length === 1)}
              help={support.length && !works ? t('language_unavailable', { lang: l[uiLang], reason: t('dir_none') }) : undefined}
              onChange={(add) => {
                const langs = add ? [...learningLangs, l.code] : learningLangs.filter((x) => x !== l.code);
                void update({ learningLangs: langs, activeLearning: langs.includes(settings.activeLearning) ? settings.activeLearning : langs[0]! });
              }} />
          );
        })}
      </fieldset>
      <Field label={t('active_learning')}>{(id) => (
        <select id={id} value={settings.activeLearning} onChange={(e) => void update({ activeLearning: e.target.value })}>
          {learningLangs.map((l) => <option key={l} value={l}>{name(l)}</option>)}
        </select>
      )}</Field>
      <Field label={t('source_language')}>{(id) => (
        <select id={id} value={settings.sourceMode === 'auto' ? 'auto' : settings.manualSource} onChange={(e) =>
          void update(e.target.value === 'auto' ? { sourceMode: 'auto' } : { sourceMode: 'manual', manualSource: e.target.value })}>
          <option value="auto">{t('source_auto')}</option>
          <optgroup label={t('source_manual_pick')}>
            {LANGUAGES.map((l) => <option key={l.code} value={l.code} disabled={l.code !== nativeLang && !usable(l.code)}>{l[uiLang]}</option>)}
          </optgroup>
        </select>
      )}</Field>
      <div>
        <div className="heading"><h3>{t('directions')}</h3><Info name={t('directions')} text={t('directions_help')} t={t} /></div>
        <ul className="list">
          {shown.map((p) => {
            const key = `${p.sourceLang}-${p.targetLang}`;
            const state = progress[key];
            const parts = [
              p.glossary && t('dir_glossary'), p.wordnet && t('dir_wordnet'),
              p.chrome === 'available' && t('dir_chrome_ready'), p.chrome === 'downloadable' && t('dir_chrome_download'),
              p.chrome === 'downloading' && t('dir_chrome_downloading'), p.online && PROVIDERS[settings.online.provider].name,
            ].filter(Boolean);
            return (
              <li key={key} data-pair={key}>
                <span className="grow"><strong>{name(p.sourceLang)} → {name(p.targetLang)}</strong><br />
                  <span className="hint">{isUsable(p) ? parts.join(' · ') : t('dir_none')}</span>
                </span>
                {state === 'failed' && <span className="warn" role="alert">{t('download_failed')}</span>}
                {typeof state === 'number' ? <span className="hint" role="status">{t('downloading', { n: state })}</span>
                  : (p.chrome === 'downloadable' || p.chrome === 'downloading') && <button type="button" className="secondary" onClick={() => download(p)}>{t('download')}</button>}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

// ---- reading & card ------------------------------------------------------------

function Reading({ settings, t, update }: SectionProps) {
  const { trigger } = settings;
  return (
    <>
      <Field label={t('double_click')}>{(id) => (
        <select id={id} value={trigger.action} onChange={(e) => void update({ trigger: { ...trigger, action: e.target.value as 'save' | 'ask' } })}>
          <option value="save">{t('action_save')}</option>
          <option value="ask">{t('action_ask')}</option>
        </select>
      )}</Field>
      <Field label={t('modifier')}>{(id) => (
        <select id={id} value={trigger.modifier} onChange={(e) => void update({ trigger: { ...trigger, modifier: e.target.value as Settings['trigger']['modifier'] } })}>
          <option value="none">{t('modifier_none')}</option>
          <option value="alt">Alt</option>
          <option value="ctrl">Ctrl / ⌘</option>
          <option value="shift">Shift</option>
        </select>
      )}</Field>
      <Field label={t('hover_delay')}>{(id) => (
        <input id={id} type="number" min={200} max={300} step={10} defaultValue={settings.hoverDelay} onBlur={(e) => {
          const n = Math.min(300, Math.max(200, Math.round(Number(e.target.value)) || 250));
          e.target.value = String(n);
          if (n !== settings.hoverDelay) void update({ hoverDelay: n });
        }} />
      )}</Field>
      <Check label={t('preview_unsaved')} info={t('preview_unsaved_help')} t={t} checked={settings.previewUnsaved} onChange={(previewUnsaved) => void update({ previewUnsaved })} />
      <Check label={t('inline_code')} info={t('inline_code_help')} t={t} checked={settings.inlineCode} onChange={(inlineCode) => void update({ inlineCode })} />
      <Check label={t('highlight_known')} checked={settings.highlightKnown} onChange={(highlightKnown) => void update({ highlightKnown })} />
      <Check label={t('fade_learned')} checked={settings.fadeLearned} onChange={(fadeLearned) => void update({ fadeLearned })} />
    </>
  );
}

function Card({ settings, t, update }: SectionProps) {
  const { cardFields } = settings;
  const move = (i: number, by: number) => {
    const next = [...cardFields];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    void update({ cardFields: next });
  };
  return (
    <>
      <ul className="list">
        {cardFields.map((f, i) => {
          const label = t(`field_${f.id}`);
          return (
            <li key={f.id} data-field={f.id}>
              <span className="grow"><Check inList label={label} checked={f.visible} onChange={(visible) => void update({ cardFields: cardFields.map((x) => (x.id === f.id ? { ...x, visible } : x)) })} /></span>
              <span className="move">
                <button type="button" className="square" disabled={i === 0} aria-label={t('move_up', { field: label })} onClick={() => move(i, -1)}><Icon name="up" /></button>
                <button type="button" className="square" disabled={i === cardFields.length - 1} aria-label={t('move_down', { field: label })} onClick={() => move(i, 1)}><Icon name="lower" /></button>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ---- privacy -------------------------------------------------------------------

function Privacy({ settings, t, update }: SectionProps) {
  const [sites, setSites] = useState<string[]>([]);
  const [host, setHost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const { origins = [] } = await chrome.permissions.getAll();
    setSites(origins.filter((o) => !isServiceOrigin(o)));
  }, []);
  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    chrome.permissions.onAdded.addListener(onChange);
    chrome.permissions.onRemoved.addListener(onChange);
    return () => {
      chrome.permissions.onAdded.removeListener(onChange);
      chrome.permissions.onRemoved.removeListener(onChange);
    };
  }, [refresh]);
  const block = () => {
    const rule = parseHostRule(host);
    if (!rule) return setError(t('invalid_site'));
    setError(null);
    setHost('');
    if (!settings.blocklist.includes(rule)) void update({ blocklist: [...settings.blocklist, rule] });
  };
  return (
    <>
      <Check label={t('store_sentences')} info={t('store_sentences_help')} t={t} checked={settings.storeSentences} onChange={(storeSentences) => void update({ storeSentences })} />
      <div className="inline">
        <button type="button" className="secondary" onClick={() => {
          if (confirm(t('purge_sentences_confirm'))) void send({ type: 'purge-sentences' }).then(() => setMessage(t('sentences_purged')), () => setMessage(t('action_failed')));
        }}>{t('purge_sentences')}</button>
        <span className="hint" role="status">{message}</span>
      </div>
      <div>
        <h3>{t('allowed_sites')}</h3>
        {sites.length ? (
          <ul className="list">
            {sites.map((o) => (
              <li key={o}><span className="grow">{o.replace(/\/\*$/, '')}</span>
                <button type="button" aria-label={t('remove_named', { name: o })} onClick={() => void chrome.permissions.remove({ origins: [o] }).catch(() => setMessage(t('action_failed')))}>{t('remove')}</button>
              </li>
            ))}
          </ul>
        ) : <p className="hint">{t('no_allowed_sites')}</p>}
      </div>
      <div>
        <div className="heading"><h3>{t('blocked_sites')}</h3><Info name={t('blocked_sites')} text={t('blocked_help')} t={t} /></div>
        <ul className="list">
          {settings.blocklist.map((h) => (
            <li key={h}><span className="grow">{h}</span>
              <button type="button" aria-label={t('remove_named', { name: h })} onClick={() => void update({ blocklist: settings.blocklist.filter((x) => x !== h) })}>{t('remove')}</button>
            </li>
          ))}
        </ul>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); block(); }}>
          <input value={host} placeholder={t('site_placeholder')} aria-label={t('add_site')} aria-invalid={Boolean(error)} onChange={(e) => setHost(e.target.value)} />
          <button type="submit" className="secondary">{t('add_site')}</button>
        </form>
        {error && <p className="warn" role="alert">{error}</p>}
      </div>
    </>
  );
}

// ---- AI ------------------------------------------------------------------

type UsageSummary = { monthUsd: number; monthRequests: number; monthTokens: number; unknownCost: number };

const MODEL_STATUS = { available: 'local_ready', downloading: 'local_arriving', downloadable: 'local_download_first', no_language: 'local_download_first' } as const;

function LocalSummary({ settings, t, update }: SectionProps) {
  const [status, setStatus] = useState<LocalSummaryStatus | null>(null);
  const on = settings.localSummary;
  useEffect(() => {
    const check = () => void localSummaryStatus('en').then(setStatus);
    check();
    // On return from Chrome's settings or the panel the model may be gone or have arrived.
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [on]);
  const usable = status !== null && status !== 'no_device';
  return (
    <>
      <p>{t('local_summary_help')}</p>
      <Check label={t('local_summary_enable')} checked={on} disabled={!usable && !on} onChange={(localSummary) => void update({ localSummary })} />
      <p className={status && !usable ? 'warn' : 'hint'} role="status">
        {!status ? t('local_checking') : usable ? `${t('local_suitable')} ${t(MODEL_STATUS[status])}${on ? '' : ` ${t('local_turn_on_help')}`}` : t('local_no_device')}
      </p>
      {!on && (status === 'available' || status === 'downloading') && <FreeDiskSpace t={t} />}
    </>
  );
}

type SetOnline = (change: Partial<Settings['online']> | ((now: Settings['online']) => Partial<Settings['online']>)) => Promise<void>;

function Online({ settings, t, update }: SectionProps) {
  const { online } = settings;
  const { provider } = online;
  const { name } = PROVIDERS[provider];
  const [message, setMessage] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const latest = useRef(online);
  useLayoutEffect(() => {
    latest.current = online;
  });
  // Changes start from the newest settings: a permission prompt or a slow list may answer after the user has moved on.
  const set: SetOnline = (change) => {
    latest.current = { ...latest.current, ...(typeof change === 'function' ? change(latest.current) : change) };
    return update({ online: latest.current });
  };
  const refresh = useCallback(async () => setUsage(await (await openShared()).usage()), []);
  useEffect(() => void refresh(), [refresh]);
  usePanelEvents((e) => e.event === 'words' && void refresh());

  const choose = async (next: ProviderId) => {
    // Another provider is another recipient: unless its address was allowed before, it has to be turned on by hand.
    const allowed = await chrome.permissions.contains({ origins: [providerPermission(next)] });
    setMessage(null);
    await set((now) => ({ provider: next, enabled: now.enabled && allowed }));
  };
  const enable = async (on: boolean) => {
    if (on && !(await chrome.permissions.request({ origins: [providerPermission(provider)] }).catch(() => false))) return setMessage(t('err_no_permission'));
    setMessage(null);
    await set((now) => (now.provider === provider ? { enabled: on } : {}));
  };
  return (
    <>
      <p>{t('online_help')}</p>
      <Field label={t('provider')} info={t('provider_help')} t={t} warn={message}>{(id) => (
        <select id={id} value={provider} onChange={(e) => void choose(e.target.value as ProviderId)}>
          {PROVIDER_IDS.map((p) => <option key={p} value={p}>{PROVIDERS[p].name}</option>)}
        </select>
      )}</Field>
      <Check label={t('online_enable', { provider: name })} checked={online.enabled} onChange={(on) => void enable(on)} />
      <p className="hint" data-testid="sent">{t('online_sent', { sentence: online.sendSentence ? t('online_sent_sentence') : '' })}</p>
      <Check label={t('send_sentence')} info={t('send_sentence_help')} t={t} checked={online.sendSentence} onChange={(sendSentence) => void set({ sendSentence })} />
      {provider === 'openrouter'
        ? <Check label={t('allow_collection')} help={t('allow_collection_help')} checked={online.allowDataCollection} onChange={(allowDataCollection) => void set({ allowDataCollection })} />
        : <p className="hint">{t('provider_terms', { provider: name })}</p>}
      <ProviderAccess key={provider} online={online} t={t} set={set} />
      <NumberField label={t('budget')} value={online.monthlyBudgetUsd} min={0} max={1000} step={0.5} info={t('usage_note')} t={t} help={t('usage_limit')} onSave={(monthlyBudgetUsd) => void set({ monthlyBudgetUsd })} />
      <NumberField label={t('daily_requests')} value={online.dailyRequests} min={1} max={5000} step={1} onSave={(n) => void set({ dailyRequests: Math.round(n) })} />
      {usage && (
        <p>{t('usage', { requests: usage.monthRequests, tokens: usage.monthTokens.toLocaleString(settings.uiLang), usd: usage.monthUsd.toFixed(4) })}
          {usage.unknownCost > 0 && ` ${t('usage_unknown', { n: usage.unknownCost })}`}</p>
      )}
      <ClearCache t={t} />
    </>
  );
}

function ClearCache({ t }: Pick<SectionProps, 't'>) {
  const [cleared, setCleared] = useState(false);
  return (
    <div className="inline">
      <button type="button" className="secondary" onClick={() => void send({ type: 'clear-cache' }).then(() => setCleared(true))}>{t('clear_cache')}</button>
      <span className="hint" role="status">{cleared && t('cache_cleared')}</span>
    </div>
  );
}

const LOAD_ERRORS = ['offline', 'rate_limited', 'no_key', 'unauthorized', 'credits'] as const;

/** Key, models and prices of the chosen provider. */
function ProviderAccess({ online, t, set }: Pick<SectionProps, 't'> & { online: Settings['online']; set: SetOnline }) {
  const { provider } = online;
  const { keysUrl, pricingUrl, start } = PROVIDERS[provider];
  const listHasPrices = start === null;
  const choice = modelsFor(online);
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const refresh = useCallback(async () => setHasKey(Boolean(await loadApiKey(provider))), [provider]);
  useEffect(() => void refresh(), [refresh]);

  /** Touches only the models of this provider, whichever is chosen by now. */
  const save = (change: (now: ModelChoice) => Partial<ModelChoice>) => set(({ models: all }) => {
    const now = modelsFor({ provider, models: all });
    const next = { ...now, ...change(now) };
    const pricing = Object.fromEntries(Object.entries(next.pricing).filter(([id]) => id === next.word || id === next.summary));
    return { models: { ...all, [provider]: { ...next, pricing } } };
  });
  const storeKey = async (value: string) => {
    await saveApiKey(provider, value);
    setKey('');
    await refresh();
  };
  const loadModels = async () => {
    try {
      const list = await send<ModelInfo[]>({ type: 'load-models', provider });
      setModels(list);
      setMessage(t('models_loaded', { n: list.length }));
      const prices = Object.fromEntries(list.flatMap((m) => (m.price ? [[m.id, m.price] as const] : [])));
      if (listHasPrices) await save((now) => ({ pricing: { ...now.pricing, ...prices } }));
    } catch (error) {
      const code = LOAD_ERRORS.find((c) => error instanceof Error && c === error.message);
      setMessage(t(code ? `err_${code}` : 'err_provider_down'));
    }
  };
  const pick = (field: 'word' | 'summary', id: string) => {
    const listed = models.find((m) => m.id === id)?.price;
    void save((now) => {
      const price = listed ?? now.pricing[id] ?? (start?.model === id ? start.price : null);
      return { [field]: id, pricing: { ...now.pricing, ...(price && { [id]: price }) } };
    });
  };
  const priceText = (id: string) => {
    const p = choice.pricing[id];
    return p ? t('model_price', { in: perMillion(p.prompt), out: perMillion(p.completion) }) : t('model_price_unknown');
  };
  return (
    <>
      <Field label={t('api_key')} info={t('api_key_help')} t={t} help={<>{hasKey && `${t('api_key_set')} `}<a href={keysUrl} target="_blank" rel="noreferrer">{t('api_key_get')}</a></>}>{(id) => (
        <form className="inline" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void storeKey(key.trim()); }}>
          <input id={id} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
          <button type="submit" className="secondary" disabled={!key.trim()}>{t('api_key_save')}</button>
          {hasKey && <button type="button" onClick={() => void storeKey('')}>{t('api_key_clear')}</button>}
        </form>
      )}</Field>
      <div className="inline">
        <button type="button" className="secondary" disabled={!online.enabled || (!listHasPrices && !hasKey)} onClick={() => void loadModels()}>{t('load_models')}</button>
        <span className="hint" role="status">{message}</span>
      </div>
      <datalist id="models">{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
      {(['word', 'summary'] as const).map((field) => (
        <Field key={field} label={t(field === 'word' ? 'word_model' : 'summary_model')} help={listHasPrices && choice[field] && priceText(choice[field])}>{(id) => (
          <input id={id} key={choice[field]} list="models" defaultValue={choice[field]} placeholder={t('model_placeholder')} spellCheck={false}
            onBlur={(e) => e.target.value.trim() !== choice[field] && pick(field, e.target.value.trim())} />
        )}</Field>
      ))}
      {!listHasPrices && [...new Set([choice.word, choice.summary])].filter(Boolean).map((model) => (
        <PriceField key={model} model={model} price={choice.pricing[model]} pricingUrl={pricingUrl} t={t} onSave={(price) => void save((now) => ({ pricing: { ...now.pricing, [model]: price } }))} />
      ))}
    </>
  );
}

const perMillion = (usd: number): string => String(Number((usd * 1e6).toFixed(4)));

/** For providers whose list has no prices. Without one the monthly budget could not be kept. */
function PriceField({ model, price, pricingUrl, t, onSave }: Pick<SectionProps, 't'> & { model: string; price: TokenPrice | undefined; pricingUrl: string; onSave: (price: TokenPrice) => void }) {
  const [input, setInput] = useState(price ? perMillion(price.prompt) : '');
  const [output, setOutput] = useState(price ? perMillion(price.completion) : '');
  const save = () => {
    const [prompt, completion] = [input, output].map((v) => (v.trim() === '' ? NaN : Number(v) / 1e6)) as [number, number];
    if (prompt >= 0 && completion >= 0 && (prompt !== price?.prompt || completion !== price.completion)) onSave({ prompt, completion });
  };
  return (
    <Field label={t('price_of', { model })} warn={price ? null : t('price_needed')} help={<>{t('price_help')} <a href={pricingUrl} target="_blank" rel="noreferrer">{t('price_page')}</a></>}>{(id) => (
      <div className="inline">
        <label>{t('price_input')}<input id={id} type="number" min={0} step="any" value={input} aria-label={`${model}: ${t('price_input')}`} onChange={(e) => setInput(e.target.value)} onBlur={save} /></label>
        <label>{t('price_output')}<input type="number" min={0} step="any" value={output} aria-label={`${model}: ${t('price_output')}`} onChange={(e) => setOutput(e.target.value)} onBlur={save} /></label>
      </div>
    )}</Field>
  );
}

function AccountSection({ settings, t, update }: SectionProps) {
  const account = useAccount(true);
  const [busy, setBusy] = useState<'account_waiting' | 'account_syncing' | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const run = async (type: 'sign-in' | 'sync-now' | 'sign-out' | 'delete-account' | 'open-membership', label: typeof busy = null) => {
    setProblem(null);
    setBusy(label);
    try {
      await send({ type });
    } catch (error) {
      setProblem(accountProblem(error));
    }
    setBusy(null);
  };
  const signIn = async () => {
    if (!(await chrome.permissions.request({ permissions: ['identity'], origins: [`${SERVER}/*`] }).catch(() => false))) return setProblem('account_err_no_permission');
    await run('sign-in', 'account_waiting');
  };
  const date = (at: number) => new Date(at).toLocaleString(settings.uiLang, { dateStyle: 'medium', timeStyle: 'short' });
  const warning = problem ?? (account?.error && `account_err_${account.error}` as const);
  const signInButton = <button type="button" className="secondary" disabled={busy !== null} onClick={() => void signIn()}>{t('account_sign_in')}</button>;
  return (
    <>
      <p>{t('account_help')}</p>
      <Check label={t('account_context')} help={t('account_context_help')} checked={settings.syncContext} onChange={(syncContext) => void update({ syncContext })} />
      {account ? (
        <>
          <p>{t('account_signed_in', { email: account.email })}{account.plan && <><br />{t(`account_plan_${account.plan}`)}</>}</p>
          {account.summariesLeft && <p className="hint">{t('member_left', account.summariesLeft)}</p>}
          <p className="hint">
            {account.syncedAt ? t('account_synced', { date: date(account.syncedAt) }) : t('account_never')}
            {account.paidUntil !== null && ` · ${t('account_paid_until', { date: date(account.paidUntil) })}`}
          </p>
          {account.skipped > 0 && <p className="warn">{t('account_skipped', { n: account.skipped })}</p>}
          <div className="inline">
            {account.error === 'signed_out' || account.error === 'no_permission' ? signInButton : (
              <>
                <button type="button" className="secondary" disabled={busy !== null} onClick={() => void run('open-membership')}>{t(account.plan ? 'membership_page' : 'membership_get')}</button>
                <button type="button" className="secondary" disabled={busy !== null} onClick={() => void run('sync-now', 'account_syncing')}>{t('account_sync_now')}</button>
              </>
            )}
            <button type="button" className="secondary" disabled={busy !== null} onClick={() => void run('sign-out')}>{t('account_sign_out')}</button>
            <button type="button" className="secondary" disabled={busy !== null} onClick={() => { if (confirm(t('account_delete_confirm'))) void run('delete-account'); }}>{t('account_delete')}</button>
          </div>
        </>
      ) : <div>{signInButton}</div>}
      <p className="hint" role="status">{busy && t(busy)}</p>
      {warning && <p className="warn" role="alert">{t(warning)}</p>}
    </>
  );
}

function NumberField({ label, value, min, max, step, help, onSave, ...explained }: { label: string; value: number; min: number; max: number; step: number; help?: string; onSave: (n: number) => void } & Explained) {
  return (
    <Field label={label} help={help} {...explained}>{(id) => (
      <input id={id} type="number" min={min} max={max} step={step} defaultValue={value} onBlur={(e) => {
        const n = Number(e.target.value);
        const next = e.target.value === '' || !Number.isFinite(n) ? value : Math.min(max, Math.max(min, n));
        e.target.value = String(next);
        if (next !== value) onSave(next);
      }} />
    )}</Field>
  );
}

// ---- data ------------------------------------------------------------------------

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Data({ settings, t, update }: SectionProps) {
  const [message, setMessage] = useState<{ text: string; warn: boolean } | null>(null);
  const [withSettings, setWithSettings] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const day = () => new Date().toISOString().slice(0, 10);
  const guard = (job: () => Promise<void>) => () => void job().catch(() => setMessage({ text: t('action_failed'), warn: true }));
  const restore = async () => {
    const picked = file.current?.files?.[0];
    if (!picked) return;
    file.current!.value = '';
    try {
      const result = await send<{ added: number; updated: number; settings: Settings | null }>({ type: 'import', json: await picked.text() });
      if (withSettings && result.settings) {
        // Turning on a paid service, choosing where articles go or loosening limits stays a decision made here, not in a file.
        await update({ ...result.settings, online: settings.online, summarySource: settings.summarySource });
      }
      setMessage({ text: t('import_done', { added: result.added, updated: result.updated }), warn: false });
    } catch (error) {
      const key = `import_${error instanceof Error ? error.message : ''}`;
      const known = ['import_not_json', 'import_not_satir', 'import_newer_format', 'import_invalid'].includes(key);
      setMessage({ text: t(known ? (key as MessageKey) : 'action_failed'), warn: true });
    }
  };
  return (
    <>
      <div className="inline">
        <button type="button" className="secondary" onClick={guard(async () => {
          const data = await (await openShared()).exportAll();
          download(`satir-${day()}.json`, 'application/json', JSON.stringify({ ...data, settings }, null, 1));
        })}>{t('export_json')}</button>
        <button type="button" className="secondary" onClick={guard(async () => download(`satir-${day()}.csv`, 'text/csv;charset=utf-8', toCsv(await (await openShared()).all())))}>{t('export_csv')}</button>
        <button type="button" className="secondary" onClick={() => file.current?.click()}>{t('import_json')}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={() => void restore()} />
      </div>
      <Check label={t('import_settings')} info={t('import_help')} t={t} checked={withSettings} onChange={setWithSettings} />
      {message && <p className={message.warn ? 'warn' : 'hint'} role={message.warn ? 'alert' : 'status'}>{message.text}</p>}
    </>
  );
}
