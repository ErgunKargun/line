import { useId, useRef } from 'react';
import type { Translate } from '../core/i18n';
import { Icon } from '../ui/Icon';

/** A short explanation behind an "i". It opens over the page, so nothing around it moves. Warnings and what leaves this computer stay outside, in plain sight. */
export function Info({ name, text, t }: { name: string; text: string; t: Translate }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  const show = (force: boolean) => {
    if (button.current) note.current?.togglePopover({ force, source: button.current });
  };
  return (
    // A finger has no "over": there a tap focuses the button, which opens the note.
    <span className="info" onPointerEnter={(e) => { if (e.pointerType !== 'touch') show(true); }}
      onPointerLeave={(e) => { if (e.pointerType !== 'touch' && document.activeElement !== button.current) show(false); }}>
      <button ref={button} type="button" aria-label={t('info_on', { name })} aria-describedby={id}
        onFocus={() => show(true)} onClick={() => show(true)} onBlur={() => show(false)}><Icon name="info" /></button>
      <span ref={note} id={id} role="tooltip" popover="hint">{text}</span>
    </span>
  );
}
