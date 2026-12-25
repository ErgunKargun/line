import { withIds, type Block } from '../core/article';
import { collapse } from '../core/text';
import type { ExtractReply } from '../messages';

const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,dd';
/** A div that holds prose directly counts as a paragraph from this length on; shorter ones are bylines and labels. */
const MIN_DIV_CHARS = 40;
const JUNK_TAGS = 'nav,aside,footer,form,dialog,script,style,noscript,template,button,input,select,textarea,iframe,svg,canvas,video,audio,pre,table,figure figcaption,[role=navigation],[role=complementary],[role=contentinfo],[role=dialog],[role=alertdialog],[role=banner],[role=search],[aria-hidden=true],[hidden],satir-card,satir-add';
const JUNK_NAMES = /(^|[\s_-])(comments?|disqus|cookies?|consent|gdpr|ads?|advert\w*|sponsor\w*|promo\w*|share|sharing|social|related|recommended|newsletter|subscribe|sidebar|breadcrumbs?|pagination|toc|menu|popup|modal|banner)([\s_-]|$)/i;
const PAYWALL = '[class*="paywall" i],[id*="paywall" i],[class*="metered" i],[class*="subscriber-only" i]';
const MIN_WORDS = 40;

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

export interface Extracted extends ExtractReply {
  elements: Map<string, Element>;
}

/** Reads the article from an inert copy of the document; the live page is only measured, never changed. */
export function extractArticle(scope: 'article' | 'selection'): Extracted {
  // A separate document runs no custom elements and loads no images.
  const inert = document.implementation.createHTMLDocument('');
  const copy = inert.importNode(document.body, true);
  const live = document.body.querySelectorAll('*');
  const copied = [...copy.querySelectorAll('*')];
  const origin = new Map<Element, Element>();
  copied.forEach((node, i) => live[i] && origin.set(node, live[i]));
  for (const node of copied) {
    const element = origin.get(node);
    const inArticle = node.closest('article,main') !== null;
    const name = `${node.id} ${typeof node.className === 'string' ? node.className : ''}`;
    // Site headers go; an article's own header holds its title.
    if (node.matches(JUNK_TAGS) || (node.tagName === 'HEADER' && !inArticle) || (!/^(ARTICLE|MAIN|BODY)$/.test(node.tagName) && JUNK_NAMES.test(name))
      || !element || !isVisible(element)) node.remove();
  }

  const items = [...copy.querySelectorAll(`${BLOCKS},div`)]
    .filter((node) => !node.querySelector(`${BLOCKS},div`) && !(node.tagName === 'DIV' && node.closest(BLOCKS)))
    .map((node) => ({ node, text: collapse(node.textContent) }))
    .filter(({ node, text }) => {
      if (text.length < (node.tagName === 'DIV' ? MIN_DIV_CHARS : 2)) return false;
      const links = [...node.querySelectorAll('a')].reduce((n, a) => n + collapse(a.textContent).length, 0);
      return /^H\d$/.test(node.tagName) || links / text.length < 0.6;
    });

  const selection = getSelection();
  const range = scope === 'selection' && selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  const root = scope === 'article' ? mainRoot(copy, items) : null;
  const chosen = scope === 'selection' ? items.filter(({ node }) => range?.intersectsNode(origin.get(node)!)) : items.filter(({ node }) => root!.contains(node));

  const blocks = withIds(chosen.map(({ node, text }) => ({
    kind: /^H\d$/.test(node.tagName) ? 'heading' : node.tagName === 'LI' ? 'list-item' : node.closest('blockquote') ? 'quote' : 'paragraph',
    text,
  } satisfies Omit<Block, 'id'>)));
  const total = blocks.filter((b) => b.kind !== 'heading').reduce((n, b) => n + words(b.text), 0);
  const gated = [...document.querySelectorAll(PAYWALL)].some((e) => e.checkVisibility());
  return {
    title: collapse(document.title), lang: document.documentElement.lang || null, blocks,
    quality: scope === 'selection' ? (total ? 'ok' : 'thin') : gated ? 'gated' : total < MIN_WORDS ? 'thin' : 'ok',
    elements: new Map(blocks.map((b, i) => [b.id, origin.get(chosen[i]!.node)!])),
  };
}

/** `display: contents` has no box of its own although its children show. */
const isVisible = (e: Element): boolean =>
  e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || getComputedStyle(e).display === 'contents';

/** The container that holds the whole text. Leaving a part out is worse than an extra line, which the preview shows. */
function mainRoot(body: Element, items: ReadonlyArray<{ node: Element; text: string }>): Element {
  const prose = items.filter((i) => !/^H\d$/.test(i.node.tagName));
  const size = (root: Element) => prose.reduce((n, i) => n + (root.contains(i.node) ? i.text.length : 0), 0);
  const total = size(body);
  for (const [selector, share] of [['article', 0.7], ['main,[role=main]', 0.5]] as const) {
    const best = [...body.querySelectorAll(selector)].map((root) => ({ root, size: size(root) })).sort((a, b) => b.size - a.size)[0];
    if (best && best.size >= total * share) return best.root;
  }
  const scores = new Map<Element, number>();
  for (const { node, text } of prose) {
    let weight = text.length;
    for (let p = node.parentElement; p && weight > 1; p = p.parentElement, weight /= 2) scores.set(p, (scores.get(p) ?? 0) + weight);
  }
  let root = [...scores].sort((a, b) => b[1] - a[1])[0]?.[0] ?? body;
  // An article cut into sections: move up while the parent adds a real share of text.
  for (let p = root.parentElement; p && body.contains(p); p = p.parentElement) if (size(p) >= size(root) * 1.15) root = p;
  return root;
}
