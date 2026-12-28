import { FONT } from '../ui/font';
import { themeCss } from '../ui/tokens';

/** Small action next to a dragged selection. Selecting text alone never saves anything. */
export class AddButton {
  private readonly host = document.createElement('satir-add');
  private readonly button = document.createElement('button');
  private action: (() => void) | null = null;

  constructor() {
    const root = this.host.attachShadow({ mode: 'closed' });
    const style = new CSSStyleSheet();
    style.replaceSync(`${themeCss(':host')}
:host{all:initial;position:fixed!important;inset:auto!important;left:0!important;top:0!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:visible!important;transform:translate(var(--x,0),var(--y,0))!important;z-index:2147483646!important}
:host(:not(:popover-open)){display:none!important}
button{font:600 14px/1 ${FONT};min-height:34px;padding:0 12px;background:var(--accent);color:var(--onAccent);border:1px solid var(--paper);border-radius:8px;box-shadow:var(--shadow);cursor:pointer}
button:hover{text-decoration:underline;text-underline-offset:3px}
button:focus-visible{outline:2px solid var(--ink);outline-offset:1px}`);
    root.adoptedStyleSheets = [style];
    root.append(this.button);
    this.button.type = 'button';
    this.host.setAttribute('popover', 'manual');
    // Keep the page's selection while the button is pressed.
    this.host.addEventListener('mousedown', (event) => event.preventDefault());
    for (const type of ['mousedown', 'mouseup', 'click', 'pointerup'] as const) this.host.addEventListener(type, (event) => event.stopPropagation());
    this.button.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      const run = this.action;
      this.hide();
      run?.();
    });
  }

  show(label: string, name: string, theme: string, rect: DOMRect, action: () => void): void {
    this.action = action;
    this.button.textContent = label;
    this.button.setAttribute('aria-label', name);
    this.host.dataset.theme = theme;
    if (!this.host.isConnected) document.documentElement.append(this.host);
    if (!this.host.matches(':popover-open')) this.host.showPopover();
    const { width, height } = this.button.getBoundingClientRect();
    const x = Math.min(Math.max(8, rect.right - width / 2), document.documentElement.clientWidth - width - 8);
    const y = rect.bottom + 6 + height > innerHeight ? rect.top - height - 6 : rect.bottom + 6;
    this.host.style.setProperty('--x', `${Math.round(x)}px`);
    this.host.style.setProperty('--y', `${Math.round(Math.max(8, y))}px`);
  }

  contains(event: Event): boolean {
    return event.composedPath().includes(this.host);
  }

  hide(): void {
    this.host.remove();
    this.action = null;
  }
}
