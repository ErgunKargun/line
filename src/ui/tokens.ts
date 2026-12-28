/** Shared colours. Contrast of text pairs is ≥ 4.5:1 (checked in tests/unit/core.test.ts). */
export const LIGHT = {
  paper: '#FFFFFF', quiet: '#F6F2F4', ink: '#1D161A', muted: '#64585E', rule: '#E6DDE1', accent: '#9B1146', accentSoft: '#FBE6EE', onAccent: '#FFFFFF', warn: '#8A4A00',
  shadow: '0 10px 30px -8px rgb(60 10 30/.28),0 2px 6px rgb(60 10 30/.1)',
};
export const DARK: typeof LIGHT = {
  paper: '#191517', quiet: '#231D20', ink: '#F3ECEF', muted: '#B5A6AD', rule: '#3A3035', accent: '#FF9DBD', accentSoft: '#47202F', onAccent: '#2A0815', warn: '#F0B266',
  shadow: '0 12px 30px -6px rgb(0 0 0/.7)',
};

const vars = (c: typeof LIGHT): string => Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';');

/** `scope` is `:host` inside the page card and `:root` in extension pages. */
export const themeCss = (scope: ':host' | ':root'): string => {
  const at = (theme: string) => (scope === ':host' ? `:host([data-theme="${theme}"])` : `:root[data-theme="${theme}"]`);
  return `${scope}{${vars(LIGHT)};color-scheme:light}
@media (prefers-color-scheme:dark){${at('system')}{${vars(DARK)};color-scheme:dark}}
${at('dark')}{${vars(DARK)};color-scheme:dark}
${at('light')}{${vars(LIGHT)};color-scheme:light}`;
};
