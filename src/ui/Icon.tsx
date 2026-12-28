import { ICONS, type IconName } from './icons';

export const Icon = ({ name }: { name: IconName }) => <svg viewBox="0 0 16 16" className="icon" aria-hidden="true"><path d={ICONS[name]} /></svg>;
