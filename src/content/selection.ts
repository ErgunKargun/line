import { collapse, quoteAround, sentenceAround, snapToTokens, type Span } from '../core/text';
import type { SelectionInput } from '../background/notebook';
import { blockOf, isExcluded, offsetOf, rangeOf, readBlock, type BlockText } from './dom-text';

export interface Picked {
  source: BlockText;
  span: Span;
  count: number;
  range: Range;
}

export const MAX_WORDS = 8;

export function declaredLang(element: Element): string | null {
  return element.closest('[lang]')?.getAttribute('lang') || document.documentElement.lang || null;
}

/** Reads the browser's own selection without changing it. */
export function pickSelection(allowInlineCode: boolean): Picked | null {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const startElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  if (isExcluded(startElement, allowInlineCode)) return null;
  const block = blockOf(range.startContainer);
  const source = readBlock(block);
  const start = offsetOf(source, range.startContainer, range.startOffset);
  // A double-click at the end of a paragraph can place the end in the next block.
  const end = block.contains(range.endContainer) ? offsetOf(source, range.endContainer, range.endOffset) : source.text.length;
  if (start === null || end === null || end <= start) return null;
  return pickSpan(source, { start, end }, allowInlineCode);
}

export function pickSpan(source: BlockText, span: Span, allowInlineCode: boolean): Picked | null {
  const lang = declaredLang(source.block)?.split('-')[0] || 'en';
  const snapped = snapToTokens(source.text, span, lang);
  if (!snapped) return null;
  const range = rangeOf(source, snapped);
  if (!range) return null;
  for (const n of source.nodes) {
    if (n.end > snapped.start && n.start < snapped.end && isExcluded(n.node.parentElement, allowInlineCode)) return null;
  }
  return { source, span: { start: snapped.start, end: snapped.end }, count: snapped.count, range };
}

export function describe({ source, span }: Picked, detectedLang: string | null): SelectionInput {
  const { text, block } = source;
  const lang = declaredLang(block);
  const s = sentenceAround(text, span, lang?.split('-')[0] || 'en');
  return {
    surface: collapse(text.slice(span.start, span.end)).slice(0, 160),
    sentence: collapse(text.slice(s.start, s.end)) || null,
    quote: quoteAround(text, span),
    declaredLang: lang,
    detectedLang,
    url: location.href,
    title: collapse(document.title).slice(0, 500),
  };
}
