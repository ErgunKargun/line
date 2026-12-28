import { useMemo } from 'react';
import type { Translate } from '../core/i18n';
import type { Settings } from '../core/settings';
import type { NotebookEntry } from '../db/store';
import type { ActiveTab } from '../ui/hooks';
import { Activation } from './Activation';
import { Sample } from './Sample';
import type { UndoItem } from './UndoBar';
import { WordRow } from './WordRow';

export interface ViewProps {
  entries: NotebookEntry[];
  settings: Settings;
  t: Translate;
  active: ActiveTab;
  docKey: string | null;
  setUndo: (item: UndoItem) => void;
}

export function ArticleView(props: ViewProps) {
  const { entries, settings, t, active, docKey } = props;
  const rows = useMemo(
    () => entries.filter((x) => x.encounters.some((e) => e.docKey === docKey))
      .sort((a, b) => latest(b, docKey) - latest(a, docKey)),
    [entries, docKey],
  );
  if (!active.state && active.tabId === null) return <p className="note" role="status">{t('loading')}</p>;
  if (!docKey) return <Activation active={active} t={t} />;
  return (
    <>
      {active.state?.title && <p className="article-title">{active.state.title}</p>}
      {rows.length ? (
        <ul className="rows">
          {rows.map((entry) => <WordRow key={entry.word.id} entry={entry} {...props} scope="article" />)}
        </ul>
      ) : (
        <section className="empty">
          <Sample />
          <h2>{t('article_empty_title')}</h2>
          <p>{t(settings.trigger.action === 'ask' ? 'article_empty_ask' : 'article_empty_body')}</p>
        </section>
      )}
    </>
  );
}

const latest = (entry: NotebookEntry, docKey: string | null): number =>
  Math.max(...entry.encounters.filter((e) => e.docKey === docKey).map((e) => e.lastAt));
