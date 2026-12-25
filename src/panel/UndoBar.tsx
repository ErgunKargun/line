import type { Translate } from '../core/i18n';
import { send } from '../send';

export interface UndoItem {
  text: string;
  undoId: string;
}

export function UndoBar({ item, t, onDone }: { item: UndoItem; t: Translate; onDone: () => void }) {
  return (
    <div className="undo" role="status">
      <span>{item.text}</span>
      <button type="button" onClick={() => void send({ type: 'restore', undoId: item.undoId }).then(onDone, onDone)}>{t('undo')}</button>
    </div>
  );
}
