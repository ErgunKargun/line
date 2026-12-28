import type { Translate, UiLang } from '../core/i18n';
import type { CardField } from '../core/settings';
import type { CardModel, Definition, Direction, FieldSource } from '../core/types';
import { languageName, LANGUAGES } from '../core/languages';
import { icon, type IconName } from './icons';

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
  /** Inside an opened row, which already shows the word and its meaning. */
  embedded?: boolean;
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

/** Icon-only button; the name is its label and its tooltip. */
function iconButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  const node = button('', onClick, 'square', label);
  node.append(icon(name));
  return node;
}

/** The single card used by the page popover and the side panel. Text only, never HTML. */
export function renderCard(card: CardModel, o: CardOptions): HTMLElement {
  const { t, actions } = o;
  const visible = o.fields.filter((f) => f.visible).map((f) => f.id);
  const inHead = visible[0] === 'partOfSpeech';
  const root = el('div', o.embedded ? 'card embedded' : 'card');

  const word = el('strong', '', card.surface);
  word.lang = card.sourceLang;
  const about = [inHead ? card.partOfSpeech : null, card.domain].filter(Boolean).join(' · ');
  const head = el('p', 'head', !o.embedded && word, !o.embedded && ' ', about);
  if (!o.embedded || about) root.append(head);

  const list = fieldList(card, o, visible, inHead);
  if (list.childElementCount) root.append(list);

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
    root.append(button(t('phrase_suggestion', { phrase }), () => actions.usePhrase!(phrase), 'link phrase'));
  }

  // An open question shows the other meanings at once; a settled one keeps them behind the button.
  const settled = !card.fromOtherContext && (card.senseStatus === 'matched' || card.senseStatus === 'chosen');
  const options = optionChips(card, o);
  if (options && !settled) root.append(options);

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

  const parts: HTMLElement[] = [];
  const fold = Boolean(o.embedded);
  if (options && settled) parts.push(part(t('other_meanings'), options));
  if (card.moreDefinitions.length) parts.push(part(t('more_definitions', { n: card.moreDefinitions.length }), definitionList(card.moreDefinitions), fold));
  if (actions.extend) parts.push(part(t('extend'), extendButtons(o)));
  if (actions.redirect) parts.push(part(`${t('direction')} (${code(card.sourceLang)} → ${code(card.targetLang)})`, directionPicker(card, o), fold));

  const origin = [
    ...new Set([card.translation?.source, card.learningDefinition?.source, card.contextNote?.source].filter((s): s is FieldSource => Boolean(s)).map((s) => t(`source_${s}`))),
    card.selectionCount > 1 ? t('selections', { n: card.selectionCount }) : '',
  ].filter(Boolean).join(' · ');
  if (o.embedded) {
    if (origin) status(origin);
    root.append(...parts);
    return root;
  }

  const state = card.saved ? (card.encounterId ? t('saved') : '') : t('not_saved');
  const foot = el('div', 'foot', el('div', 'state', state && el('span', '', card.saved && icon('check'), state), origin));
  if (!card.saved && actions.save) foot.append(button(t('save'), actions.save, 'primary'));
  if (card.encounterId && actions.undo) foot.append(button(t('undo'), actions.undo));
  if (actions.openPanel) foot.append(iconButton('panel', t('open_panel'), actions.openPanel));
  if (actions.togglePin) {
    const pin = iconButton('pin', t(o.pinned ? 'unpin' : 'pin'), actions.togglePin);
    pin.setAttribute('aria-pressed', String(Boolean(o.pinned)));
    foot.append(pin);
  }
  root.append(foot);
  if (parts.length) {
    const drawer = el('div', 'drawer', ...parts);
    drawer.hidden = true;
    const more = iconButton('down', t('more_options'), () => {
      drawer.hidden = !drawer.hidden;
      more.setAttribute('aria-expanded', String(!drawer.hidden));
      const view = root.parentElement;
      if (drawer.hidden || !view) return;
      // Where the card cannot grow, show the first opened part. Scrolling further would cut the meaning in half.
      const hiddenBelow = parts[0]!.getBoundingClientRect().bottom - view.getBoundingClientRect().bottom;
      const room = foot.getBoundingClientRect().top - head.getBoundingClientRect().bottom;
      view.scrollTop += Math.max(0, Math.min(hiddenBelow, room));
    });
    more.setAttribute('aria-expanded', 'false');
    foot.append(more);
    root.append(drawer);
  }
  return root;
}

const code = (lang: string): string => lang.toUpperCase();

/** Fields in the reader's order. The meaning is set apart by colour, so most labels are for screen readers only. */
function fieldList(card: CardModel, o: CardOptions, visible: readonly CardField[], posInHead: boolean): HTMLElement {
  const { t } = o;
  const list = el('dl');
  const row = (label: string, text: string, lang: string | null, className = '') => {
    const dd = el('dd', '', text);
    if (lang) dd.lang = lang;
    list.append(el('div', className, el('dt', '', label), dd));
  };
  const inflected = Boolean(card.surfaceTranslation) && card.lemma.toLocaleLowerCase(card.sourceLang) !== card.surface.toLocaleLowerCase(card.sourceLang);
  const show: Record<CardField, () => void> = {
    partOfSpeech: () => {
      if (!posInHead && card.partOfSpeech) row(t('field_partOfSpeech'), card.partOfSpeech, 'en', 'side');
    },
    translation: () => {
      if (card.sourceLang === card.targetLang) return;
      if (card.translation) {
        if (inflected) row(code(card.targetLang), `${card.lemma} → ${card.translation.text} · ${card.surfaceTranslation}`, card.targetLang, 'translation');
        else if (!o.embedded) row(code(card.targetLang), card.translation.text, card.targetLang, 'translation');
      } else if (card.enrichment.state !== 'sent') row(code(card.targetLang), t('no_translation'), null, 'status');
    },
    learningDefinition: () => {
      const d = card.learningDefinition;
      const same = d?.lang === card.targetLang && card.sourceLang !== card.targetLang;
      if (d) row(same ? t('definition_in', { lang: code(d.lang) }) : code(d.lang), d.text, d.lang);
      else if (card.saved && card.enrichment.state !== 'sent') row(t('definition'), t('no_definition'), null, 'status');
    },
    sourceExplanation: () => {
      if (card.sourceExplanation) row(code(card.sourceExplanation.lang), card.sourceExplanation.text, card.sourceExplanation.lang);
    },
    contextNote: () => {
      if (card.contextNote) row(t('in_this_sentence'), card.contextNote.text, null, 'side');
    },
    example: () => {
      if (card.example) row(t('example'), card.example, card.sourceLang, 'side');
    },
  };
  for (const field of visible) show[field]();
  return list;
}

const part = (title: string, content: HTMLElement, fold = false): HTMLElement =>
  fold ? el('details', 'part', el('summary', '', title, icon('down')), content) : el('section', 'part', el('h3', '', title), content);

const definitionList = (definitions: readonly Definition[]): HTMLElement => el('ul', '', ...definitions.map((d) => {
  const li = el('li', '', d.text);
  li.lang = d.lang;
  return li;
}));

/** A definition used as a cue is too long for the card; there it becomes the tooltip. */
const SHORT_CUE = 24;

/** The meanings this one can be changed to. */
function optionChips(card: CardModel, { t, actions, embedded }: CardOptions): HTMLElement | null {
  if (!card.options.length || !actions.choose || !card.encounterId) return null;
  const list = el('div', 'options');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', t('other_meanings'));
  for (const option of card.options.slice(0, 5)) {
    const fits = embedded || option.cue.length <= SHORT_CUE;
    const cue = [fits && option.cue, option.origin === 'notebook' && t('origin_notebook')].filter(Boolean).join(' · ');
    const b = button('', () => actions.choose!(option.ref));
    b.append(el('span', '', option.translation), cue && el('small', '', cue));
    if (!fits) b.title = option.cue;
    list.append(b);
  }
  return list;
}

function extendButtons({ t, actions }: CardOptions): HTMLElement {
  const left = button(t('extend_left'), () => actions.extend!('left'));
  left.prepend(icon('left'));
  const right = button(t('extend_right'), () => actions.extend!('right'));
  right.append(icon('right'));
  return el('div', 'extend', left, right);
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
  const form = el('form', '', from, icon('right'), to, button(t('direction_apply'), () => o.actions.redirect!({ sourceLang: from.value, targetLang: to.value })));
  form.addEventListener('submit', (event) => event.preventDefault());
  form.setAttribute('aria-label', t('direction'));
  const { flipped } = card;
  if (!flipped) return form;
  const fix = button(t('fix_direction', { from: code(flipped.sourceLang), to: code(flipped.targetLang) }), () => o.actions.redirect!(flipped), 'link');
  return el('div', '', fix, form);
}
