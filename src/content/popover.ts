import type { CardOptions } from '../ui/card';
import { renderCard } from '../ui/card';
import { cardCss } from '../ui/card.css';
import { themeCss } from '../ui/tokens';
import type { CardModel } from '../core/types';

const GAP = 8;
const EDGE = 8;

/** Non-modal card in the browser's top layer, isolated in a closed shadow root. */
export class Popover {
  readonly host = document.createElement('satir-card');
  private readonly root: ShadowRoot;
  private readonly box = document.createElement('div');
  private anchor: (() => DOMRect | null) | null = null;
  private returnFocus: HTMLElement | null = null;
  private frame = 0;
  pinned = false;

  constructor(private readonly onClosed: () => void) {
    this.root = this.host.attachShadow({ mode: 'closed' });
    const style = new CSSStyleSheet();
    style.replaceSync(`${themeCss(':host')}
:host{all:initial;position:fixed!important;inset:auto!important;left:0!important;top:0!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:visible!important;z-index:2147483647!important;transform:translate(var(--x,0),var(--y,0))!important;display:block!important;width:max-content!important;max-width:min(340px,calc(100vw - 16px))!important}
:host(:not(:popover-open)){display:none!important}
.box{max-height:min(70vh,520px);overflow:auto;overscroll-behavior:contain;box-shadow:0 1px 4px rgb(0 0 0/.16);border-radius:3px}
@media (prefers-reduced-motion:no-preference){.box{animation:in .09s ease-out}}@keyframes in{from{opacity:.3}}
${cardCss}`);
    this.root.adoptedStyleSheets = [style];
    this.box.className = 'box';
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-modal', 'false');
    this.box.tabIndex = -1;
    this.root.append(this.box);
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

  show(card: CardModel | null, options: CardOptions & { theme: string; label: string; loading: string }, anchor: () => DOMRect | null, focus = false): void {
    const hadFocus = this.focused;
    this.host.dataset.theme = options.theme;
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
    this.place();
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
    const { width, height } = this.box.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const below = vh - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    const y = height <= below || below >= above ? Math.min(rect.bottom + GAP, vh - height - EDGE) : rect.top - GAP - height;
    const x = Math.min(Math.max(EDGE, rect.left), Math.max(EDGE, vw - width - EDGE));
    this.host.style.setProperty('--x', `${Math.round(x)}px`);
    this.host.style.setProperty('--y', `${Math.round(Math.max(EDGE, y))}px`);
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
    this.host.remove();
    this.pinned = false;
    this.anchor = null;
    this.returnFocus = null;
    restore?.focus({ preventScroll: true });
    this.onClosed();
  }
}
