import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './page.css';
import { cardCss } from './card.css';
import { themeCss } from './tokens';

export function mount(node: ReactNode): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(themeCss(':root') + cardCss);
  document.adoptedStyleSheets = [sheet];
  document.documentElement.dataset.theme = 'system';
  createRoot(document.getElementById('root')!).render(node);
}
