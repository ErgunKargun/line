import { useEffect, useRef, useState } from 'react';
import type { Block } from '../core/article';
import { primaryLang } from '../core/language';
import { languageName } from '../core/languages';
import { localSummaryStatus, summarizeLocally, type LocalSummaryStatus } from '../providers/chrome-summary';
import type { ViewProps } from './ArticleView';

type Run = { step: 'idle'; failed: boolean } | { step: 'running'; percent: number | null } | { step: 'done'; points: string[] };

async function languageOf(blocks: readonly Block[], declared: string | null): Promise<string | null> {
  const text = blocks.map((b) => b.text).join('\n').slice(0, 5000);
  const found = await chrome.i18n.detectLanguage(text).catch(() => null);
  return primaryLang(found?.isReliable ? found.languages[0]?.language : null) ?? primaryLang(declared);
}

/** Summary by Chrome's on-device model. It is neither sent anywhere nor stored. */
export function LocalSummary({ blocks, declaredLang, settings, t }: Pick<ViewProps, 'settings' | 't'> & { blocks: Block[]; declaredLang: string | null }) {
  const [ready, setReady] = useState<{ lang: string; status: LocalSummaryStatus } | null>(null);
  const [run, setRun] = useState<Run>({ step: 'idle', failed: false });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    let current = true;
    void languageOf(blocks, declaredLang).then(async (found) => {
      const lang = found ?? 'en';
      const status = await localSummaryStatus(lang);
      if (current) setReady({ lang, status });
    });
    return () => { current = false; };
  }, [blocks, declaredLang]);
  if (!ready) return <p role="status">{t('loading')}</p>;
  const { lang, status } = ready;
  const name = languageName(lang, settings.uiLang);
  if (status === 'no_device') return <p className="warn">{t('local_no_device')} {t('local_requirements')}</p>;
  if (status === 'no_language') return <p className="warn">{t('local_no_language', { lang: name })}</p>;

  const start = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setRun({ step: 'running', percent: null });
    try {
      const points = await summarizeLocally(blocks.map((b) => b.text), lang, {
        signal: controller.signal,
        onDownload: (percent) => setRun((r) => (r.step === 'running' ? { ...r, percent } : r)),
      });
      setRun({ step: 'done', points });
    } catch {
      // Chrome gives no reason a reader could act on; the message suggests what to try.
      setRun({ step: 'idle', failed: !controller.signal.aborted });
    }
  };

  if (run.step === 'running') {
    const downloading = run.percent !== null && run.percent < 100;
    return (
      <>
        <p role="status">{downloading ? t('local_downloading', { percent: run.percent! }) : t('local_running')}</p>
        <button type="button" className="secondary" onClick={() => abort.current?.abort()}>{t('local_stop')}</button>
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
      <p className="hint">{t('local_private', { lang: name })}{status !== 'available' && ` ${t('local_download_first')}`}</p>
      {run.failed && <p className="warn" role="alert">{t('local_failed')}</p>}
      <button type="button" className="primary" onClick={() => void start()}>{t('local_start')}</button>
    </>
  );
}
