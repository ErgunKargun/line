import { describe, expect, it } from 'vitest';
import { contentHash, splitSections, withIds } from '../../src/core/article';
import { csvCell } from '../../src/core/csv';
import { fold } from '../../src/core/filter';
import { catalogs } from '../../src/core/i18n';
import { detectSource, flippedDirection, learningLangOf, primaryLang, targetFor } from '../../src/core/language';
import { parseSettings } from '../../src/core/settings';
import { AGAIN_DELAY, DAY, learningStatus, newReview, schedule } from '../../src/core/srs';
import { cleanUrl, isBlocked, parseHostRule } from '../../src/core/url';
import { DARK, LIGHT } from '../../src/ui/tokens';

const prefs = { nativeLang: 'tr', learningLangs: ['en', 'id'], activeLearning: 'en' };

describe('direction', () => {
  it('goes to the native language from any language being learned', () => {
    expect(targetFor('en', prefs)).toBe('tr');
    expect(targetFor('id', prefs)).toBe('tr');
    expect(targetFor('de', prefs)).toBe('tr');
    expect(targetFor('tr', prefs)).toBe('en');
  });
  it('writes definitions in the language being learned', () => {
    expect(learningLangOf({ sourceLang: 'id', targetLang: 'tr' }, prefs)).toBe('id');
    expect(learningLangOf({ sourceLang: 'tr', targetLang: 'en' }, prefs)).toBe('en');
    expect(learningLangOf({ sourceLang: 'tr', targetLang: 'id' }, prefs)).toBe('id');
  });
  it('offers the opposite reading', () => {
    expect(flippedDirection({ sourceLang: 'tr', targetLang: 'en' }, prefs)).toEqual({ sourceLang: 'en', targetLang: 'tr' });
    expect(flippedDirection({ sourceLang: 'en', targetLang: 'tr' }, prefs)).toEqual({ sourceLang: 'tr', targetLang: 'en' });
  });
  it('combines page, sentence and term', () => {
    const tr = 'Bu durumda servis bir retry gönderir ve sonuç değişmez.';
    expect(detectSource({ surface: 'retry', sentence: tr, declared: 'tr', detected: 'tr' })).toBe('en');
    expect(detectSource({ surface: 'servis', sentence: tr, declared: 'en', detected: null })).toBe('tr');
    expect(detectSource({ surface: 'thorough', sentence: 'It is a thorough look at the code.', declared: null, detected: null })).toBe('en');
    expect(detectSource({ surface: 'antrean', sentence: 'Pesan disimpan dalam antrean untuk konsumen yang siap.', declared: 'id', detected: null })).toBe('id');
  });
  it('reads BCP 47 tags', () => {
    expect(primaryLang('en-GB')).toBe('en');
    expect(primaryLang('zh_Hant_TW')).toBe('zh');
    expect(primaryLang('??')).toBeNull();
  });
});

describe('addresses', () => {
  it('drops credentials, trackers, secrets and fragments', () => {
    expect(cleanUrl('https://u:p@a.com/post?id=3&utm_source=x&access_token=abc&session=1#part')).toBe('https://a.com/post?id=3');
    expect(cleanUrl('https://a.com/app#/docs/1')).toBe('https://a.com/app#/docs/1');
  });
  it('blocks chosen and sensitive hosts, including subdomains', () => {
    expect(isBlocked('https://blog.a.com/x', ['a.com'])).toBe('user');
    expect(isBlocked('https://nota.com/x', ['a.com'])).toBeNull();
    expect(isBlocked('https://mail.google.com/', [])).toBe('sensitive');
    expect(isBlocked('https://login.example.com/', [])).toBe('sensitive');
    expect(isBlocked('https://netbank.example.com/', [])).toBe('sensitive');
    expect(isBlocked('https://example.com/login', [])).toBeNull();
  });
  it('accepts hosts typed in several ways', () => {
    expect(parseHostRule('https://Example.com/a')).toBe('example.com');
    expect(parseHostRule('*.example.com')).toBe('example.com');
    expect(parseHostRule('not a host')).toBeNull();
  });
});

describe('review schedule (fixed clock)', () => {
  const now = Date.UTC(2026, 0, 1);
  it('climbs 1, 3, 7, 16, 35, 90 days', () => {
    let state = newReview();
    const days: number[] = [];
    for (let i = 0; i < 7; i++) {
      state = schedule(state, 'good', now);
      days.push((state.dueAt! - now) / DAY);
    }
    expect(days).toEqual([1, 3, 7, 16, 35, 90, 90]);
    expect(learningStatus(state)).toBe('learned');
  });
  it('halves the wait when hard and keeps the step', () => {
    const state = schedule({ ...newReview(), step: 4, reps: 4 }, 'hard', now);
    expect(state.step).toBe(4);
    expect(state.dueAt).toBe(now + 8 * DAY);
  });
  it('starts over when forgotten', () => {
    const state = schedule({ ...newReview(), step: 5, reps: 5 }, 'again', now);
    expect(state).toMatchObject({ step: 0, lapses: 1, dueAt: now + AGAIN_DELAY });
  });
});

describe('article blocks', () => {
  const block = (kind: 'heading' | 'paragraph', text: string) => ({ kind, text });
  it('gives stable ids that depend on text only', () => {
    const a = withIds([block('paragraph', 'One'), block('paragraph', 'Two'), block('paragraph', 'One')]);
    const b = withIds([block('heading', 'New'), block('paragraph', 'Two')]);
    expect(a[1]!.id).toBe(b[1]!.id);
    expect(new Set(a.map((x) => x.id)).size).toBe(3);
    expect(contentHash(a)).not.toBe(contentHash(b));
  });
  it('splits at section borders and loses nothing', () => {
    const blocks = withIds([block('heading', 'A'), block('paragraph', 'x'.repeat(60)), block('heading', 'B'), block('paragraph', 'y'.repeat(60)), block('paragraph', 'z'.repeat(60))]);
    const parts = splitSections(blocks, 100);
    expect(parts.flat()).toEqual(blocks);
    expect(parts.map((p) => p[0]!.text[0])).toEqual(['A', 'B', 'z']);
  });
});

describe('small things that break exports and pages', () => {
  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(-1)).toBe('-1');
  });
  it('folds Turkish and English case for search', () => {
    expect(fold('İSTEK')).toBe(fold('istek'));
    expect(fold('Index')).toBe(fold('INDEX'));
    expect(fold('gecikmesındeki')).toBe(fold('gecikmesindeki'));
  });
  it('repairs inconsistent settings', () => {
    const s = parseSettings({ nativeLang: 'tr', learningLangs: ['tr', 'en'], activeLearning: 'de', cardFields: [{ id: 'translation', visible: false }] });
    expect(s.learningLangs).toEqual(['en']);
    expect(s.activeLearning).toBe('en');
    expect(s.cardFields).toHaveLength(6);
    expect(s.cardFields[0]).toEqual({ id: 'translation', visible: false });
  });
  it('has the same placeholders in both interface languages', () => {
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(catalogs.tr) as Array<keyof typeof catalogs.tr>) {
      expect(catalogs.en[key], key).toBeTruthy();
      expect(names(catalogs.en[key]), key).toEqual(names(catalogs.tr[key]));
    }
  });
  it('keeps text contrast at AA', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const c of [LIGHT, DARK]) {
      for (const bg of [c.paper, c.quiet, c.accentSoft]) for (const fg of [c.ink, c.muted, c.accent, c.warn]) expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.onAccent, c.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
