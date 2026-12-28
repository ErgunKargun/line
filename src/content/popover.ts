import type { CardOptions } from '../ui/card';
import { renderCard } from '../ui/card';
import { cardCss } from '../ui/card.css';
import { themeCss } from '../ui/tokens';
import type { CardModel } from '../core/types';

const GAP = 8;
const EDGE = 8;
/** The card starts a little before its word, so the word's tint runs into the card and not into its corner. */
const INDENT = 12;
/** Below this height a card is no use; with less room than that it may cover its word. */
const ENOUGH = 180;

/** Non-modal card in the browser's top layer, isolated in a closed shadow root. */
export class Popover {
  readonly host = document.createElement('satir-card');
  private readonly root: ShadowRoot;
  private readonly box = document.createElement('div');
  /** Joins the word's tint to the card across the gap. */
  private readonly bridge = document.createElement('div');
  private readonly resized = new ResizeObserver(() => this.place());
  private anchor: (() => DOMRect | null) | null = null;
  private returnFocus: HTMLElement | null = null;
  private frame = 0;
  /** Height as first shown. It picks the side, so opening more options cannot move the card over its word. */
  private height = 0;
  pinned = false;

  constructor(private readonly onClosed: () => void) {
    this.root = this.host.attachShadow({ mode: 'closed' });
    const style = new CSSStyleSheet();
    style.replaceSync(`${themeCss(':host')}
:host{all:initial;position:fixed!important;inset:auto!important;left:0!important;top:0!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:visible!important;z-index:2147483647!important;transform:translate(var(--x,0),var(--y,0))!important;display:block!important;width:max-content!important;max-width:min(348px,calc(100vw - 16px))!important}
:host(:not(:popover-open)){display:none!important}
.box{box-sizing:border-box;max-height:min(var(--room),70vh,520px);overflow:auto;overscroll-behavior:contain;background:var(--paper);border:1px solid var(--rule);border-radius:4px 14px 14px;box-shadow:var(--shadow);outline-offset:-2px;scrollbar-width:thin;scrollbar-color:var(--muted) transparent}
.box .head{position:sticky;top:0;z-index:2;margin:-14px -16px 0;padding:14px 16px 2px;background:var(--paper);border-radius:inherit}
.bridge{position:absolute;bottom:calc(100% - 1px);left:var(--at);width:var(--wide);height:${GAP + 1}px;background:var(--tint)}
:host([data-side=above]) .box{border-radius:14px 14px 14px 4px}
:host([data-side=above]) .bridge{bottom:auto;top:calc(100% - 1px)}
:host([data-side=none]) .bridge{display:none}
@media (prefers-reduced-motion:no-preference){.box{animation:open .16s cubic-bezier(.2,.8,.2,1)}:host([data-side=above]) .box{animation-name:open-up}}
@keyframes open{from{clip-path:inset(0 45% 70% 0 round 4px)}to{clip-path:inset(-40px)}}
@keyframes open-up{from{clip-path:inset(70% 45% 0 0 round 4px)}to{clip-path:inset(-40px)}}
${cardCss}`);
    this.root.adoptedStyleSheets = [style];
    this.box.className = 'box';
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-modal', 'false');
    this.box.tabIndex = -1;
    this.bridge.className = 'bridge';
    this.root.append(this.bridge, this.box);
    this.host.setAttribute('popover', 'manual');
    // Using a card button must not clear the reader's selection.
    this.root.addEventListener('mousedown', (event) => {
      if (!(event.target as Element).closest('input,select,summary')) event.preventDefault();
    });
    for (const type of ['keydown', 'keypress', 'keyup', 'dblclick', 'click', 'mousedown', 'mouseup'] as const) {
      this.host.addEventListener(type, (event) => event.stopPropagation());
    }
  }

  get open(): boolean {
    return this.host.isConnected && this.host.matches(':popover-open');
  }

  get focused(): boolean {
    return this.root.activeElement !== null;
  }

  contains(event: Event): boolean {
    return event.composedPath().includes(this.host);
  }

  show(card: CardModel | null, options: CardOptions & { theme: string; tint: string; label: string; loading: string }, anchor: () => DOMRect | null, focus = false): void {
    const hadFocus = this.focused;
    this.host.dataset.theme = options.theme;
    this.host.style.setProperty('--tint', options.tint);
    this.box.setAttribute('aria-label', options.label);
    this.box.lang = options.uiLang;
    if (card) this.box.replaceChildren(renderCard(card, options));
    else {
      const wait = document.createElement('div');
      wait.className = 'card';
      const word = document.createElement('strong');
      word.textContent = options.label;
      const text = document.createElement('p');
      text.className = 'status';
      text.textContent = options.loading;
      text.setAttribute('role', 'status');
      const head = document.createElement('p');
      head.className = 'head';
      head.append(word);
      wait.append(head, text);
      this.box.replaceChildren(wait);
    }
    this.anchor = anchor;
    if (!this.host.isConnected) document.documentElement.append(this.host);
    if (!this.host.matches(':popover-open')) this.host.showPopover();
    this.host.style.setProperty('--room', '100vh');
    this.height = this.box.getBoundingClientRect().height;
    this.place();
    this.resized.observe(this.box);
    if (focus && !hadFocus) this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (focus || hadFocus) this.focusFirst();
  }

  private focusFirst(): void {
    (this.box.querySelector<HTMLElement>('button,input,summary') ?? this.box).focus({ preventScroll: true });
  }

  /** Below the word by default, above it when there is more room there, always inside the viewport. */
  place(): void {
    const rect = this.anchor?.();
    if (!rect) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const below = vh - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    const under = this.height <= below || below >= above;
    this.host.style.setProperty('--room', `${Math.max(ENOUGH, under ? below : above)}px`);
    const { width, height } = this.box.getBoundingClientRect();
    const wanted = under ? rect.bottom + GAP : rect.top - GAP - height;
    const y = Math.max(EDGE, under ? Math.min(wanted, vh - height - EDGE) : wanted);
    const x = Math.min(Math.max(EDGE, rect.left - INDENT), Math.max(EDGE, vw - width - EDGE));
    // Without room for the gap the card covers the word, and there is nothing to join.
    this.host.dataset.side = rect.width > 1 && Math.abs(y - wanted) < 1 ? (under ? 'below' : 'above') : 'none';
    const from = Math.max(0, rect.left - x);
    this.host.style.setProperty('--at', `${from}px`);
    this.host.style.setProperty('--wide', `${Math.max(0, Math.min(rect.width, width - from - INDENT))}px`);
    this.host.style.setProperty('--x', `${Math.round(x)}px`);
    this.host.style.setProperty('--y', `${Math.round(y)}px`);
  }

  /** Follows its word while the page scrolls or zooms; leaves with it unless pinned. */
  readonly follow = (): void => {
    if (!this.open || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const rect = this.anchor?.();
      const gone = !rect || rect.bottom < 0 || rect.top > innerHeight || (rect.width === 0 && rect.height === 0);
      if (!gone) this.place();
      else if (!this.pinned && !this.focused) this.close();
    });
  };

  close(): void {
    if (!this.host.isConnected) return;
    const restore = this.focused ? this.returnFocus : null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.resized.disconnect();
    this.host.remove();
    this.pinned = false;
    this.anchor = null;
    this.returnFocus = null;
    restore?.focus({ preventScroll: true });
    this.onClosed();
  }
}
