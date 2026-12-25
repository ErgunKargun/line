/** Shared colours. Contrast of text pairs is ≥ 4.5:1 (checked in tests/unit/theme.test.ts). */
export const LIGHT = { paper: '#F8F5EE', raised: '#FFFDF8', ink: '#26241F', muted: '#625D52', rule: '#DAD3C4', accent: '#A0442C', accentSoft: '#F0DFD3', onAccent: '#FFFDF8' };
export const DARK = { paper: '#201E1A', raised: '#2A2823', ink: '#EDE8DC', muted: '#B0A898', rule: '#454138', accent: '#E8917A', accentSoft: '#47302A', onAccent: '#201E1A' };

const vars = (c: typeof LIGHT): string => Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';');

/** `scope` is `:host` inside the page card and `:root` in extension pages. */
export const themeCss = (scope: ':host' | ':root'): string => {
  const at = (theme: string) => (scope === ':host' ? `:host([data-theme="${theme}"])` : `:root[data-theme="${theme}"]`);
  return `${scope}{${vars(LIGHT)};color-scheme:light}
@media (prefers-color-scheme:dark){${at('system')}{${vars(DARK)};color-scheme:dark}}
${at('dark')}{${vars(DARK)};color-scheme:dark}
${at('light')}{${vars(LIGHT)};color-scheme:light}`;
};
