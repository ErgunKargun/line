import { translator, type Translate } from '../core/i18n';
import type { ReaderSettings } from '../core/settings';
import { expandSpan, tokenize } from '../core/text';
import type { CardModel, Direction, SelectionInput } from '../core/types';
import type { ExtractReply, HelloReply, PageCommand, ScrollResult } from '../messages';
import { send } from '../send';
import type { CardActions } from '../ui/card';
import { AddButton } from './add-button';
import { blockOf, isExcluded, offsetOf, readBlock } from './dom-text';
import { addCardFont } from './font';
import { detectWithModel } from '../providers/chrome-ai';
import { extractArticle } from './extract';
import { Marks, type LiveMark } from './marks';
import { Popover } from './popover';
import { describe, MAX_WORDS, pickSelection, pickSpan, type Picked } from './selection';

interface Metric {
  name: 'feedback' | 'saved' | 'hover-card';
  ms: number;
}

const LEAVE_MS = 260;
const DETECT_MS = 40;

/** What the open card is about. */
interface Subject {
  card: CardModel | null;
  picked: Picked | null;
  selection: SelectionInput | null;
  range: Range;
  mode: 'click' | 'hover' | 'preview';
  message: string | null;
}

export class Reader {
  private settings!: ReaderSettings;
  private t: Translate = translator('tr');
  private docKey = '';
  private instance = crypto.randomUUID();
  private href = location.href;
  private readonly listeners = new AbortController();
  private readonly popover = new Popover(() => this.onClosed());
  private readonly add = new AddButton();
  private marks!: Marks;
  private removeFont = (): void => undefined;
  private readonly cards = new Map<string, CardModel>();
  /** Sentences of this visit, so a card can show them even when storing is off. Never persisted. */
  private readonly sentences = new Map<string, string>();
  /** Summary block ids and their live elements. */
  private readonly blocks = new Map<string, Element>();
  private subject: Subject | null = null;
  private ticket = 0;
  private hoverTimer = 0;
  private leaveTimer = 0;
  private hovered: string | null = null;
  private pointer = { x: -1, y: -1, frame: 0 };
  /** Text a double-click selected, so its own pointerup does not offer it as a phrase. */
  private doubleClicked = '';
  private noticeTimer = 0;
  private stopped = false;
  readonly metrics: Metric[] = [];

  async start(): Promise<void> {
    const hello = await this.hello();
    if (!hello) return this.stop();
    this.marks = new Marks(() => this.checkRoute());
    this.removeFont = addCardFont();
    this.apply(hello);
    this.listen();
  }

  private measure(name: Metric['name'], since: number): void {
    // After the next frame, so the figure includes style, layout and paint.
    requestAnimationFrame(() => setTimeout(() => {
      this.metrics.push({ name, ms: performance.now() - since });
      if (this.metrics.length > 500) this.metrics.shift();
    }));
  }

  private async ask<T>(message: Parameters<typeof send>[0]): Promise<T | null> {
    if (!chrome.runtime?.id) {
      this.stop();
      return null;
    }
    try {
      return await send<T>(message);
    } catch (error) {
      const text = error instanceof Error ? error.message : '';
      if (text === 'not_allowed' || /context invalidated/i.test(text)) this.stop();
      return null;
    }
  }

  private hello(): Promise<HelloReply | null> {
    return this.ask<HelloReply>({ type: 'hello', url: location.href, title: document.title.slice(0, 500), instance: this.instance });
  }

  private apply(hello: HelloReply): void {
    this.settings = hello.settings;
    this.t = translator(hello.settings.uiLang);
    this.docKey = hello.docKey;
    this.cards.clear();
    this.marks.fade = hello.settings.fadeLearned;
    this.marks.allowInlineCode = hello.settings.inlineCode;
    this.marks.setAll(hello.marks, hello.known);
  }

  private async refresh(): Promise<void> {
    const { instance } = this;
    const hello = await this.hello();
    if (hello && instance === this.instance && !this.stopped) this.apply(hello);
  }

  /** Single-page apps change the address without loading a document. */
  private checkRoute(): void {
    const strip = (href: string) => (/#!?\//.test(href) ? href : href.split('#')[0]!);
    if (strip(location.href) === strip(this.href) || this.stopped) return;
    this.href = location.href;
    this.instance = crypto.randomUUID();
    this.ticket++;
    this.docKey = '';
    this.sentences.clear();
    this.blocks.clear();
    this.popover.close();
    this.add.hide();
    const title = document.title;
    void this.refresh();
    // Routers often set the title a moment after the address.
    setTimeout(() => document.title !== title && void this.refresh(), 600);
  }

  // ---- events ------------------------------------------------------------------

  private listen(): void {
    // Lets the worker look for words from other devices while one article stays open.
    const pulse = setInterval(() => document.visibilityState === 'visible' && void this.ask({ type: 'still-reading' }), 5 * 60_000);
    this.listeners.signal.addEventListener('abort', () => clearInterval(pulse));
    const options = { signal: this.listeners.signal, passive: true, capture: true };
    const onTheme = () => this.marks.paint();
    document.addEventListener('dblclick', (e) => this.onDoubleClick(e), options);
    document.addEventListener('pointerdown', (e) => this.onPointerDown(e), options);
    document.addEventListener('pointerup', (e) => this.onSelectionEnd(e), options);
    document.addEventListener('keyup', (e) => e.shiftKey && this.onSelectionEnd(e), options);
    document.addEventListener('keydown', (e) => this.onKeyDown(e), options);
    document.addEventListener('mousemove', (e) => this.onMouseMove(e), options);
    document.documentElement.addEventListener('mouseleave', () => this.leave(), options);
    document.addEventListener('scroll', () => this.onViewport(), options);
    window.addEventListener('resize', () => this.onViewport(), options);
    window.visualViewport?.addEventListener('resize', () => this.onViewport(), options);
    window.addEventListener('popstate', () => this.checkRoute(), options);
    window.addEventListener('pageshow', (e) => e.persisted && void this.refresh(), options);
    (window as { navigation?: EventTarget }).navigation?.addEventListener('currententrychange', () => queueMicrotask(() => this.checkRoute()), options);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onTheme, options);
    const theme = new MutationObserver(onTheme);
    for (const node of [document.documentElement, document.body]) theme.observe(node, { attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'] });
    this.listeners.signal.addEventListener('abort', () => theme.disconnect());
  }

  private own(event: Event): boolean {
    return this.popover.contains(event) || this.add.contains(event);
  }

  private onDoubleClick(event: MouseEvent): void {
    if (!event.isTrusted || event.button !== 0 || this.own(event) || !this.docKey) return;
    const { action, modifier } = this.settings.trigger;
    if (modifier !== 'none' && !(modifier === 'ctrl' ? event.ctrlKey || event.metaKey : event[`${modifier}Key`])) return;
    const target = event.composedPath()[0];
    if (!(target instanceof Element) || isExcluded(target, this.settings.inlineCode)) return;
    const picked = pickSelection(this.settings.inlineCode);
    if (!picked) return;
    this.doubleClicked = String(getSelection());
    this.add.hide();
    void this.capture(picked, { save: action === 'save', since: event.timeStamp });
  }

  private onPointerDown(event: Event): void {
    if (!event.isTrusted || this.own(event)) return;
    this.add.hide();
    this.doubleClicked = '';
    if (this.popover.open && !this.popover.pinned) this.popover.close();
  }

  private onSelectionEnd(event: Event): void {
    if (!event.isTrusted || this.own(event) || !this.docKey) return;
    // The browser settles the selection after the event; a double-click must also have had its turn.
    setTimeout(() => {
      if (this.stopped || (this.doubleClicked && String(getSelection()) === this.doubleClicked)) return;
      const picked = pickSelection(this.settings.inlineCode);
      if (!picked || picked.count < 2 || picked.count > MAX_WORDS) return this.add.hide();
      const rects = picked.range.getClientRects();
      const rect = rects[rects.length - 1];
      if (!rect) return;
      const phrase = picked.range.toString().replace(/\s+/g, ' ');
      this.add.show(this.t('add_phrase'), this.t('add_phrase_named', { phrase }), this.settings.theme, rect, () =>
        void this.capture(picked, { save: true, since: performance.now() }));
    }, 10);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !event.isTrusted) return;
    this.add.hide();
    this.popover.close();
  }

  private onViewport(): void {
    this.add.hide();
    this.popover.follow();
  }

  // ---- hover ---------------------------------------------------------------------

  private onMouseMove(event: MouseEvent): void {
    if (!event.isTrusted) return;
    if (this.own(event)) {
      clearTimeout(this.leaveTimer);
      this.leaveTimer = 0;
      return;
    }
    this.pointer.x = event.clientX;
    this.pointer.y = event.clientY;
    if (this.pointer.frame || event.buttons) return;
    this.pointer.frame = requestAnimationFrame(() => {
      this.pointer.frame = 0;
      this.hoverAt(this.pointer.x, this.pointer.y);
    });
  }

  private hoverAt(x: number, y: number): void {
    if (this.stopped) return;
    const mark = this.marks.at(x, y);
    const word = !mark && this.settings.previewUnsaved ? this.wordAt(x, y) : null;
    const id = mark ? (mark.encounterId ?? `${mark.wordId}@${mark.range.startOffset}`) : word ? `?${word.span.start}:${word.range.toString()}` : null;
    if (id === this.hovered) {
      if (id) this.stay();
      return;
    }
    clearTimeout(this.hoverTimer);
    this.hovered = id;
    if (!id) return this.leave();
    if (this.popover.open && (this.popover.pinned || this.popover.focused)) return;
    const shown = this.subject;
    if (mark && this.popover.open && shown?.card?.encounterId && shown.card.encounterId === mark.encounterId) return this.stay();
    const since = performance.now() + this.settings.hoverDelay;
    this.hoverTimer = window.setTimeout(() => (mark ? void this.openMark(mark, false, since) : word && void this.previewWord(word)), this.settings.hoverDelay);
  }

  private wordAt(x: number, y: number): Picked | null {
    const caret = document.caretPositionFromPoint(x, y);
    if (!(caret?.offsetNode instanceof Text) || isExcluded(caret.offsetNode.parentElement, this.settings.inlineCode)) return null;
    const source = readBlock(blockOf(caret.offsetNode));
    const at = offsetOf(source, caret.offsetNode, caret.offset);
    const token = at === null ? undefined : tokenize(source.text).find((t) => t.start <= at && t.end >= at);
    const picked = token ? pickSpan(source, token, this.settings.inlineCode) : null;
    const inside = picked && [...picked.range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
    return inside ? picked : null;
  }

  private stay(): void {
    clearTimeout(this.leaveTimer);
    this.leaveTimer = 0;
  }

  private leave(): void {
    clearTimeout(this.hoverTimer);
    if (this.leaveTimer || !this.popover.open || this.subject?.mode === 'click') return;
    this.leaveTimer = window.setTimeout(() => {
      this.leaveTimer = 0;
      if (!this.popover.pinned && !this.popover.focused && this.subject?.mode !== 'click') this.popover.close();
    }, LEAVE_MS);
  }

  private async openMark(mark: LiveMark, focus: boolean, since = performance.now()): Promise<void> {
    const ticket = ++this.ticket;
    const key = mark.encounterId ?? mark.wordId;
    const card = this.cards.get(key) ?? (await this.ask<CardModel>({ type: 'card', encounterId: mark.encounterId, wordId: mark.wordId }));
    if (!card || ticket !== this.ticket) return;
    this.cards.set(key, card);
    this.present({ card, picked: null, selection: null, range: mark.range, mode: focus ? 'click' : 'hover', message: null }, focus);
    this.measure('hover-card', since);
  }

  private async previewWord(picked: Picked): Promise<void> {
    const ticket = ++this.ticket;
    const selection = describe(picked, null);
    const card = await this.ask<CardModel>({ type: 'preview', selection });
    if (!card || ticket !== this.ticket || !(card.translation || card.learningDefinition)) return;
    this.present({ card, picked, selection, range: picked.range, mode: 'preview', message: null });
  }

  // ---- capture --------------------------------------------------------------------

  /** On-device language guess; a slow detector is ignored rather than waited for. */
  private async detect(text: string | null): Promise<string | null> {
    if (!text) return null;
    const run = async () => {
      const local = await detectWithModel(text);
      if (local) return local;
      const result = await chrome.i18n.detectLanguage(text);
      const top = result.languages[0];
      return result.isReliable && top ? top.language : null;
    };
    return Promise.race([run().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), DETECT_MS))]);
  }

  private async capture(picked: Picked, o: { save: boolean; since: number; replaces?: string; direction?: Direction; focus?: boolean }): Promise<void> {
    const ticket = ++this.ticket;
    const { instance } = this;
    const selection: SelectionInput = { ...describe(picked, null), ...(o.direction && { direction: o.direction }) };
    // First visual answer comes before any message is sent.
    this.present({ card: null, picked, selection, range: picked.range, mode: 'click', message: null });
    this.measure('feedback', o.since);
    selection.detectedLang = await this.detect(selection.sentence);
    const card = await this.ask<CardModel>(o.save ? { type: 'save', selection, ...(o.replaces && { replaces: o.replaces }) } : { type: 'preview', selection });
    if (card?.encounterId && instance === this.instance && !this.stopped) {
      if (selection.sentence) this.sentences.set(card.encounterId, selection.sentence);
      if (picked.range.startContainer.isConnected) this.marks.attach(card.encounterId, card.wordId!, picked.range, 0);
      this.cards.set(card.encounterId, card);
    }
    if (ticket !== this.ticket || this.stopped) return;
    if (!card) return this.notice(this.t('save_failed'), picked.range, 6000);
    this.present({ card, picked, selection, range: picked.range, mode: 'click', message: null }, o.focus);
    this.measure('saved', o.since);
  }

  // ---- card -----------------------------------------------------------------------

  private present(subject: Subject, focus = false): void {
    clearTimeout(this.noticeTimer);
    this.stay();
    this.subject = subject;
    const { card, range } = subject;
    const word = card?.surface ?? subject.selection?.surface ?? '';
    this.marks.open(range);
    this.popover.show(card, {
      fields: this.settings.cardFields, t: this.t, uiLang: this.settings.uiLang, theme: this.settings.theme, tint: this.marks.tint, pinned: this.popover.pinned,
      message: subject.message, label: card ? this.t('card_label', { word }) : word, loading: this.t('loading'), actions: this.actions(subject),
    }, () => anchorRect(range), focus);
  }

  private notice(text: string, range: Range | null, ms = 1800): void {
    const at = range ?? document.createRange();
    this.ticket++;
    this.subject = null;
    this.marks.open(range);
    this.popover.show(null, {
      fields: [], t: this.t, uiLang: this.settings.uiLang, theme: this.settings.theme, tint: this.marks.tint, label: 'Satır', loading: text, actions: {},
    }, () => (range ? anchorRect(at) : new DOMRect(innerWidth - 360, 8, 1, 1)));
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => this.popover.close(), ms);
  }

  private actions(subject: Subject): CardActions {
    const { card, picked } = subject;
    if (!card) return {};
    const id = card.encounterId;
    const live = (id && this.sentences.get(id)) || null;
    const replaceWith = async (request: Promise<CardModel | null>) => {
      const ticket = ++this.ticket;
      const next = await request;
      if (ticket !== this.ticket) return;
      if (!next) return this.present({ ...subject, message: this.t('action_failed') });
      if (next.encounterId) {
        this.cards.set(next.encounterId, next);
        if (live) this.sentences.set(next.encounterId, live);
        if (subject.range.startContainer.isConnected) this.marks.attach(next.encounterId, next.wordId!, subject.range, 0);
      }
      this.present({ ...subject, card: next, message: null, mode: 'click' });
    };
    const reselect = (span: Picked['span']) => {
      const next = picked && pickSpan(picked.source, span, this.settings.inlineCode);
      if (next && next.count <= MAX_WORDS) void this.capture(next, { save: card.saved, since: performance.now(), ...(id && { replaces: id }) });
    };
    return {
      togglePin: () => {
        this.popover.pinned = !this.popover.pinned;
        this.present({ ...subject, mode: 'click' });
      },
      ...(!card.saved && picked && { save: () => void this.capture(picked, { save: true, since: performance.now(), direction: { sourceLang: card.sourceLang, targetLang: card.targetLang } }) }),
      ...(!card.saved && picked && { redirect: (direction: Direction) => void this.capture(picked, { save: false, since: performance.now(), direction }) }),
      ...(picked && subject.mode === 'click' && {
        extend: (side: 'left' | 'right') => {
          const span = expandSpan(picked.source.text, picked.span, side);
          if (span) reselect(span);
        },
        usePhrase: (phrase: string) => {
          const text = picked.source.text;
          for (let i = text.indexOf(phrase); i !== -1; i = text.indexOf(phrase, i + 1)) {
            if (i <= picked.span.start && i + phrase.length >= picked.span.end) return reselect({ start: i, end: i + phrase.length });
          }
        },
      }),
      ...(id && {
        undo: () => void (async () => {
          const result = await this.ask<{ removed: boolean }>({ type: 'undo-capture', encounterId: id });
          if (result) this.notice(this.t('undone'), subject.range);
        })(),
        choose: (ref: string) => void replaceWith(this.ask<CardModel>({ type: 'choose', encounterId: id, ref, liveSentence: live })),
        redirect: (direction: Direction) => void replaceWith(this.ask<CardModel>({ type: 'redirect', encounterId: id, direction, liveSentence: live })),
        setTranslation: (translation: string) => void replaceWith(this.ask<CardModel>({ type: 'edit-meaning', encounterId: id, translation })),
        retry: () => void replaceWith(this.ask<CardModel>({ type: 'retry', encounterId: id, liveSentence: live })),
        cancel: () => void this.ask({ type: 'cancel', encounterId: id }),
        openPanel: () => void this.ask<boolean>({ type: 'open-panel' }).then((opened) => {
          if (!opened && this.subject === subject) this.present({ ...subject, message: this.t('open_panel_failed') });
        }),
      }),
    };
  }

  private onClosed(): void {
    clearTimeout(this.noticeTimer);
    this.stay();
    this.marks.open(null);
    this.subject = null;
    this.hovered = null;
    this.ticket++;
  }

  // ---- commands from the background -------------------------------------------------

  handle(command: PageCommand): unknown {
    // Still introducing itself: only a stop matters, and fresh settings are on their way anyway.
    if (!this.marks && command.type !== 'stop') return command.type === 'settings';
    switch (command.type) {
      case 'stop':
        this.stop();
        return true;
      case 'settings':
        void this.refresh();
        return true;
      case 'word-changed': {
        if (command.docKey !== this.docKey) return false;
        this.cards.delete(command.wordId);
        for (const [key, card] of this.cards) if (card.wordId === command.wordId) this.cards.delete(key);
        this.marks.updateWord(command.wordId, command.known, command.marks, this.settings.highlightKnown);
        for (const card of command.cards) if (card.encounterId) this.cards.set(card.encounterId, card);
        const shown = this.subject;
        if (shown?.card?.wordId !== command.wordId || !this.popover.open) return true;
        if (!command.known) this.popover.close();
        else {
          const next = command.cards.find((c) => c.encounterId === shown.card!.encounterId);
          // Do not pull a half-typed translation from under the user.
          if (next && !this.popover.focused) this.present({ ...shown, card: { ...next, example: next.example ?? shown.card.example } });
        }
        return true;
      }
      case 'add-selection': {
        const picked = pickSelection(this.settings.inlineCode);
        this.add.hide();
        if (!picked || picked.count > MAX_WORDS) this.notice(this.t('select_first'), null, 4000);
        else void this.capture(picked, { save: true, since: performance.now(), focus: true });
        return true;
      }
      case 'next-mark': {
        const mark = this.marks.next(this.subject?.range ?? null);
        if (!mark) this.notice(this.t('no_marks'), null, 3000);
        else {
          this.marks.flash(mark.range);
          void this.openMark(mark, true);
        }
        return true;
      }
      case 'scroll-to':
        return this.scrollTo(command.encounterId);
      case 'scroll-to-block':
        return this.scrollToBlock(command.blockId);
      case 'extract': {
        const { elements, ...reply } = extractArticle(command.scope);
        for (const [id, element] of elements) this.blocks.set(id, element);
        return reply satisfies ExtractReply;
      }
    }
  }

  private async scrollTo(encounterId: string): Promise<ScrollResult> {
    const located = await this.marks.find(encounterId);
    if (located.status !== 'found') return located.status;
    this.reveal(located.range);
    return 'found';
  }

  private scrollToBlock(id: string): ScrollResult {
    let element = this.blocks.get(id);
    // Ids come from the text, so a re-rendered page can be matched again.
    if (!element?.isConnected) element = extractArticle('article').elements.get(id);
    if (!element) return 'missing';
    const range = document.createRange();
    range.selectNodeContents(element);
    this.reveal(range);
    return 'found';
  }

  private reveal(range: Range): void {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    (range.startContainer instanceof Element ? range.startContainer : blockOf(range.startContainer)).scrollIntoView({ block: 'center', behavior: calm ? 'instant' : 'smooth' });
    this.marks.flash(range);
  }

  stats(): Record<string, unknown> {
    return { ...this.marks.stats(), cards: this.cards.size, open: this.popover.open, pinned: this.popover.pinned };
  }

  get cardHost(): HTMLElement {
    return this.popover.host;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.ticket++;
    this.listeners.abort();
    clearTimeout(this.hoverTimer);
    clearTimeout(this.leaveTimer);
    cancelAnimationFrame(this.pointer.frame);
    this.popover.close();
    this.add.hide();
    this.marks?.stop();
    this.removeFont();
    this.cards.clear();
    this.sentences.clear();
    this.blocks.clear();
  }

  get active(): boolean {
    return !this.stopped;
  }
}

function anchorRect(range: Range): DOMRect | null {
  if (!range.startContainer.isConnected) return null;
  return range.getClientRects()[0] ?? null;
}
