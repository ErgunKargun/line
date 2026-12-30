import type { Translate } from '../core/i18n';
import type { Settings } from '../core/settings';
import { Icon } from './Icon';

export function ThemePicker({ t, theme, update }: {
  t: Translate;
  theme: Settings['theme'];
  update: (patch: Partial<Settings>) => Promise<void>;
}) {
  return (
    <div className="theme" role="group" aria-label={t('theme')}>
      {(['system', 'light', 'dark'] as const).map((mode) => (
        <button key={mode} type="button" title={t(`theme_${mode}`)} aria-label={t(`theme_${mode}`)}
          aria-pressed={theme === mode} onClick={() => void update({ theme: mode })}>
          <Icon name={mode} />
        </button>
      ))}
    </div>
  );
}
