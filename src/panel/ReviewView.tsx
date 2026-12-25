import type { ViewProps } from './ArticleView';

export function ReviewView({ t }: ViewProps) {
  return (
    <section className="empty">
      <h2>{t('review_none_title')}</h2>
      <p>{t('review_none_body')}</p>
    </section>
  );
}
