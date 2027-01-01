import type { Translate } from '../core/i18n';

/** An extension cannot delete Chrome's model, so this leads to the place where the reader can. */
export function FreeDiskSpace({ t }: { t: Translate }) {
  return (
    <div className="actions">
      <p>{t('local_free_space')}</p>
      <button type="button" className="secondary" onClick={() => void chrome.tabs.create({ url: 'chrome://settings/ai' })}>{t('local_open_chrome')}</button>
    </div>
  );
}
