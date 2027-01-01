import { z } from 'zod';
import type { Availability } from './chrome-ai';

/** Chrome's built-in Summarizer. The model runs on this computer; the API is missing in the worker and in many browsers. */
interface SummarizerOptions {
  type: 'key-points';
  format: 'plain-text';
  length: 'medium';
  expectedInputLanguages: string[];
  outputLanguage: string;
}
interface SummarizerInstance {
  inputQuota: number;
  measureInputUsage(text: string, o: { signal: AbortSignal }): Promise<number>;
  summarize(text: string, o: { signal: AbortSignal }): Promise<string>;
  destroy(): void;
}
interface SummarizerApi {
  availability(o: SummarizerOptions): Promise<Availability | null>;
  create(o: SummarizerOptions & { signal: AbortSignal; monitor: (m: EventTarget) => void }): Promise<SummarizerInstance>;
}

const api = (): SummarizerApi | null => (globalThis as { Summarizer?: SummarizerApi }).Summarizer ?? null;
/** The summary stays in the language of the article: the model translates poorly and supports few languages. */
const options = (lang: string): SummarizerOptions => ({ type: 'key-points', format: 'plain-text', length: 'medium', expectedInputLanguages: [lang], outputLanguage: lang });

export type LocalSummaryStatus = Exclude<Availability, 'unavailable'> | 'no_device' | 'no_language';

export async function localSummaryStatus(lang: string): Promise<LocalSummaryStatus> {
  const check = async (code: string) => (await api()?.availability(options(code)).catch(() => null)) ?? 'unavailable';
  const status = await check(lang);
  if (status !== 'unavailable') return status;
  // English is always supported, so if it fails too, the computer or browser is the reason.
  return (await check('en')) === 'unavailable' ? 'no_device' : 'no_language';
}

const toPoints = (text: string): string[] =>
  text.split('\n').map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replaceAll('**', '').trim()).filter(Boolean);
const answerSchema = z.string().max(20_000).transform(toPoints).pipe(z.array(z.string()).min(1));

/** Checked for every part: an empty answer accepted here would leave a piece of the article out unnoticed. */
function readAnswer(answer: unknown): string[] {
  const parsed = answerSchema.safeParse(answer);
  if (!parsed.success) throw new Error('invalid_answer');
  return parsed.data;
}

function halves(parts: readonly string[]): [string[], string[]] {
  if (parts.length > 1) {
    const middle = Math.ceil(parts.length / 2);
    return [parts.slice(0, middle), parts.slice(middle)];
  }
  const text = parts[0]!;
  const half = Math.ceil(text.length / 2);
  const space = text.lastIndexOf(' ', half);
  const cut = space > 0 ? space : half;
  return [[text.slice(0, cut)], [text.slice(cut)]];
}

interface RunOptions {
  signal: AbortSignal;
  /** Given only when the reader has agreed to the download of several GB. Hears its progress. */
  download?: (percent: number) => void;
}

/** To download, call directly from the click: Chrome accepts it only while the click still counts. */
export async function summarizeLocally(paragraphs: readonly string[], lang: string, { signal, download }: RunOptions): Promise<string[]> {
  const summarizer = api();
  if (!summarizer) throw new Error('unavailable');
  // Asked again here because Chrome may have removed the model since the screen was drawn, and create() would fetch it unasked.
  if (!download && (await localSummaryStatus(lang)) !== 'available') throw new Error('needs_download');
  const model = await summarizer.create({
    ...options(lang), signal,
    monitor: (m) => m.addEventListener('downloadprogress', (e) => download?.(Math.round((e as ProgressEvent).loaded * 100))),
  });
  const condense = async (parts: readonly string[]): Promise<string[]> => {
    signal.throwIfAborted();
    const text = parts.join('\n\n');
    if ((await model.measureInputUsage(text, { signal })) <= model.inputQuota) return readAnswer(await model.summarize(text, { signal }));
    if (text.length < 2) throw new Error('too_long');
    const [first, second] = halves(parts);
    const merged = [...(await condense(first)), ...(await condense(second))];
    // Without this, a model that repeats its input would be asked forever.
    if (merged.join('\n\n').length >= text.length) throw new Error('too_long');
    return condense(merged);
  };
  try {
    return await condense(paragraphs);
  } finally {
    model.destroy();
  }
}
