/** Shared colours. Contrast of text pairs is ≥ 4.5:1 (checked in tests/unit/core.test.ts). */
export const LIGHT = {
  paper: '#FFFBF4', quiet: '#F7F0E5', ink: '#332117', muted: '#705A4C', rule: '#E6DAC8', accent: '#764329', accentSoft: '#F5EAD7', onAccent: '#FFFFFF', warn: '#8A4A00',
  shadow: '0 10px 30px -8px rgb(64 39 28/.28),0 2px 6px rgb(64 39 28/.1)',
};
export const DARK: typeof LIGHT = {
  paper: '#201711', quiet: '#2B1F18', ink: '#FBF0DF', muted: '#D2BCA8', rule: '#4C3B31', accent: '#F1C08C', accentSoft: '#39291F', onAccent: '#301B10', warn: '#F0B266',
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
