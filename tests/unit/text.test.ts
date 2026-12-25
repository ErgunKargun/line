import { describe, expect, it } from 'vitest';
import { englishLemmas, expandSpan, matchTurkishStem, normalize, quoteAround, sentenceAround, snapToTokens, tokenize } from '../../src/core/text';

const token = (text: string, inside: string) => {
  const start = text.indexOf(inside);
  const s = snapToTokens(text, { start, end: start + inside.length })!;
  return text.slice(s.start, s.end);
};

describe('tokens', () => {
  it.each([
    ['The API is rate-limited now.', 'limited', 'rate-limited'],
    ['We use C++ here.', 'C', 'C++'],
    ['We use C# here.', 'C', 'C#'],
    ['Moved to .NET last year.', 'NET', '.NET'],
    ['Uses Node.js today.', 'Node', 'Node.js'],
    ['Slow I/O blocks.', 'O', 'I/O'],
    ['The TCP/IP stack', 'TCP', 'TCP/IP'],
    ["It doesn't matter", 'doesn', "doesn't"],
    ['API’nin yanıtı', 'API', 'API’nin'],
    ['It stops. Next one', 'stops', 'stops'],
    ['choose client/server today', 'client', 'client'],
    ['kuyruğunda bekler', 'kuyru', 'kuyruğunda'],
    ['a wait—then retry', 'wait', 'wait'],
  ])('%s → %s', (text, inside, expected) => expect(token(text, inside)).toBe(expected));

  it('uses the segmenter for scripts without spaces', () => {
    expect(tokenize('再試行の遅延を増やす', 'ja').length).toBeGreaterThan(3);
  });
  it('extends by one word', () => {
    const text = 'reach eventual consistency later';
    const start = text.indexOf('consistency');
    const span = expandSpan(text, { start, end: start + 11 }, 'left')!;
    expect(text.slice(span.start, span.end)).toBe('eventual consistency');
    expect(expandSpan('one', { start: 0, end: 3 }, 'right')).toBeNull();
  });
});

describe('sentences and quotes', () => {
  it('returns only the sentence around the selection', () => {
    const text = 'First one. Adding jitter helps. Last one.';
    const start = text.indexOf('jitter');
    const s = sentenceAround(text, { start, end: start + 6 });
    expect(text.slice(s.start, s.end)).toBe('Adding jitter helps.');
  });
  it('shortens a very long sentence but keeps the selection', () => {
    const text = `${'word '.repeat(200)}jitter ${'word '.repeat(200)}end.`;
    const start = text.indexOf('jitter');
    const s = sentenceAround(text, { start, end: start + 6 });
    expect(s.end - s.start).toBeLessThanOrEqual(300);
    expect(text.slice(s.start, s.end)).toContain('jitter');
  });
  it('keeps a few words on both sides', () => {
    const text = 'Adding jitter spreads retries.';
    expect(quoteAround(text, { start: 7, end: 13 })).toEqual({ prefix: 'Adding ', exact: 'jitter', suffix: ' spreads retries.' });
  });
});

describe('normalisation', () => {
  it('handles Turkish and English case separately', () => {
    expect(normalize('İSTEK', 'tr')).toBe('istek');
    expect(normalize('ISI', 'tr')).toBe('ısı');
    expect(normalize('INDEX', 'en')).toBe('index');
    expect(normalize('API’nin', 'tr')).toBe(normalize('API', 'tr'));
    expect(normalize("client's", 'en')).toBe('client');
  });
  it('offers English base forms', () => {
    expect(englishLemmas('retries')).toContain('retry');
    expect(englishLemmas('dropped')).toContain('drop');
    expect(englishLemmas('caching')).toContain('cache');
    expect(englishLemmas('race conditions')).toContain('race condition');
    expect(englishLemmas('status')).toEqual(['status']);
  });
  it.each([
    ['kuyrukta', 'kuyruk', 'locative'], ['kuyruktan', 'kuyruk', 'ablative'], ['kuyruğa', 'kuyruk', 'dative'], ['kuyruklar', 'kuyruk', null],
    ['kuyruğu', 'kuyruk', null], ['isteklerinde', 'istek', 'locative'], ['kuyruk', 'kuyruk', null],
  ])('%s comes from %s', (form, stem, c) => expect(matchTurkishStem(form, stem)?.grammaticalCase).toBe(c));
  it('rejects unrelated words with the same start', () => {
    expect(matchTurkishStem('kuyruklu', 'kuyruk')).toBeNull();
    expect(matchTurkishStem('gecikmesiz', 'gecikme')).toBeNull();
  });
});
