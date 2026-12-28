import { addFont } from '../ui/font';
import latinExt from '../ui/font/latin-ext.woff2?inline';
import latin from '../ui/font/latin.woff2?inline';

const bytes = (dataUrl: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));

/** A shadow root cannot declare fonts and the page's policy may forbid font addresses, so the card's font is added as bytes. */
export function addCardFont(): () => void {
  const faces = addFont(bytes(latin), bytes(latinExt));
  return () => faces.forEach((f) => document.fonts.delete(f));
}
