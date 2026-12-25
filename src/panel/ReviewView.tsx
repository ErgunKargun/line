import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ARTICLE_LIMIT, articleWords, DUE_LIMIT, dueWords, questionsFor, type Question } from '../core/quiz';
import { DAY, schedule } from '../core/srs';
import type { Grade } from '../core/types';
import { send } from '../send';
import type { ViewProps } from './ArticleView';

const GRADES: readonly Grade[] = ['again', 'hard', 'good'];

export function ReviewView({ entries, settings, t, docKey }: ViewProps) {
  const [round, setRound] = useState<{ questions: Question[]; index: number; good: number } | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const article = useMemo(() => (docKey ? questionsFor(articleWords(entries, docKey), docKey, settings, ARTICLE_LIMIT) : []), [entries, docKey, settings]);
  const due = useMemo(() => questionsFor(dueWords(entries, now), null, settings, DUE_LIMIT), [entries, now, settings]);

  if (round && round.index < round.questions.length) {
    const question = round.questions[round.index]!;
    return (
      <section className="review">
        <p className="hint">{t('review_progress', { i: round.index + 1, n: round.questions.length })}</p>
        <QuestionView key={question.wordId} question={question} entry={entries.find((e) => e.word.id === question.wordId)} t={t} onGrade={async (grade) => {
          await send({ type: 'review', wordId: question.wordId, grade });
          setRound({ ...round, index: round.index + 1, good: round.good + (grade === 'good' ? 1 : 0) });
        }} />
      </section>
    );
  }
  if (round) {
    return (
      <section className="review" role="status">
        <h2>{t('review_done_title')}</h2>
        <p>{t('review_done_body', { good: round.good, n: round.questions.length })}</p>
        <div><button type="button" className="secondary" onClick={() => { setNow(Date.now()); setRound(null); }}>{t('back')}</button></div>
      </section>
    );
  }
  const start = (questions: Question[]) => setRound({ questions, index: 0, good: 0 });
  return (
    <section className="review">
      <h2>{t(article.length || due.length ? 'review_title' : 'review_none_title')}</h2>
      {!article.length && !due.length && <p>{t('review_none_body')}</p>}
      {article.length > 0 && (
        <div>
          <p>{t('review_intro_article', { n: article.length })}</p>
          <button type="button" className="primary" onClick={() => start(article)}>{t('review_start_article')}</button>
        </div>
      )}
      {due.length > 0 && <div><button type="button" className="secondary" onClick={() => start(due)}>{t('review_start_due', { n: due.length })}</button></div>}
      <p className="hint">{t('review_policy')}</p>
    </section>
  );
}

function QuestionView({ question: q, entry, t, onGrade }: Pick<ViewProps, 't'> & { question: Question; entry: ViewProps['entries'][number] | undefined; onGrade: (grade: Grade) => Promise<void> }) {
  const [hints, setHints] = useState(0);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const answer = useRef<HTMLParagraphElement>(null);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => { if (shown) answer.current?.focus(); }, [shown]);
  const list = [
    q.definition && { label: t('hint_definition'), ...q.definition },
    q.translation && { label: t(q.translation.lang === 'tr' ? 'hint_translation' : 'hint_translation_generic'), ...q.translation },
    q.kind === 'produce' && { label: t('hint_first_letter'), text: `${q.answer[0]}…`, lang: q.answerLang },
  ].filter((x) => x !== null && x !== false);
  const wait = (grade: Grade) => {
    if (grade === 'again' || !entry) return t('grade_again_when');
    const at = Date.now();
    return t('days', { n: Math.round((schedule(entry.word.review, grade, at).dueAt! - at) / DAY) });
  };
  const grade = async (g: Grade) => {
    setBusy(true);
    await onGrade(g).catch(() => { setBusy(false); setFailed(true); });
  };
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>{q.kind === 'blank' ? t('review_blank') : q.kind === 'produce' ? t('review_produce', { word: q.prompt }) : t('review_no_sentence')}</h2>
      {q.kind === 'blank' && (
        <p className="question" lang={q.promptLang}>
          {q.parts.map((part, i) => <Fragment key={i}>{i > 0 && (shown ? <mark>{q.answer}</mark> : <span className="blank" role="img" aria-label="…">&nbsp;</span>)}{part}</Fragment>)}
        </p>
      )}
      {q.kind === 'definition' && <p className="question" lang={q.promptLang}>{q.prompt}</p>}
      <div className="hints">
        {list.slice(0, shown ? list.length : hints).map((h) => <p key={h.label} className="hint-text"><span className="hint">{h.label}</span><br /><span lang={h.lang}>{h.text}</span></p>)}
        {!shown && hints < list.length && <button type="button" className="secondary" onClick={() => setHints(hints + 1)}>{list[hints]!.label}</button>}
      </div>
      {shown ? (
        <>
          <p className="question" ref={answer} tabIndex={-1}><strong lang={q.answerLang}>{q.answer}</strong></p>
          <div className="grades">
            {GRADES.map((g) => <button key={g} type="button" disabled={busy} onClick={() => void grade(g)}>{t(`grade_${g}`)}<small>{wait(g)}</small></button>)}
          </div>
          {failed && <p className="warn" role="alert">{t('action_failed')}</p>}
        </>
      ) : <div><button type="button" className="primary" onClick={() => setShown(true)}>{t('show_answer')}</button></div>}
    </>
  );
}
