import { useEffect, useRef, useState } from 'react';
import type { Block } from '../core/article';
import { primaryLang } from '../core/language';
import { languageName } from '../core/languages';
import type { Settings } from '../core/settings';
import { localSummaryStatus, summarizeLocally, type LocalSummaryStatus } from '../providers/chrome-summary';
import { FreeDiskSpace } from '../ui/FreeDiskSpace';
import type { ViewProps } from './ArticleView';

type Run =
  | { step: 'idle'; failed: boolean }
  /** Waits for a yes to the download. */
  | { step: 'ask' }
  | { step: 'running'; percent: number | null }
  /** The reader gave up on a download, and what has arrived is still on the disk. */
  | { step: 'left' }
  | { step: 'done'; points: string[] };
interface Text { blocks: Block[]; declaredLang: string | null }
interface Ready { lang: string; status: LocalSummaryStatus }

async function languageOf(blocks: readonly Block[], declared: string | null): Promise<string | null> {
  const text = blocks.map((b) => b.text).join('\n').slice(0, 5000);
  const found = await chrome.i18n.detectLanguage(text).catch(() => null);
  return primaryLang(found?.isReliable ? found.languages[0]?.language : null) ?? primaryLang(declared);
}

function useStatus({ blocks, declaredLang }: Text): [Ready | null, (ready: Ready) => void] {
  const [ready, setReady] = useState<Ready | null>(null);
  useEffect(() => {
    let current = true;
    void languageOf(blocks, declaredLang).then(async (found) => {
      const lang = found ?? 'en';
      const status = await localSummaryStatus(lang);
      if (current) setReady({ lang, status });
    });
    return () => { current = false; };
  }, [blocks, declaredLang]);
  return [ready, setReady];
}

/** While the setting is off, a computer that can summarize this text says so. Nothing starts until it is turned on. */
export function LocalOffer({ t, update, ...text }: Text & Pick<ViewProps, 't'> & { update: (patch: Partial<Settings>) => Promise<void> }) {
  const [ready] = useStatus(text);
  if (!ready || ready.status === 'no_device' || ready.status === 'no_language') return null;
  return (
    <>
      <p>{t('local_offer')}</p>
      <button type="button" className="secondary" onClick={() => void update({ localSummary: true })}>{t('local_turn_on')}</button>
    </>
  );
}

/** The question takes the place of the button that was pressed, so the keyboard and the screen reader go on from here. */
const focusOn = (node: HTMLElement | null) => node?.focus();

/** Summary by Chrome's on-device model. It is neither sent anywhere nor stored. */
export function LocalSummary({ settings, t, ...text }: Text & Pick<ViewProps, 'settings' | 't'>) {
  const [ready, setReady] = useStatus(text);
  const [run, setRun] = useState<Run>({ step: 'idle', failed: false });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  if (!ready) return <p role="status">{t('loading')}</p>;
  const { lang, status } = ready;
  const name = languageName(lang, settings.uiLang);
  const leftover = run.step === 'left' && (
    <>
      <p role="status">{t(status === 'available' ? 'local_left_ready' : 'local_left')}</p>
      <FreeDiskSpace t={t} />
    </>
  );
  // With a disk that is too full Chrome calls the computer unsuitable, and that is when the space is needed most.
  if (status === 'no_device') return <>{leftover}<p className="warn">{t('local_no_device')} {t('local_requirements')}</p></>;
  if (status === 'no_language') return <>{leftover}<p className="warn">{t('local_no_language', { lang: name })}</p></>;

  const start = async (download: boolean) => {
    const controller = new AbortController();
    abort.current = controller;
    setRun({ step: 'running', percent: download ? 0 : null });
    try {
      const points = await summarizeLocally(text.blocks.map((b) => b.text), lang, {
        signal: controller.signal,
        // Chrome reports progress even when nothing is downloaded, so it is heard only after a yes.
        ...(download && { download: (percent: number) => setRun((r) => (r.step === 'running' ? { ...r, percent } : r)) }),
      });
      setRun({ step: 'done', points });
    } catch (error) {
      if (controller.signal.aborted) setRun(download ? { step: 'left' } : { step: 'idle', failed: false });
      else if (error instanceof Error && error.message === 'needs_download') setRun({ step: 'ask' });
      // Chrome gives no reason a reader could act on; the message suggests what to try.
      else setRun({ step: 'idle', failed: true });
      setReady({ lang, status: await localSummaryStatus(lang) });
    }
  };

  if (run.step === 'ask') {
    return (
      <div role="group" aria-labelledby="local-ask" tabIndex={-1} ref={focusOn}>
        <h3 id="local-ask">{t('local_ask')}</h3>
        <p>{t('local_ask_why')}</p>
        <div className="actions">
          <button type="button" className="primary" onClick={() => void start(true)}>{t('local_download')}</button>
          <button type="button" onClick={() => setRun({ step: 'idle', failed: false })}>{t('cancel')}</button>
        </div>
      </div>
    );
  }
  if (run.step === 'running') {
    const downloading = run.percent !== null && run.percent < 100;
    return (
      <>
        <p role="status">{downloading ? t('local_downloading', { percent: run.percent! }) : t('local_running')}</p>
        <button type="button" className="secondary" onClick={() => abort.current?.abort()}>{t(downloading ? 'cancel' : 'local_stop')}</button>
      </>
    );
  }
  if (run.step === 'done') {
    return (
      <>
        <ul lang={lang}>{run.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
        <p className="hint">{t('local_result')}</p>
      </>
    );
  }
  return (
    <>
      {leftover}
      <p className="hint">{t('local_private', { lang: name })}{status !== 'available' && ` ${t('local_download_first')}`}</p>
      {run.step === 'idle' && run.failed && <p className="warn" role="alert">{t('local_failed')}</p>}
      <button type="button" className="primary" onClick={() => (status === 'available' ? void start(false) : setRun({ step: 'ask' }))}>{t('local_start')}</button>
    </>
  );
}
