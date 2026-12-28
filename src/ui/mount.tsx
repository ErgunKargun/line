import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './page.css';
import { cardCss } from './card.css';
import { addFont } from './font';
import latinExt from './font/latin-ext.woff2?url';
import latin from './font/latin.woff2?url';
import { themeCss } from './tokens';

export function mount(node: ReactNode): void {
  addFont(`url(${latin})`, `url(${latinExt})`);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(themeCss(':root') + cardCss);
  document.adoptedStyleSheets = [sheet];
  document.documentElement.dataset.theme = 'system';
  createRoot(document.getElementById('root')!).render(node);
}
