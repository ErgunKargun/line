import { describe, expect, it } from 'vitest';
import { GLOSSARY } from '../../src/data/glossary';
import { findInGlossary, rankByContext, suggestPhrase } from '../../src/providers/glossary';

const best = (surface: string, sentence: string, lang = 'en') => {
  const hit = findInGlossary(surface, lang)!;
  const r = rankByContext(hit.entries, surface, sentence, lang);
  return { id: r.ranked[0]!.id, matched: r.matched, hit };
};

describe('bundled glossary', () => {
  it('has at least 40 complete entries with unique ids', () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(40);
    expect(new Set(GLOSSARY.map((g) => g.id)).size).toBe(GLOSSARY.length);
    for (const g of GLOSSARY) {
      expect(g.tr && g.trDef && g.cues.length, g.id).toBeTruthy();
      expect(g.enDef.split(' ').length, g.id).toBeLessThanOrEqual(25);
      expect(g.enDef, g.id).toMatch(/^[A-Z].*\.$/);
    }
  });
  it('finds every entry from its own headword', () => {
    for (const g of GLOSSARY) {
      expect(findInGlossary(g.en, 'en')?.entries, g.en).toContain(g);
      for (const term of g.trTerms ?? [g.tr]) expect(findInGlossary(term, 'tr')?.entries, term).toContain(g);
    }
  });
  it('separates two meanings by their sentence', () => {
    expect(best('jitter', 'Adding jitter spreads retries over time.')).toMatchObject({ id: 'jitter.retry', matched: true });
    expect(best('jitter', 'High network jitter made the call sound choppy')).toMatchObject({ id: 'jitter.network', matched: true });
    expect(best('jitter', 'We measured jitter again.').matched).toBe(false);
  });
  it('reads inflected Turkish', () => {
    const r = best('kuyrukta', 'İstekler kuyrukta bekliyor.', 'tr');
    expect(r).toMatchObject({ id: 'queue', matched: true });
    expect(r.hit).toMatchObject({ lemma: 'kuyruk', surfaceTranslation: 'in the queue' });
  });
  it('keeps multi-word and hyphenated terms whole', () => {
    expect(findInGlossary('at least once', 'en')?.lemma).toBe('at least once');
    expect(findInGlossary('rate-limited', 'en')?.lemma).toBe('rate-limited');
    expect(findInGlossary('retry storms', 'en')?.lemma).toBe('retry storm');
    expect(findInGlossary('write ahead log', 'en')?.lemma).toBe('write-ahead log');
  });
  it('suggests the longer phrase around a word', () => {
    expect(suggestPhrase('consistency', 'Replicas reach eventual consistency later.', 'en')).toBe('eventual consistency');
    expect(suggestPhrase('jitter', 'Adding jitter spreads retries.', 'en')).toBeNull();
  });
});
