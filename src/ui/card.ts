import type { Translate, UiLang } from '../core/i18n';
import type { CardField } from '../core/settings';
import type { CardModel, Direction, FieldSource } from '../core/types';
import { languageName, LANGUAGES } from '../core/languages';

export interface CardActions {
  save?: () => void;
  undo?: () => void;
  choose?: (ref: string) => void;
  redirect?: (direction: Direction) => void;
  setTranslation?: (text: string) => void;
  retry?: () => void;
  cancel?: () => void;
  openPanel?: () => void;
  togglePin?: () => void;
  usePhrase?: (phrase: string) => void;
  extend?: (side: 'left' | 'right') => void;
}

export interface CardOptions {
  fields: ReadonlyArray<{ id: CardField; visible: boolean }>;
  t: Translate;
  uiLang: UiLang;
  pinned?: boolean;
  message?: string | null;
  actions: CardActions;
}

type Child = Node | string | null | false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((c): c is Node | string => Boolean(c)));
  return node;
}

function button(label: string, onClick: () => void, className = '', name?: string): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  if (name) {
    node.setAttribute('aria-label', name);
    node.title = name;
  }
  node.addEventListener('click', (event) => {
    if (event.isTrusted) onClick();
  });
  return node;
}

/** The single card used by the page popover and the side panel. Text only, never HTML. */
export function renderCard(card: CardModel, o: CardOptions): HTMLElement {
  const { t, actions } = o;
  const visible = o.fields.filter((f) => f.visible).map((f) => f.id);
  const inHead = visible[0] === 'partOfSpeech';
  const code = (lang: string) => lang.toUpperCase();
  const root = el('div', 'card');

  const head = el('p', 'head');
  const word = el('strong', '', card.surface);
  word.lang = card.sourceLang;
  head.append(word);
  if (inHead && card.partOfSpeech) head.append(' · ', card.partOfSpeech);
  if (card.domain) head.append(' · ', card.domain);
  root.append(head);

  const list = el('dl');
  const row = (label: string, value: HTMLElement, lang: string | null, wide = false) => {
    if (lang) value.lang = lang;
    const dt = el('dt', wide ? 'wide' : '', label);
    if (wide) value.classList.add('wide');
    list.append(dt, value);
  };
  const defines: Partial<Record<CardField, () => void>> = {
    partOfSpeech: () => {
      if (!inHead && card.partOfSpeech) row(t('field_partOfSpeech'), el('dd', '', card.partOfSpeech), 'en');
    },
    translation: () => {
      if (card.sourceLang === card.targetLang) return;
      const dd = el('dd', 'translation');
      if (card.translation) {
        const inflected = card.lemma.toLocaleLowerCase(card.sourceLang) !== card.surface.toLocaleLowerCase(card.sourceLang);
        dd.append(card.surfaceTranslation && inflected ? `${card.lemma} → ${card.translation.text} · ${card.surfaceTranslation}` : card.translation.text);
        row(code(card.targetLang), dd, card.targetLang);
      } else if (card.enrichment.state !== 'sent') {
        dd.className = 'source';
        dd.append(t('no_translation'));
        row(code(card.targetLang), dd, null);
      }
    },
    learningDefinition: () => {
      const d = card.learningDefinition;
      const same = d?.lang === card.targetLang && card.sourceLang !== card.targetLang;
      if (d) row(same ? t('definition_in', { lang: code(d.lang) }) : code(d.lang), el('dd', '', d.text), d.lang);
      else if (card.saved && card.enrichment.state !== 'sent') row(t('definition'), el('dd', 'source', t('no_definition')), null);
    },
    sourceExplanation: () => {
      if (card.sourceExplanation) row(code(card.sourceExplanation.lang), el('dd', '', card.sourceExplanation.text), card.sourceExplanation.lang);
    },
    contextNote: () => {
      if (card.contextNote) row(t('in_this_sentence'), el('dd', '', card.contextNote.text), null, true);
    },
    example: () => {
      if (card.example) row(t('example'), el('dd', '', card.example), card.sourceLang, true);
    },
  };
  for (const field of visible) defines[field]?.();
  root.append(list);

  if (card.moreDefinitions.length) {
    const more = el('details', '', el('summary', '', t('more_definitions', { n: card.moreDefinitions.length })));
    more.append(el('ul', '', ...card.moreDefinitions.map((d) => {
      const li = el('li', '', d.text);
      li.lang = d.lang;
      return li;
    })));
    root.append(more);
  }

  const status = (text: string, warn = false): HTMLElement => {
    const p = el('p', warn ? 'status warn' : 'status', text);
    root.append(p);
    return p;
  };
  if (card.fromOtherContext) status(t('from_notebook'));
  else if (card.senseStatus === 'ambiguous') status(t('ambiguous'));
  else if (card.senseStatus === 'general' && card.saved) status(t('not_confirmed'));

  if (card.enrichment.state === 'sent') {
    const p = status(t('asking_online'));
    p.setAttribute('role', 'status');
    if (actions.cancel) p.append(' ', button(t('cancel'), actions.cancel, 'link'));
  } else if (card.enrichment.error) {
    const p = status(t(`err_${card.enrichment.error}`), true);
    if (actions.retry && card.encounterId) p.append(' ', button(t('retry'), actions.retry, 'link'));
  }

  if (card.suggestedPhrase && actions.usePhrase) {
    const phrase = card.suggestedPhrase;
    root.append(button(t('phrase_suggestion', { phrase }), () => actions.usePhrase!(phrase), 'link'));
  }

  if (card.options.length && actions.choose && card.encounterId) {
    const list = el('div', 'options');
    for (const option of card.options.slice(0, 5)) {
      const cue = [option.cue, option.origin === 'notebook' ? t('origin_notebook') : ''].filter(Boolean).join(' · ');
      const b = button('', () => actions.choose!(option.ref));
      b.append(option.translation, cue ? el('small', '', ` — ${cue}`) : '');
      list.append(b);
    }
    // Settled meanings keep the alternatives folded away; open questions show them at once.
    const settled = !card.fromOtherContext && (card.senseStatus === 'matched' || card.senseStatus === 'chosen');
    const box = el('details', '', el('summary', '', t('other_meanings')), list);
    box.open = !settled;
    root.append(box);
  }

  if (!card.translation && card.encounterId && actions.setTranslation && card.sourceLang !== card.targetLang && card.enrichment.state !== 'sent') {
    const input = el('input');
    input.placeholder = t('translation_placeholder');
    input.setAttribute('aria-label', t('write_translation'));
    input.lang = card.targetLang;
    input.maxLength = 400;
    const form = el('form', '', input, button(t('save'), () => input.value.trim() && actions.setTranslation!(input.value)));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (event.isTrusted && input.value.trim()) actions.setTranslation!(input.value);
    });
    root.append(form);
  }

  if (o.message) {
    const p = status(o.message);
    p.setAttribute('role', 'status');
  }

  const sources = [...new Set([card.translation?.source, card.learningDefinition?.source, card.contextNote?.source].filter((s): s is FieldSource => Boolean(s)))];
  const state = [
    ...sources.map((s) => t(`source_${s}`)),
    card.saved ? (card.encounterId ? t('saved') : '') : t('not_saved'),
    card.selectionCount > 1 ? t('selections', { n: card.selectionCount }) : '',
  ].filter(Boolean);
  const foot = el('div', 'foot', el('span', 'grow', state.join(' · ')));
  if (actions.redirect && card.flipped) {
    const flipped = card.flipped;
    foot.append(button(t('fix_direction', { from: code(flipped.sourceLang), to: code(flipped.targetLang) }), () => actions.redirect!(flipped), 'link'));
  }
  root.append(foot);

  const bar = el('div', 'bar');
  if (!card.saved && actions.save) bar.append(button(t('save'), actions.save, 'primary'));
  if (card.encounterId && actions.undo) bar.append(button(t('undo'), actions.undo));
  if (actions.openPanel) bar.append(button(t('open_panel'), actions.openPanel));
  if (actions.togglePin) {
    const pin = button(t(o.pinned ? 'unpin' : 'pin'), actions.togglePin);
    pin.setAttribute('aria-pressed', String(Boolean(o.pinned)));
    bar.append(pin);
  }
  if (bar.childElementCount) root.append(bar);
  if (actions.extend || actions.redirect) {
    const more = el('details', '', el('summary', '', `${t('adjust')} (${code(card.sourceLang)} → ${code(card.targetLang)})`));
    if (actions.extend) more.append(el('div', 'bar', button(`← ${t('extend_left')}`, () => actions.extend!('left')), button(`${t('extend_right')} →`, () => actions.extend!('right'))));
    if (actions.redirect) more.append(directionPicker(card, o));
    root.append(more);
  }
  return root;
}

function directionPicker(card: CardModel, o: CardOptions): HTMLElement {
  const { t } = o;
  const select = (value: string, label: string) => {
    const node = el('select');
    node.setAttribute('aria-label', label);
    const codes = LANGUAGES.map((l) => l.code);
    if (!codes.includes(value)) codes.unshift(value);
    for (const c of codes) node.add(new Option(languageName(c, o.uiLang), c, c === value, c === value));
    return node;
  };
  const from = select(card.sourceLang, t('source_language'));
  const to = select(card.targetLang, t('target_language'));
  const form = el('form', '', from, '→', to, button(t('direction_apply'), () => o.actions.redirect!({ sourceLang: from.value, targetLang: to.value })));
  form.addEventListener('submit', (event) => event.preventDefault());
  form.setAttribute('aria-label', t('direction'));
  return form;
}
