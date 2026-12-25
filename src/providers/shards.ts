/** Bundled dictionary files, read on demand and kept for a while. */
type Loader = (path: string) => Promise<Record<string, unknown>>;
let load: Loader = async (path) => (await (await fetch(chrome.runtime.getURL(path))).json()) as Record<string, unknown>;
const shards = new Map<string, Promise<Record<string, unknown>>>();
const MAX_SHARDS = 48;

export const setShardLoader = (loader: Loader): void => {
  load = loader;
  shards.clear();
};

export async function lookUp<T>(path: string, word: string): Promise<T | undefined> {
  let shard = shards.get(path);
  if (!shard) {
    if (shards.size >= MAX_SHARDS) shards.delete(shards.keys().next().value!);
    // Some beginnings have no words and therefore no file.
    shard = load(path).catch(() => ({}));
    shards.set(path, shard);
  }
  const words = await shard;
  return Object.hasOwn(words, word) ? (words[word] as T) : undefined;
}
