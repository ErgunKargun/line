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
