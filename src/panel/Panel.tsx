import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArticleView } from './ArticleView';
import { NotebookView } from './NotebookView';
import { ReviewView } from './ReviewView';
import { SummaryView } from './SummaryView';
import { UndoBar, type UndoItem } from './UndoBar';
import { useLocalTranslation } from './useLocalTranslation';
import { useActiveTab, useNotebook, useSettings } from '../ui/hooks';

const TABS = ['article', 'notebook', 'review', 'summary'] as const;
type TabId = (typeof TABS)[number];

export function Panel() {
  const { settings, t } = useSettings();
  const active = useActiveTab();
  const { entries, failed } = useNotebook();
  const [tab, setTab] = useState<TabId>('article');
  const [undo, setUndo] = useState<UndoItem | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const docKey = active.state?.status === 'active' ? active.state.docKey : null;
  const translating = useLocalTranslation(entries, docKey);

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
        <h1>Satır</h1>
        <button type="button" onClick={() => void chrome.runtime.openOptionsPage()}>{t('settings')}</button>
      </header>
      <div className="tabs" role="tablist" ref={tabs} onKeyDown={onKey}>
        {TABS.map((id) => (
          <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="view" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
            {t(`tab_${id}`)}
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
          : <SummaryView key={`${active.tabId}:${docKey}`} {...common} entries={entries} />}
      </main>
      {undo && <UndoBar item={undo} t={t} onDone={() => setUndo(null)} />}
    </div>
  );
}
