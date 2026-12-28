import { useState } from 'react';
import type { Translate } from '../core/i18n';
import type { ActivationResult } from '../background/access';
import { send } from '../send';
import type { ActiveTab } from '../ui/hooks';
import { Sample } from './Sample';

export function Activation({ active, t }: { active: ActiveTab; t: Translate }) {
  const [message, setMessage] = useState<string | null>(null);
  const { state, tabId } = active;
  if (state?.status === 'unsupported' || state?.status === 'blocked' || state?.status === 'sensitive') {
    return <p className="note">{t(state.status)}</p>;
  }
  const report = (result: ActivationResult) => {
    setMessage(result === 'started' ? null : t(result === 'blocked' ? 'blocked' : result));
    active.refresh();
  };
  const now = async () => {
    if (tabId === null) return;
    report(await send<ActivationResult>({ type: 'activate-tab', tabId }).catch((): ActivationResult => 'needs_click'));
  };
  const always = async () => {
    if (tabId === null) return;
    if (!state?.origin) return setMessage(t('needs_click'));
    // First await is the permission prompt itself, so the click still counts as the user's gesture.
    const granted = await chrome.permissions.request({ origins: [state.origin] }).catch(() => false);
    if (!granted) return setMessage(t('permission_denied'));
    report(await send<ActivationResult>({ type: 'site-granted', tabId }).catch((): ActivationResult => 'needs_click'));
  };
  const host = state?.origin?.replace(/^https?:\/\/|\/\*$/g, '');
  return (
    <section className="activation">
      <Sample />
      <h2>{t('activate_title')}</h2>
      <p>{t('activate_body')}</p>
      <div className="actions">
        <button type="button" className="primary" onClick={() => void now()}>{t('activate_now')}</button>
        {!state?.hasSiteAccess && <button type="button" className="secondary" onClick={() => void always()}>{t('activate_always')}</button>}
      </div>
      {message ? <p className="warn" role="alert">{message}</p> : host && !state?.hasSiteAccess && <p className="hint">{t('activate_always_hint', { host })}</p>}
      <p className="hint">{t('frame_note')}</p>
    </section>
  );
}
