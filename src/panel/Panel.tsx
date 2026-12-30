import { ThemePicker } from '../ui/ThemePicker';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { dueWords } from '../cards/quiz';
import { Icon } from '../ui/Icon';
import { ArticleView } from './ArticleView';
import { NotebookView } from './NotebookView';
import { ReviewView } from './ReviewView';
import { SummaryView } from './SummaryView';
import { UndoBar, type UndoItem } from './UndoBar';
import { useLocalTranslation } from './useLocalTranslation';
import { useActiveTab, useNotebook, useNow, useSettings } from '../ui/hooks';

const TABS = ['article', 'notebook', 'review', 'summary'] as const;
type TabId = (typeof TABS)[number];

export function Panel() {
  const { settings, t, update } = useSettings();
  const active = useActiveTab();
  const { entries, failed } = useNotebook();
  const [tab, setTab] = useState<TabId>('article');
  const [undo, setUndo] = useState<UndoItem | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const docKey = active.state?.status === 'active' ? active.state.docKey : null;
  const translating = useLocalTranslation(entries, docKey);
  const [now] = useNow();
  const counts = useMemo((): Record<TabId, string> => {
    const words = (n: number) => (n ? t('words_count', { n }) : '');
    const due = entries ? dueWords(entries, now).length : 0;
    return {
      article: entries && docKey ? words(entries.filter((e) => e.encounters.some((x) => x.docKey === docKey)).length) : '',
      notebook: entries ? words(entries.length) : '',
      review: due ? t('words_due', { n: due }) : '',
      summary: '',
    };
  }, [entries, docKey, now, t]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(timer);
  }, [undo]);

  if (!settings) return null;
  const onKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]!;
    setTab(next);
    tabs.current?.querySelector<HTMLElement>(`#tab-${next}`)?.focus();
  };
  const common = { settings, t, active, docKey, setUndo };
  return (
    <div className="panel">
      <header className="top">
        <h1 className="logo">Satır<small aria-hidden="true">line</small></h1>
        <ThemePicker t={t} theme={settings.theme} update={update} />
        <button type="button" className="square" aria-label={t('settings')} title={t('settings')} onClick={() => void chrome.runtime.openOptionsPage()}><Icon name="settings" /></button>
      </header>
      <div className="tabs" role="tablist" ref={tabs} onKeyDown={onKey}>
        {TABS.map((id) => (
          <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="view" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
            {t(`tab_${id}`)}<small>{counts[id]}</small>
          </button>
        ))}
      </div>
      <main id="view" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {translating && <p className="note" role="status">{t('local_translation_running')}</p>}
        {failed ? <p className="note warn" role="alert">{t('load_error')}</p>
          : !entries ? <p className="note" role="status">{t('loading')}</p>
          : tab === 'article' ? <ArticleView {...common} entries={entries} />
          : tab === 'notebook' ? <NotebookView {...common} entries={entries} />
          : tab === 'review' ? <ReviewView {...common} entries={entries} />
          : <SummaryView key={`${active.tabId}:${docKey}`} {...common} entries={entries} update={update} />}
      </main>
      {undo && <UndoBar item={undo} t={t} onDone={() => setUndo(null)} />}
    </div>
  );
}
