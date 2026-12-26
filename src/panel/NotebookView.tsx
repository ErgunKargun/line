import { useDeferredValue, useMemo, useState } from 'react';
import { filterEntries, NO_FILTERS, type Filters } from '../core/filter';
import { languageName } from '../core/languages';
import { useNow } from '../ui/hooks';
import type { ViewProps } from './ArticleView';
import { WordRow } from './WordRow';

const PAGE = 60;

export function NotebookView(props: ViewProps) {
  const { entries, settings, t } = props;
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [limit, setLimit] = useState(PAGE);
  const [now] = useNow();
  const deferred = useDeferredValue(filters);
  const langs = useMemo(() => [...new Set(entries.map((e) => e.word.sourceLang))].sort(), [entries]);
  const hosts = useMemo(() => [...new Set(entries.flatMap((e) => e.encounters.map((x) => x.host).filter(Boolean)))].sort(), [entries]);
  const found = useMemo(() => filterEntries(entries, deferred, now), [entries, deferred, now]);
  const change = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setLimit(PAGE);
  };
  if (!entries.length) {
    return (
      <section className="empty">
        <h2>{t('notebook_empty_title')}</h2>
        <p>{t('notebook_empty_body')}</p>
      </section>
    );
  }
  const narrowed = filters.lang !== 'any' || filters.since !== 'any' || filters.host !== 'any' || filters.status !== 'any';
  return (
    <>
      <div className="search">
        <input type="search" value={filters.query} placeholder={t('search')} aria-label={t('search')} onChange={(e) => change({ query: e.target.value })} />
        <details open={narrowed || undefined}>
          <summary>{t('filters')}</summary>
          <div className="filters">
            <label>{t('filter_language')}
              <select value={filters.lang} onChange={(e) => change({ lang: e.target.value })}>
                <option value="any">{t('any')}</option>
                {langs.map((l) => <option key={l} value={l}>{languageName(l, settings.uiLang)}</option>)}
              </select>
            </label>
            <label>{t('filter_date')}
              <select value={filters.since} onChange={(e) => change({ since: e.target.value as Filters['since'] })}>
                <option value="any">{t('any')}</option>
                <option value="today">{t('date_today')}</option>
                <option value="week">{t('date_week')}</option>
                <option value="month">{t('date_month')}</option>
              </select>
            </label>
            <label>{t('filter_host')}
              <select value={filters.host} onChange={(e) => change({ host: e.target.value })}>
                <option value="any">{t('any')}</option>
                {hosts.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </label>
            <label>{t('filter_status')}
              <select value={filters.status} onChange={(e) => change({ status: e.target.value as Filters['status'] })}>
                <option value="any">{t('any')}</option>
                <option value="new">{t('status_new')}</option>
                <option value="learning">{t('status_learning')}</option>
                <option value="learned">{t('status_learned')}</option>
              </select>
            </label>
          </div>
        </details>
        <p className="count" role="status">{t('words_count', { n: found.length })}</p>
      </div>
      {found.length ? (
        <>
          <ul className="rows">
            {found.slice(0, limit).map((entry) => <WordRow key={entry.word.id} entry={entry} {...props} scope="notebook" />)}
          </ul>
          {found.length > limit && (
            <button type="button" className="secondary more" onClick={() => setLimit((n) => n + PAGE * 3)}>
              {t('show_more', { n: Math.min(PAGE * 3, found.length - limit) })}
            </button>
          )}
        </>
      ) : (
        <section className="empty">
          <p>{t('no_match')}</p>
          <button type="button" className="secondary" onClick={() => change(NO_FILTERS)}>{t('clear_filters')}</button>
        </section>
      )}
    </>
  );
}
