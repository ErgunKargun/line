import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { otherMeaning, savedCard } from '../cards/card';
import type { CardModel, Direction, Encounter } from '../core/types';
import { learningStatus } from '../core/srs';
import type { ScrollResult } from '../messages';
import { send } from '../send';
import { renderCard } from '../ui/card';
import { Icon } from '../ui/Icon';
import type { NotebookEntry } from '../db/store';
import type { ViewProps } from './ArticleView';
import { leadOf } from './lead';

type Props = Omit<ViewProps, 'entries'> & { entry: NotebookEntry; scope: 'article' | 'notebook' };

export function WordRow({ entry, scope, settings, t, active, docKey, setUndo }: Props) {
  const { word, encounters } = entry;
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<DOMRect | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef(0);
  const row = useRef<HTMLLIElement>(null);
  const here = encounters.filter((e) => e.docKey === docKey);
  const main = (scope === 'article' ? here[0] : encounters[0]) ?? null;
  // Same model and same renderer as the page card, built from local data.
  const card = useMemo(() => savedCard(entry, main, settings), [entry, main, settings]);

  const act = useCallback(async (job: Promise<unknown>) => {
    try {
      await job;
      setMessage(null);
    } catch {
      setMessage(t('action_failed'));
    }
  }, [t]);
  const goTo = async (enc: Encounter) => {
    setPreview(null);
    if (enc.docKey !== docKey || active.tabId === null) return setMessage(null);
    const result = await send<ScrollResult | undefined>({ type: 'to-page', tabId: active.tabId, command: { type: 'scroll-to', encounterId: enc.id } }).catch(() => undefined);
    setMessage(result === 'found' ? null : result === 'ambiguous' ? t('several_in_page') : enc.quote ? t('not_found_in_page') : t('quote_not_stored'));
  };
  const remove = async () => {
    const undoId = await send<string | null>({ type: 'remove-word', wordId: word.id, docKey: scope === 'article' ? docKey : null }).catch(() => null);
    if (undoId) setUndo({ undoId, text: t(scope === 'article' && encounters.length > here.length ? 'removed_from_article' : 'deleted', { word: word.surface }) });
    else setMessage(t('action_failed'));
  };
  const show = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => row.current && setPreview(row.current.getBoundingClientRect()), settings.hoverDelay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPreview(null), 200);
  };
  const keep = () => clearTimeout(timer.current);

  const inPage = main !== null && main.docKey === docKey;
  const definition = card.learningDefinition ?? card.sourceExplanation;
  const openQuestion = card.fromOtherContext || card.senseStatus === 'ambiguous';
  const other = openQuestion && card.translation ? otherMeaning(card.translation.text, card.options.map((o) => o.translation)) : null;
  return (
    <li ref={row} className="row" data-word={word.id}>
      <button
        type="button" className="row-main" onMouseEnter={show} onMouseLeave={hide} onFocus={(e) => e.target.matches(':focus-visible') && show()} onBlur={hide}
        onKeyDown={(e) => e.key === 'Escape' && setPreview(null)}
        onClick={() => (inPage ? void goTo(main) : setOpen(!open))}
      >
        <span className="source">
          <span className="word" lang={word.sourceLang}>{main?.surface ?? word.surface}</span>
          {main && <RestOfSentence enc={main} lang={word.sourceLang} fallback={scope === 'notebook' ? main.docTitle || main.host || t('other_device') : ''} />}
        </span>
        <span className="under">
          {card.translation ? <span className="translation" lang={word.targetLang}>{card.surfaceTranslation ? `${card.translation.text} · ${card.surfaceTranslation}` : card.translation.text}</span>
            : word.sourceLang !== word.targetLang && <span className="missing">{card.enrichment.state === 'sent' || card.enrichment.state === 'pending' ? t('loading') : t('no_translation')}</span>}
          {' '}
          {other ? <span className="other" lang={word.targetLang}>/ {other}</span>
            : openQuestion && <span className="other">{t(card.fromOtherContext ? 'not_confirmed' : 'ambiguous')}</span>}
        </span>
      </button>
      <button type="button" className="row-more" aria-expanded={open} aria-label={t('details_for', { word: word.surface })} onClick={() => setOpen(!open)}>
        <Icon name="down" />
      </button>
      {card.enrichment.error && <p className="warn">{t(`err_${card.enrichment.error}`)}</p>}
      {message && <p className="warn" role="alert">{message}</p>}
      {preview && !open && <CardPreview card={card} anchor={preview} settings={settings} t={t} onEnter={keep} onLeave={hide} />}
      {open && (
        <div className="details">
          <InlineCard card={card} settings={settings} t={t} act={act} />
          <section>
            <h3>{t('sources')}</h3>
            <ul className="sources">
              {encounters.map((enc) => (
                <li key={enc.id}>
                  <Sentence enc={enc} lang={word.sourceLang} fallback={t('sentence_not_stored')} />
                  <span className="origin">{enc.docTitle || enc.host || t('other_device')} · {t('selections', { n: enc.selectionCount })}{meaningOf(entry, enc) && ` · ${meaningOf(entry, enc)}`}</span>
                  {enc.docKey === docKey
                    ? <button type="button" className="link" onClick={() => void goTo(enc)}>{t('go_to_sentence')}</button>
                    : enc.docKey && <a href={enc.docKey} target="_blank" rel="noreferrer noopener">{t('open_source')}</a>}
                </li>
              ))}
            </ul>
          </section>
          {main && <MeaningEditor key={`${main.id}:${main.senseId}`} card={card} encounterId={main.id} definitionLang={definition?.lang ?? settings.activeLearning} t={t} act={act} />}
          <NoteEditor key={word.id} wordId={word.id} note={word.note} t={t} act={act} />
          <label className="check">
            <input type="checkbox" checked={word.difficult} onChange={(e) => void act(send({ type: 'update-word', wordId: word.id, difficult: e.target.checked }))} />
            {t('difficult')}
          </label>
          <div className="last">
            <p className="hint">
              {t(`status_${learningStatus(word.review)}`)} · {word.review.dueAt ? t('next_review', { date: new Date(word.review.dueAt).toLocaleString(settings.uiLang, { dateStyle: 'medium', timeStyle: 'short' }) }) : t('never_reviewed')}
            </p>
            <button type="button" className="secondary" onClick={() => void remove()}>{t('delete')}</button>
          </div>
        </div>
      )}
    </li>
  );
}

const meaningOf = (entry: NotebookEntry, enc: Encounter): string => entry.senses.find((s) => s.id === enc.senseId)?.translation ?? '';

/** What follows the word in its sentence, so the row reads on from the word. A closing word is quoted with what led to it. */
function RestOfSentence({ enc, lang, fallback }: { enc: Encounter; lang: string; fallback: string }) {
  if (!enc.sentence) return fallback && <span> · {fallback}</span>;
  const i = enc.sentence.indexOf(enc.surface);
  const rest = i < 0 ? '' : enc.sentence.slice(i + enc.surface.length);
  if (/\p{L}/u.test(rest)) return <span lang={lang}>{rest}</span>;
  return i > 0 && <span lang={lang}> {leadOf(enc.sentence.slice(0, i))} {enc.surface}{rest}</span>;
}

function Sentence({ enc, lang, fallback }: { enc: Encounter; lang: string; fallback: string }) {
  if (!enc.sentence) return <em>{fallback}</em>;
  const i = enc.sentence.indexOf(enc.surface);
  if (i < 0) return <span lang={lang}>{enc.sentence}</span>;
  return <span lang={lang}>{enc.sentence.slice(0, i)}<mark>{enc.surface}</mark>{enc.sentence.slice(i + enc.surface.length)}</span>;
}

type CardProps = Pick<Props, 'settings' | 't'> & { card: CardModel };

function CardPreview({ card, anchor, settings, t, onEnter, onLeave }: CardProps & { anchor: DOMRect; onEnter: () => void; onLeave: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.replaceChildren(renderCard(card, { fields: settings.cardFields, t, uiLang: settings.uiLang, actions: {} }));
    node.showPopover?.();
    const { height } = node.getBoundingClientRect();
    const fitsBelow = anchor.bottom + 4 + height <= innerHeight - 8;
    node.style.top = `${Math.max(8, fitsBelow ? anchor.bottom + 4 : anchor.top - height - 4)}px`;
  }, [card, anchor, settings, t]);
  return <div ref={ref} popover="manual" className="preview" role="tooltip" onMouseEnter={onEnter} onMouseLeave={onLeave} />;
}

function InlineCard({ card, settings, t, act }: CardProps & { act: (job: Promise<unknown>) => Promise<void> }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const id = card.encounterId;
    const liveSentence = card.example;
    ref.current!.replaceChildren(renderCard(card, {
      fields: settings.cardFields, t, uiLang: settings.uiLang, embedded: true,
      actions: id ? {
        choose: (choice) => void act(send({ type: 'choose', encounterId: id, ref: choice, liveSentence })),
        redirect: (direction: Direction) => void act(send({ type: 'redirect', encounterId: id, direction, liveSentence })),
        retry: () => void act(send({ type: 'retry', encounterId: id, liveSentence })),
        cancel: () => void act(send({ type: 'cancel', encounterId: id })),
      } : {},
    }));
  }, [card, settings, t, act]);
  return <div ref={ref} />;
}

type EditProps = Pick<Props, 't'> & { act: (job: Promise<unknown>) => Promise<void> };

function MeaningEditor({ card, encounterId, definitionLang, t, act }: EditProps & { card: CardModel; encounterId: string; definitionLang: string }) {
  const [translation, setTranslation] = useState(card.translation?.text ?? '');
  const [definition, setDefinition] = useState((card.learningDefinition ?? card.sourceExplanation)?.text ?? '');
  const submit = () => {
    const before = (card.learningDefinition ?? card.sourceExplanation)?.text ?? '';
    void act(send({
      type: 'edit-meaning', encounterId,
      ...(translation !== (card.translation?.text ?? '') && { translation }),
      ...(definition !== before && { definition: { lang: definitionLang, text: definition } }),
    }));
  };
  return (
    <details>
      <summary>{t('edit')}: {t('meaning')}<Icon name="down" /></summary>
      <form className="edit" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {card.sourceLang !== card.targetLang && (
          <label>{t('translation')}<input value={translation} lang={card.targetLang} maxLength={400} onChange={(e) => setTranslation(e.target.value)} /></label>
        )}
        <label>{t('definition')}<textarea value={definition} lang={definitionLang} maxLength={1000} rows={3} onChange={(e) => setDefinition(e.target.value)} /></label>
        <button type="submit" className="secondary">{t('save')}</button>
      </form>
    </details>
  );
}

function NoteEditor({ wordId, note, t, act }: EditProps & { wordId: string; note: string }) {
  const [value, setValue] = useState(note);
  const save = () => {
    if (value !== note) void act(send({ type: 'update-word', wordId, note: value }));
  };
  return (
    <label className="stack">{t('note')}
      <textarea value={value} rows={2} maxLength={20_000} placeholder={t('note_placeholder')} onChange={(e) => setValue(e.target.value)} onBlur={save} />
    </label>
  );
}
