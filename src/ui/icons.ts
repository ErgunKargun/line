/** 16 px line icons, one path each, so both the page card and React can draw them without markup strings. */
export const ICONS = {
  system: 'M2 2.5h12v8H2zM8 11v2.5M5 13.5h6',
  light: 'M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1m8 8 1 1M3 13l1-1m8-8 1-1',
  dark: 'M14 9A6 6 0 1 1 7 2a5 5 0 0 0 7 7Z',
  info: 'M2 8a6 6 0 1 0 12 0A6 6 0 1 0 2 8M8 7.6v3.2M8 5.1V5',

  check: 'm3.5 8.5 3 3 6-7',
  down: 'm4 6 4 4 4-4',
  left: 'M13 8H3m4-4L3 8l4 4',
  panel: 'M3.5 3h9A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7A1.5 1.5 0 0 1 3.5 3ZM10 3v10',
  pin: 'M6 2h4l-.6 4.2 2.1 2.3h-7l2.1-2.3zM8 8.5V14',
  right: 'M3 8h10M9 4l4 4-4 4',
  search: 'M2.8 7a4.2 4.2 0 1 0 8.4 0 4.2 4.2 0 1 0-8.4 0M10.2 10.2l3.3 3.3',
  settings: 'M2 4.5h6.2m3.6 0H14M2 11.5h2.2m3.6 0H14M8.2 4.5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M4.2 11.5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0',
  up: 'M8 13V3M4 7l4-4 4 4',
  lower: 'M8 3v10M4 9l4 4 4-4',
} as const;
export type IconName = keyof typeof ICONS;

const NS = 'http://www.w3.org/2000/svg';

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
