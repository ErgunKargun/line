import { englishLemmas, normalize, tokenize } from '../core/text';
import type { Quote } from '../core/types';
import type { KnownWord, Mark } from '../messages';
import { DARK, LIGHT } from '../ui/tokens';
import { blockOf, isExcluded, rangeOf, readBlock, type BlockText } from './dom-text';

export interface LiveMark {
  /** Null for a notebook word seen in a sentence that was never selected. */
  encounterId: string | null;
  wordId: string;
  range: Range;
  step: number;
}

export type Located = { status: 'found'; range: Range } | { status: 'ambiguous' | 'missing' };

const SLICE_MS = 6;
const STRONG_MS = 1800;
const NAMES = ['satir-saved', 'satir-known', 'satir-soft', 'satir-faint', 'satir-open', 'satir-strong'] as const;
type Name = (typeof NAMES)[number];

const idle = (): Promise<void> => new Promise((r) => requestIdleCallback(() => r(), { timeout: 200 }));

/** Paints saved words with CSS Custom Highlights and maps pointer positions back to them. The page's DOM is not touched. */
export class Marks {
  private readonly highlights = new Map<Name, Highlight>();
  private readonly sheet = new CSSStyleSheet();
  private readonly byNode = new Map<Text, Set<LiveMark>>();
  private readonly live = new Set<LiveMark>();
  private readonly wanted = new Map<string, Mark>();
  private known = new Map<string, KnownWord[]>();
  private readonly blocks = new Set<Element>();
  private readonly dirty = new Set<Element>();
  private readonly visible: IntersectionObserver;
  private readonly mutations: MutationObserver;
  private strongTimer = 0;
  private working = false;
  private stopped = false;
  private generation = 0;
  fade = false;
  /** Tint of the word whose card is open, tuned to the page like the marks. */
  tint: string = LIGHT.accentSoft;
  allowInlineCode = false;

  constructor(private readonly onMutation: () => void) {
    for (const name of NAMES) {
      const h = new Highlight();
      h.priority = name === 'satir-strong' ? 2 : name === 'satir-saved' ? 1 : 0;
      this.highlights.set(name, h);
      CSS.highlights.set(name, h);
    }
    this.paint();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.sheet];
    this.visible = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        this.visible.unobserve(entry.target);
        this.dirty.add(entry.target);
      }
      void this.work();
    }, { rootMargin: '300px' });
    this.mutations = new MutationObserver((records) => {
      let relevant = false;
      for (const r of records) {
        if (r.type === 'characterData') {
          this.queue(blockOf(r.target));
          relevant = true;
        }
        for (const node of r.addedNodes) {
          if (node.nodeName.startsWith('SATIR-')) continue;
          relevant = true;
          if (node instanceof Text) this.queue(blockOf(node));
          else if (node instanceof Element) void this.collect(node);
        }
        for (const node of r.removedNodes) if (!node.nodeName.startsWith('SATIR-')) relevant = true;
      }
      if (relevant) {
        this.prune();
        this.onMutation();
      }
    });
    this.mutations.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  /** Underlines, tuned to the page's own background. */
  paint(): void {
    const rgb = [document.body, document.documentElement]
      .map((e) => getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number))
      .find((c) => c && (c[3] ?? 1) > 0.5);
    const dark = rgb ? 0.299 * rgb[0]! + 0.587 * rgb[1]! + 0.114 * rgb[2]! < 110 : false;
    const { accent, accentSoft } = dark ? DARK : LIGHT;
    this.tint = accentSoft;
    this.sheet.replaceSync(`
::highlight(satir-saved){text-decoration:underline 2px ${accent};text-underline-offset:3px}
::highlight(satir-known){text-decoration:underline dotted 2px ${accent};text-underline-offset:3px}
::highlight(satir-soft){text-decoration:underline 1px ${accent};text-underline-offset:3px}
::highlight(satir-faint){text-decoration:underline dotted 1px ${accent}99;text-underline-offset:3px}
::highlight(satir-open){background-color:${accentSoft}}
::highlight(satir-strong){background-color:${accent}66;text-decoration:underline 3px ${accent};text-underline-offset:3px}`);
  }

  private highlightFor(mark: LiveMark): Name {
    if (this.fade && mark.step >= 4) return 'satir-faint';
    if (this.fade && mark.step >= 2) return 'satir-soft';
    return mark.encounterId ? 'satir-saved' : 'satir-known';
  }

  // ---- content of the notebook ---------------------------------------------

  setAll(marks: readonly Mark[], known: readonly KnownWord[]): void {
    this.generation++;
    for (const m of [...this.live]) this.drop(m);
    this.wanted.clear();
    for (const m of marks) this.wanted.set(m.encounterId, m);
    this.known = new Map();
    for (const k of known) this.addKnown(k);
    this.blocks.clear();
    this.dirty.clear();
    void this.collect(document.body).then(() => this.anchorAll());
  }

  private addKnown(k: KnownWord): void {
    const first = k.normalized.split(' ')[0]!;
    this.known.set(first, [...(this.known.get(first) ?? []), k]);
  }

  updateWord(wordId: string, known: KnownWord | null, marks: readonly Mark[], showKnown: boolean): void {
    for (const [first, list] of this.known) {
      const rest = list.filter((k) => k.wordId !== wordId);
      if (rest.length === list.length) continue;
      if (rest.length) this.known.set(first, rest);
      else this.known.delete(first);
    }
    if (known && showKnown) this.addKnown(known);
    const keep = new Set(marks.map((m) => m.encounterId));
    for (const id of [...this.wanted.keys()]) if (this.wanted.get(id)!.wordId === wordId && !keep.has(id)) this.wanted.delete(id);
    for (const m of [...this.live]) {
      if (m.wordId !== wordId) continue;
      if (!known || (m.encounterId && !keep.has(m.encounterId)) || (!m.encounterId && !showKnown)) this.drop(m);
      else if (m.step !== known.step) {
        this.drop(m);
        this.add({ ...m, step: known.step });
      }
    }
    for (const m of marks) this.wanted.set(m.encounterId, m);
    if (known && showKnown) for (const b of this.blocks) this.visible.observe(b);
  }

  /** Marks the live range that was just saved; no search needed. */
  attach(encounterId: string, wordId: string, range: Range, step: number): void {
    for (const m of [...this.live]) if (m.encounterId === encounterId) this.drop(m);
    this.add({ encounterId, wordId, range: range.cloneRange(), step });
  }

  // ---- scanning --------------------------------------------------------------

  private queue(block: Element): void {
    if (this.stopped) return;
    this.blocks.add(block);
    this.visible.observe(block);
  }

  /** Finds text blocks in idle slices; the blocks themselves are read when they come near the viewport. */
  private async collect(root: Element): Promise<void> {
    const generation = this.generation;
    await idle();
    let start = performance.now();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let last: Element | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (this.stopped || generation !== this.generation) return;
      const parent = node.parentElement;
      if (parent && parent !== last && (node as Text).data.trim().length > 1) {
        last = parent;
        if (!parent.closest('script,style,noscript,template,pre')) this.queue(blockOf(node));
      }
      if (performance.now() - start > SLICE_MS) {
        await idle();
        start = performance.now();
      }
    }
  }

  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    let start = performance.now();
    while (this.dirty.size && !this.stopped) {
      const block = this.dirty.values().next().value!;
      this.dirty.delete(block);
      if (block.isConnected && !isExcluded(block, this.allowInlineCode)) this.scan(readBlock(block));
      if (performance.now() - start > SLICE_MS) {
        await idle();
        start = performance.now();
      }
    }
    this.working = false;
  }

  private scan(source: BlockText): void {
    for (const { node } of source.nodes) for (const m of [...(this.byNode.get(node) ?? [])]) if (!m.encounterId) this.drop(m);
    if (!this.known.size) return;
    const tokens = tokenize(source.text);
    for (let i = 0; i < tokens.length; i++) {
      const hit = this.match(tokens.slice(i, i + 8).map((t) => t.text));
      if (!hit) continue;
      const range = rangeOf(source, { start: tokens[i]!.start, end: tokens[i + hit.length - 1]!.end });
      if (range && !isExcluded(range.startContainer.parentElement, this.allowInlineCode) && !this.overlapsSaved(range)) {
        this.add({ encounterId: null, wordId: hit.word.wordId, range, step: hit.word.step });
      }
      i += hit.length - 1;
    }
  }

  private match(texts: string[]): { word: KnownWord; length: number } | null {
    let best: { word: KnownWord; length: number } | null = null;
    const heads = new Set([...englishLemmas(normalize(texts[0]!, 'en')), normalize(texts[0]!, 'tr'), texts[0]!.toLowerCase()]);
    for (const head of heads) {
      for (const word of this.known.get(head) ?? []) {
        const length = word.normalized.split(' ').length;
        if (length <= (best?.length ?? 0) || length > texts.length) continue;
        const phrase = normalize(texts.slice(0, length).join(' '), word.sourceLang);
        if (phrase === word.normalized || (word.sourceLang === 'en' && englishLemmas(phrase).includes(word.normalized))) best = { word, length };
      }
    }
    return best;
  }

  private overlapsSaved(range: Range): boolean {
    for (const m of this.byNode.get(range.startContainer as Text) ?? []) {
      if (m.encounterId && m.range.compareBoundaryPoints(Range.END_TO_START, range) < 0 && m.range.compareBoundaryPoints(Range.START_TO_END, range) > 0) return true;
    }
    return false;
  }

  // ---- anchoring -------------------------------------------------------------

  /** Reattaches saved quotes after a reload. Only an unambiguous match is painted. */
  async anchorAll(): Promise<void> {
    const generation = this.generation;
    const missing = [...this.wanted.values()].filter((m) => m.quote && ![...this.live].some((l) => l.encounterId === m.encounterId));
    if (!missing.length) return;
    const texts = await this.readAll(generation);
    if (!texts) return;
    for (const m of missing) {
      const located = locate(texts, m.quote!);
      if (located.status === 'found' && this.wanted.has(m.encounterId)) this.attach(m.encounterId, m.wordId, located.range, m.step);
    }
  }

  private async readAll(generation: number): Promise<BlockText[] | null> {
    const out: BlockText[] = [];
    let start = performance.now();
    for (const block of this.blocks) {
      if (this.stopped || generation !== this.generation) return null;
      if (block.isConnected && !isExcluded(block, true)) out.push(readBlock(block));
      if (performance.now() - start > SLICE_MS) {
        await idle();
        start = performance.now();
      }
    }
    return out;
  }

  async find(encounterId: string): Promise<Located> {
    const live = [...this.live].find((m) => m.encounterId === encounterId && m.range.startContainer.isConnected && !m.range.collapsed);
    if (live) return { status: 'found', range: live.range };
    const quote = this.wanted.get(encounterId)?.quote;
    const texts = quote && (await this.readAll(this.generation));
    if (!quote || !texts) return { status: 'missing' };
    const located = locate(texts, quote);
    if (located.status === 'found') this.attach(encounterId, this.wanted.get(encounterId)!.wordId, located.range, this.wanted.get(encounterId)!.step);
    return located;
  }

  // ---- registry ----------------------------------------------------------------

  private add(mark: LiveMark): void {
    if (this.stopped) return;
    if (mark.encounterId) {
      for (const m of [...(this.byNode.get(mark.range.startContainer as Text) ?? [])]) {
        if (!m.encounterId && m.range.compareBoundaryPoints(Range.END_TO_START, mark.range) < 0 && m.range.compareBoundaryPoints(Range.START_TO_END, mark.range) > 0) this.drop(m);
      }
    }
    this.live.add(mark);
    for (const node of [mark.range.startContainer, mark.range.endContainer]) {
      if (!(node instanceof Text)) continue;
      const set = this.byNode.get(node) ?? new Set();
      set.add(mark);
      this.byNode.set(node, set);
    }
    this.highlights.get(this.highlightFor(mark))!.add(mark.range);
  }

  private drop(mark: LiveMark): void {
    this.live.delete(mark);
    for (const [node, set] of [mark.range.startContainer, mark.range.endContainer].map((n) => [n, this.byNode.get(n as Text)] as const)) {
      set?.delete(mark);
      if (set && !set.size) this.byNode.delete(node as Text);
    }
    for (const h of this.highlights.values()) h.delete(mark.range);
  }

  private prune(): void {
    for (const [node, set] of this.byNode) {
      if (node.isConnected) continue;
      for (const m of [...set]) this.drop(m);
      this.byNode.delete(node);
    }
    for (const m of [...this.live]) if (m.range.collapsed || !m.range.startContainer.isConnected) this.drop(m);
    for (const b of this.blocks) if (!b.isConnected) this.blocks.delete(b);
  }

  /** The mark under a point: caret hit test, then a check of that mark's own boxes. */
  at(x: number, y: number): LiveMark | null {
    if (!this.live.size) return null;
    const caret = document.caretPositionFromPoint(x, y);
    if (!(caret?.offsetNode instanceof Text)) return null;
    let known: LiveMark | null = null;
    for (const m of this.byNode.get(caret.offsetNode) ?? []) {
      if (![...m.range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) continue;
      if (m.encounterId) return m;
      known = m;
    }
    return known;
  }

  /** Next mark after a position, for keyboard use; prefers what is on screen. */
  next(after: Range | null): LiveMark | null {
    const inView = [...this.live]
      .filter((m) => {
        const r = m.range.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
      })
      .sort((a, b) => a.range.compareBoundaryPoints(Range.START_TO_START, b.range));
    return (after && inView.find((m) => m.range.compareBoundaryPoints(Range.START_TO_START, after) > 0)) || inView[0] || null;
  }

  /** Tints the word whose card is open. */
  open(range: Range | null): void {
    const open = this.highlights.get('satir-open')!;
    open.clear();
    if (range) open.add(range);
  }

  flash(range: Range): void {
    const strong = this.highlights.get('satir-strong')!;
    strong.clear();
    strong.add(range);
    clearTimeout(this.strongTimer);
    this.strongTimer = window.setTimeout(() => strong.clear(), STRONG_MS);
  }

  /** Counts for tests and leak checks. */
  stats(): { live: number; blocks: number; strong: number } {
    return { live: this.live.size, blocks: this.blocks.size, strong: this.highlights.get('satir-strong')!.size };
  }

  stop(): void {
    this.stopped = true;
    this.visible.disconnect();
    this.mutations.disconnect();
    clearTimeout(this.strongTimer);
    for (const name of NAMES) CSS.highlights.delete(name);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== this.sheet);
    this.live.clear();
    this.byNode.clear();
    this.blocks.clear();
  }
}

/** Finds a quote among block texts. Full context first, then one side of it; never guesses between candidates. */
export function locate(texts: readonly BlockText[], quote: Quote): Located {
  const all: Array<{ source: BlockText; start: number; before: boolean; after: boolean }> = [];
  for (const source of texts) {
    for (let i = source.text.indexOf(quote.exact); i !== -1; i = source.text.indexOf(quote.exact, i + 1)) {
      all.push({
        source, start: i,
        before: source.text.slice(0, i).endsWith(quote.prefix),
        after: source.text.startsWith(quote.suffix, i + quote.exact.length),
      });
    }
  }
  const full = all.filter((c) => c.before && c.after);
  // Half a match counts only when that half carries real text.
  const candidates = full.length ? full : all.filter((c) => (c.before && quote.prefix.trim().length >= 8) || (c.after && quote.suffix.trim().length >= 8));
  if (candidates.length > 1) return { status: 'ambiguous' };
  const only = candidates[0];
  const range = only && rangeOf(only.source, { start: only.start, end: only.start + quote.exact.length });
  return range ? { status: 'found', range } : { status: 'missing' };
}
