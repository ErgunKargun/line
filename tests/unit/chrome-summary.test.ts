import { afterEach, describe, expect, it, vi } from 'vitest';
import { localSummaryStatus, summarizeLocally } from '../../src/providers/chrome-summary';

/** Stand-in for Chrome's API: one input unit per character, keeps the first word of every input line. */
function fakeSummarizer({ quota = Infinity, languages = ['en'], summarize }: { quota?: number; languages?: string[]; summarize?: (text: string) => string } = {}) {
  const inputs: string[] = [];
  const destroy = vi.fn();
  const create = vi.fn(async () => ({
    inputQuota: quota,
    measureInputUsage: async (text: string) => text.length,
    summarize: async (text: string) => {
      inputs.push(text);
      return summarize ? summarize(text) : text.split('\n').filter(Boolean).map((l) => `* ${l.replace(/^\W+/, '').split(' ')[0]}`).join('\n');
    },
    destroy,
  }));
  vi.stubGlobal('Summarizer', { availability: async (o: { outputLanguage: string }) => (languages.includes(o.outputLanguage) ? 'available' : 'unavailable'), create });
  return { inputs, destroy, create };
}
afterEach(() => vi.unstubAllGlobals());
const signal = () => new AbortController().signal;

describe('on-device summary', () => {
  it('tells an unsupported language from an unsuitable computer', async () => {
    expect(await localSummaryStatus('en')).toBe('no_device');
    fakeSummarizer();
    expect(await localSummaryStatus('en')).toBe('available');
    expect(await localSummaryStatus('tr')).toBe('no_language');
    fakeSummarizer({ languages: [] });
    expect(await localSummaryStatus('tr')).toBe('no_device');
  });

  it('asks for the language of the article and returns plain points', async () => {
    const fake = fakeSummarizer({ summarize: () => '* First point.\n\n- **Second** point.\n3. 2.5 ms is enough.\n' });
    expect(await summarizeLocally(['Some text.'], 'en', { signal: signal() })).toEqual(['First point.', 'Second point.', '2.5 ms is enough.']);
    expect(fake.create).toHaveBeenCalledWith(expect.objectContaining({ expectedInputLanguages: ['en'], outputLanguage: 'en' }));
    expect(fake.destroy).toHaveBeenCalled();
  });

  it('downloads nothing until the reader has agreed', async () => {
    const seen: number[] = [];
    const create = vi.fn(async (o: { monitor: (m: EventTarget) => void }) => {
      const events = new EventTarget();
      o.monitor(events);
      for (const loaded of [0, 0.4, 1]) events.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded }));
      return { inputQuota: Infinity, measureInputUsage: async () => 1, summarize: async () => '* Point', destroy() {} };
    });
    const answer = (status: string) => vi.stubGlobal('Summarizer', { availability: async () => status, create });
    for (const status of ['downloadable', 'downloading', 'unavailable']) {
      answer(status);
      await expect(summarizeLocally(['Text.'], 'en', { signal: signal() })).rejects.toThrow('needs_download');
    }
    expect(create).not.toHaveBeenCalled();

    answer('downloadable');
    const run = summarizeLocally(['Text.'], 'en', { signal: signal(), download: (percent) => seen.push(percent) });
    // Chrome accepts the download only while the click still counts, so nothing may be awaited before it.
    expect(create).toHaveBeenCalledTimes(1);
    expect(await run).toEqual(['Point']);
    expect(seen).toEqual([0, 40, 100]);
  });

  it('covers a text that does not fit from beginning to end', async () => {
    const fake = fakeSummarizer({ quota: 60 });
    const points = await summarizeLocally(['alpha', 'beta', 'gamma', 'delta'].map((w) => `${w} ${'x'.repeat(30)}`), 'en', { signal: signal() });
    expect(points).toEqual(['alpha', 'beta', 'gamma', 'delta']);
    expect(fake.inputs.every((t) => t.length <= 60)).toBe(true);
  });

  it('splits a single paragraph that is too long', async () => {
    const fake = fakeSummarizer({ quota: 60 });
    await summarizeLocally([`start ${'word '.repeat(30)}end`], 'en', { signal: signal() });
    expect(fake.inputs.every((t) => t.length <= 60)).toBe(true);
    expect(fake.inputs.join(' ')).toContain('end');
  });

  it('gives up instead of looping when summaries do not get shorter', async () => {
    const fake = fakeSummarizer({ quota: 60, summarize: (t) => t });
    await expect(summarizeLocally(['a'.repeat(50), 'b'.repeat(50)], 'en', { signal: signal() })).rejects.toThrow('too_long');
    expect(fake.destroy).toHaveBeenCalled();
  });

  it('stops between parts when cancelled', async () => {
    const abort = new AbortController();
    const fake = fakeSummarizer({ quota: 60, summarize: () => { abort.abort(); return '* x'; } });
    await expect(summarizeLocally(['a'.repeat(50), 'b'.repeat(50)], 'en', { signal: abort.signal })).rejects.toThrow();
    expect(fake.inputs).toHaveLength(1);
  });

  it('fails instead of silently leaving out a part of the text', async () => {
    fakeSummarizer({ quota: 60, summarize: (t) => (t.startsWith('alpha') ? '\n' : '* beta') });
    await expect(summarizeLocally([`alpha ${'x'.repeat(40)}`, `beta ${'x'.repeat(40)}`], 'en', { signal: signal() })).rejects.toThrow('invalid_answer');
  });

  it('rejects an answer that is not text', async () => {
    fakeSummarizer({ summarize: () => ({ points: [] }) as unknown as string });
    await expect(summarizeLocally(['Some text.'], 'en', { signal: signal() })).rejects.toThrow('invalid_answer');
  });

  it('treats an empty answer as a failure', async () => {
    fakeSummarizer({ summarize: () => ' \n' });
    await expect(summarizeLocally(['Some text.'], 'en', { signal: signal() })).rejects.toThrow('invalid_answer');
  });
});
