import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ARTICLE_LIMIT, articleWords, DUE_LIMIT, dueWords, questionsFor, type Question } from '../cards/quiz';
import { DAY, schedule, upcoming } from '../core/srs';
import type { Grade } from '../core/types';
import { send } from '../send';
import { useNow } from '../ui/hooks';
import type { ViewProps } from './ArticleView';
import { leadOf } from './lead';

const GRADES: readonly Grade[] = ['again', 'hard', 'good'];

export function ReviewView({ entries, settings, t, docKey }: ViewProps) {
  const [round, setRound] = useState<{ questions: Question[]; index: number; good: number } | null>(null);
  const [now, renewNow] = useNow();
  const article = useMemo(() => (docKey ? questionsFor(articleWords(entries, docKey), docKey, settings, ARTICLE_LIMIT) : []), [entries, docKey, settings]);
  const due = useMemo(() => questionsFor(dueWords(entries, now), null, settings, DUE_LIMIT), [entries, now, settings]);

  if (round && round.index < round.questions.length) {
    const question = round.questions[round.index]!;
    return (
      <section className="review">
        <div className="steps" aria-hidden="true">{round.questions.map((q, i) => <i key={q.wordId} className={i <= round.index ? 'on' : ''} />)}</div>
        <QuestionView key={question.wordId} question={question} progress={t('review_progress', { i: round.index + 1, n: round.questions.length })}
          entry={entries.find((e) => e.word.id === question.wordId)} t={t} onGrade={async (grade) => {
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
        <button type="button" className="secondary" onClick={() => { renewNow(); setRound(null); }}>{t('back')}</button>
      </section>
    );
  }
  const start = (questions: Question[]) => setRound({ questions, index: 0, good: 0 });
  const { tomorrow, week } = upcoming(entries.map((e) => e.word), now);
  return (
    <section className="review">
      <h2>{t(article.length || due.length ? 'review_title' : 'review_none_title')}</h2>
      {!article.length && !due.length && <p>{t('review_none_body')}</p>}
      {due.length > 0 && (
        <>
          <p>{t('review_intro_due', { n: dueWords(entries, now).length })}</p>
          <Waiting questions={due} />
          <button type="button" className="primary" onClick={() => start(due)}>{t('review_start_due', { n: due.length })}</button>
        </>
      )}
      {article.length > 0 && (
        <div className={due.length ? 'also' : 'only'}>
          <p>{t('review_intro_article', { n: article.length })}</p>
          {!due.length && <Waiting questions={article} />}
          <button type="button" className={due.length ? 'secondary' : 'primary'} onClick={() => start(article)}>{t('review_start_article')}</button>
        </div>
      )}
      <p className="hint">{week > 0 && `${t('review_upcoming', { tomorrow, week })} `}{t('review_policy')}</p>
    </section>
  );
}

const Gap = () => <span className="blank" role="img" aria-label="…">&nbsp;</span>;

/** The first few questions, cut to the part around the gap. */
function Waiting({ questions }: { questions: readonly Question[] }) {
  return (
    <ul className="waiting">
      {questions.slice(0, 4).map((q) => {
        const [before = '', after = ''] = q.parts;
        // A word near the end of its sentence is shown by what comes before it.
        return (
          <li key={q.wordId} lang={q.promptLang}>
            {q.kind !== 'blank' ? q.prompt : after.length < 20 ? <>{leadOf(before)} <Gap />{after}</> : <><Gap />{after}</>}
          </li>
        );
      })}
    </ul>
  );
}

/** Longer meanings would push the sentence apart, so they go below it. */
const FITS_UNDER = 24;

function QuestionView({ question: q, progress, entry, t, onGrade }: Pick<ViewProps, 't'> & { question: Question; progress: string; entry: ViewProps['entries'][number] | undefined; onGrade: (grade: Grade) => Promise<void> }) {
  const [askedAt] = useState(Date.now);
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
    return t('days', { n: Math.round((schedule(entry.word.review, grade, askedAt).dueAt! - askedAt) / DAY) });
  };
  const grade = async (g: Grade) => {
    setBusy(true);
    await onGrade(g).catch(() => { setBusy(false); setFailed(true); });
  };
  const under = q.translation && q.translation.text.length <= FITS_UNDER ? q.translation : null;
  const solution = <ruby><strong lang={q.answerLang}>{q.answer}</strong>{under && <rt lang={under.lang}><span>{under.text}</span></rt>}</ruby>;
  const hint = (h: (typeof list)[number]) => <p key={h.label} className="hint-text"><span className="hint">{h.label}</span><span lang={h.lang}>{h.text}</span></p>;
  return (
    <>
      <h2 className="ask" ref={heading} tabIndex={-1}>{progress} · {q.kind === 'blank' ? t('review_blank') : q.kind === 'produce' ? t('review_produce', { word: q.prompt }) : t('review_no_sentence')}</h2>
      {q.kind === 'blank' && (
        <p className="question" lang={q.promptLang} ref={answer} tabIndex={-1}>
          {q.parts.map((part, i) => <Fragment key={i}>{i > 0 && (!shown ? <Gap /> : i === 1 ? solution : <mark>{q.answer}</mark>)}{part}</Fragment>)}
        </p>
      )}
      {q.kind === 'definition' && <p className="question" lang={q.promptLang}>{q.prompt}</p>}
      {q.kind !== 'blank' && shown && <p className="question" ref={answer} tabIndex={-1}>{solution}</p>}
      <div className="hints">
        {list.slice(0, shown ? list.length : hints).filter((h) => !shown || h.text !== under?.text).map(hint)}
        {!shown && hints < list.length && <button type="button" className="secondary" onClick={() => setHints(hints + 1)}>{list[hints]!.label}</button>}
      </div>
      {shown ? (
        <>
          <div className="grades">
            {GRADES.map((g) => <button key={g} type="button" disabled={busy} onClick={() => void grade(g)}>{t(`grade_${g}`)}<small>{wait(g)}</small></button>)}
          </div>
          {failed && <p className="warn" role="alert">{t('action_failed')}</p>}
        </>
      ) : <button type="button" className="primary" onClick={() => setShown(true)}>{t('show_answer')}</button>}
    </>
  );
}
