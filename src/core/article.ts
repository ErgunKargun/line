import { hash } from './hash';

export interface Block {
  /** Stable across reloads as long as the text is the same. */
  id: string;
  kind: 'heading' | 'paragraph' | 'list-item' | 'quote';
  text: string;
}

export function withIds(items: ReadonlyArray<Omit<Block, 'id'>>): Block[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = `${item.kind[0]}-${hash(item.text).slice(0, 8)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...item, id: n === 1 ? base : `${base}-${n}` };
  });
}

export const contentHash = (blocks: readonly Block[]): string => hash(blocks.map((b) => b.id).join('|')) + hash(blocks.map((b) => b.text).join('\n'));

/** Splits at headings first and at paragraph ends when a section alone is too long. */
export function splitSections(blocks: readonly Block[], maxChars: number): Block[][] {
  const sections: Block[][] = [];
  for (const block of blocks) {
    if (block.kind === 'heading' || !sections.length) sections.push([]);
    sections.at(-1)!.push(block);
  }
  const size = (list: readonly Block[]) => list.reduce((n, b) => n + b.text.length, 0);
  const chunks: Block[][] = [];
  for (const section of sections) {
    const parts: Block[][] = [[]];
    for (const block of section) {
      if (parts.at(-1)!.length && size(parts.at(-1)!) + block.text.length > maxChars) parts.push([]);
      parts.at(-1)!.push(block);
    }
    for (const part of parts) {
      const last = chunks.at(-1);
      if (last && size(last) + size(part) <= maxChars) last.push(...part);
      else chunks.push([...part]);
    }
  }
  return chunks;
}
