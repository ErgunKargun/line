import type { Span } from '../core/text';

/** Text of one block with a map back to its DOM nodes. Built on demand, never cached across mutations. */
export interface BlockText {
  block: Element;
  text: string;
  nodes: Array<{ node: Text; start: number; end: number }>;
}

const SKIP = 'script,style,noscript,template,textarea,input,select,option,button,svg,math,canvas,iframe,object,[aria-hidden="true"],[hidden],satir-card,satir-add';
const EDITABLE = 'input,textarea,select,[contenteditable]:not([contenteditable="false" i]),[role="textbox"],[role="searchbox"],[role="combobox"],.CodeMirror,.cm-editor,.monaco-editor,.ace_editor';
const INLINE = /^(inline|contents|ruby)/;

export function isExcluded(element: Element | null, allowInlineCode: boolean): boolean {
  if (!element) return true;
  if (element.closest(EDITABLE) || (element as HTMLElement).isContentEditable) return true;
  if (element.closest(SKIP)) return true;
  if (element.closest('pre')) return true;
  if (!allowInlineCode && element.closest('code,kbd,samp,tt')) return true;
  return !element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

export function blockOf(node: Node): Element {
  let element = node instanceof Element ? node : node.parentElement;
  while (element?.parentElement && element !== document.body && INLINE.test(getComputedStyle(element).display)) element = element.parentElement;
  return element ?? document.body;
}

export function readBlock(block: Element): BlockText {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
    if (node instanceof Text) return NodeFilter.FILTER_ACCEPT;
    const e = node as Element;
    if (e.tagName === 'BR') return NodeFilter.FILTER_ACCEPT;
    if (e.matches(SKIP) || e.tagName === 'PRE') return NodeFilter.FILTER_REJECT;
    const { display, visibility } = getComputedStyle(e);
    if (display === 'none' || visibility === 'hidden') return NodeFilter.FILTER_REJECT;
    // Nested blocks are read on their own.
    return INLINE.test(display) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT;
  });
  const out: BlockText = { block, text: '', nodes: [] };
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      out.nodes.push({ node, start: out.text.length, end: out.text.length + node.data.length });
      out.text += node.data;
    } else out.text += '\n';
  }
  return out;
}

export function offsetOf(source: BlockText, container: Node, offset: number): number | null {
  if (container instanceof Text) {
    const hit = source.nodes.find((n) => n.node === container);
    return hit ? hit.start + offset : null;
  }
  // Selections that end at an element boundary: use the nearest text on that side.
  const next = container.childNodes[offset];
  for (const n of source.nodes) {
    if (next ? next === n.node || next.contains(n.node) || Boolean(next.compareDocumentPosition(n.node) & Node.DOCUMENT_POSITION_FOLLOWING)
      : Boolean(container.compareDocumentPosition(n.node) & Node.DOCUMENT_POSITION_FOLLOWING) && !container.contains(n.node)) return n.start;
  }
  return source.text.length;
}

export function rangeOf(source: BlockText, span: Span): Range | null {
  const first = source.nodes.find((n) => n.end > span.start);
  const last = source.nodes.findLast((n) => n.start < span.end);
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, Math.max(0, span.start - first.start));
  range.setEnd(last.node, Math.min(last.node.data.length, span.end - last.start));
  return range;
}
