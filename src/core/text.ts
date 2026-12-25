/** Text handling shared by the page layer and the background. No DOM here. */

const WORD = String.raw`[\p{L}\p{N}\p{M}]+`;
// Joins: hyphen/apostrophe inside a word, short dotted suffix (Node.js, v2.1), short slash pairs (I/O, TCP/IP).
const TOKEN = new RegExp(
  String.raw`(?<![\p{L}\p{N}.])\.(?=[A-Z])${WORD}|${WORD}(?:(?:[-‐‑'’_]${WORD})|(?:\.(?:[a-z]{2,3}|\p{N}+)(?![\p{L}\p{N}])))*(?:\+\+|#(?![\p{L}\p{N}]))?`,
  'gu',
);
const SLASH_PAIR = /^[A-Z]{1,4}$/;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u;

export interface Span {
  start: number;
  end: number;
}
export interface Token extends Span {
  text: string;
}

export function tokenize(text: string, lang = 'en'): Token[] {
  if (UNSPACED.test(text)) {
    return [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)]
      .filter((s) => s.isWordLike)
      .map((s) => ({ text: s.segment, start: s.index, end: s.index + s.segment.length }));
  }
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const token = { text: m[0], start: m.index, end: m.index + m[0].length };
    const prev = out.at(-1);
    if (prev && token.start === prev.end + 1 && text[prev.end] === '/' && SLASH_PAIR.test(prev.text) && SLASH_PAIR.test(token.text)) {
      prev.text = text.slice(prev.start, token.end);
      prev.end = token.end;
    } else out.push(token);
  }
  return out;
}

/** Grows any selection to whole tokens so "rate-limited", "C++" and ".NET" stay intact. */
export function snapToTokens(text: string, span: Span, lang = 'en'): (Span & { count: number }) | null {
  const hit = tokenize(text, lang).filter((t) => t.end > span.start && t.start < span.end);
  const first = hit[0];
  const last = hit.at(-1);
  return first && last ? { start: first.start, end: last.end, count: hit.length } : null;
}

export function expandSpan(text: string, span: Span, side: 'left' | 'right', lang = 'en'): Span | null {
  const tokens = tokenize(text, lang);
  if (side === 'left') {
    const prev = tokens.filter((t) => t.end <= span.start).at(-1);
    return prev ? { start: prev.start, end: span.end } : null;
  }
  const next = tokens.find((t) => t.start >= span.end);
  return next ? { start: span.start, end: next.end } : null;
}

export const MAX_SENTENCE = 300;

/** The sentence around a span, shortened around the span when it is too long. */
export function sentenceAround(text: string, span: Span, lang = 'en'): Span {
  let start = 0;
  let end = text.length;
  for (const s of new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)) {
    const e = s.index + s.segment.length;
    if (s.index <= span.start && e > span.start) start = s.index;
    if (s.index < span.end && e >= span.end) {
      end = e;
      break;
    }
  }
  if (end - start > MAX_SENTENCE) {
    const room = Math.max(0, Math.floor((MAX_SENTENCE - (span.end - span.start)) / 2));
    const from = Math.max(start, span.start - room);
    const to = Math.min(end, span.end + room);
    start = from === start ? start : nextBoundary(text, from, span.start);
    end = to === end ? end : previousBoundary(text, to, span.end);
  }
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  return { start, end };
}

function nextBoundary(text: string, from: number, limit: number): number {
  const i = text.indexOf(' ', from);
  return i === -1 || i >= limit ? from : i + 1;
}
function previousBoundary(text: string, to: number, limit: number): number {
  const i = text.lastIndexOf(' ', to);
  return i <= limit ? to : i;
}

export const collapse = (text: string): string => text.replace(/\s+/gu, ' ').trim();

export const QUOTE_CONTEXT = 48;

export function quoteAround(text: string, span: Span): { prefix: string; exact: string; suffix: string } {
  const from = Math.max(0, span.start - QUOTE_CONTEXT);
  const to = Math.min(text.length, span.end + QUOTE_CONTEXT);
  return {
    prefix: text.slice(from === 0 ? 0 : nextBoundary(text, from, span.start), span.start),
    exact: text.slice(span.start, span.end),
    suffix: text.slice(span.end, to === text.length ? to : previousBoundary(text, to, span.end)),
  };
}

const baseLang = (lang: string): string => lang.toLowerCase().split('-')[0]!;

/** Case, apostrophe and whitespace folding. Turkish keeps İ/i and I/ı apart. */
export function normalize(surface: string, lang: string): string {
  let text = collapse(surface.normalize('NFC')).replace(/[’‘ʼ]/g, "'").replace(/[‐‑]/g, '-');
  // "API'nin" → "API", "client's" → "client"
  if (baseLang(lang) === 'tr') text = text.replace(/'\p{L}{1,8}$/u, '');
  if (baseLang(lang) === 'en') text = text.replace(/'s$|(?<=s)'$/i, '');
  return text.toLocaleLowerCase(baseLang(lang));
}

const IRREGULAR: Record<string, string> = {
  children: 'child', people: 'person', men: 'man', women: 'woman', feet: 'foot', indices: 'index', vertices: 'vertex',
  matrices: 'matrix', criteria: 'criterion', phenomena: 'phenomenon', analyses: 'analysis', ran: 'run', wrote: 'write',
  written: 'write', built: 'build', sent: 'send', kept: 'keep', held: 'hold', lost: 'lose', made: 'make', took: 'take',
  taken: 'take', gave: 'give', given: 'give', went: 'go', gone: 'go', came: 'come', became: 'become', began: 'begin',
  begun: 'begin', broke: 'break', broken: 'break', chose: 'choose', chosen: 'choose', drew: 'draw', drawn: 'draw',
  fell: 'fall', fallen: 'fall', grew: 'grow', grown: 'grow', knew: 'know', known: 'know', meant: 'mean', met: 'meet',
  paid: 'pay', said: 'say', saw: 'see', seen: 'see', sought: 'seek', spent: 'spend', stood: 'stand', threw: 'throw',
  thrown: 'throw', thought: 'think', told: 'tell', understood: 'understand', brought: 'bring', caught: 'catch',
};

/** Possible English base forms, most literal first. The caller keeps the first one a dictionary knows. */
export function englishLemmas(normalized: string): string[] {
  const cut = Math.max(normalized.lastIndexOf(' '), normalized.lastIndexOf('-')) + 1;
  const head = normalized.slice(0, cut);
  const w = normalized.slice(cut);
  const out = [w];
  const push = (s: string) => s.length > 1 && !out.includes(s) && out.push(s);
  if (IRREGULAR[w]) push(IRREGULAR[w]);
  if (w.endsWith('ies')) push(w.slice(0, -3) + 'y');
  if (/(s|x|z|ch|sh|o)es$/.test(w)) push(w.slice(0, -2));
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) push(w.slice(0, -1));
  if (w.endsWith('ied')) push(w.slice(0, -3) + 'y');
  for (const suffix of ['ed', 'ing', 'er', 'est']) {
    if (!w.endsWith(suffix) || w.length - suffix.length < 3) continue;
    const stem = w.slice(0, -suffix.length);
    push(stem);
    push(stem + 'e');
    if (/([bdfgklmnprtvz])\1$/.test(stem)) push(stem.slice(0, -1));
  }
  return out.map((s) => head + s);
}

const TR_CASE = String.raw`(?:n?[dt][ae]n|n?[dt][ae]|y?l[ae]|n?[ıiuü]n|[yn]?[ıiuü]|[yn]?[ae]|c[ae])`;
const TR_SUFFIX = new RegExp(
  String.raw`^(?<plural>l[ae]r)?(?<poss>[ıiuü]m[ıiuü]z|[ıiuü]n[ıiuü]z|[ıiuü]m|[ıiuü]n|s?[ıiuü])??(?<case>${TR_CASE})?(?:ki)?$`,
  'u',
);

export type TurkishCase = 'locative' | 'ablative' | 'dative' | null;

/** Checks whether an inflected Turkish form can come from a stem, including k→ğ, ç→c, t→d, p→b softening. */
export function matchTurkishStem(form: string, stem: string): { plural: boolean; grammaticalCase: TurkishCase } | null {
  const softened: Record<string, string> = { k: 'ğ', ç: 'c', t: 'd', p: 'b' };
  const stems = [stem];
  const soft = softened[stem.at(-1)!];
  if (soft) stems.push(stem.slice(0, -1) + soft);
  for (const s of stems) {
    if (!form.startsWith(s)) continue;
    const rest = form.slice(s.length).replace(/^'/, '');
    // A softened consonant only appears before a vowel.
    if (s !== stem && !/^[aeıioöuü]/.test(rest)) continue;
    const m = TR_SUFFIX.exec(rest);
    if (!m) continue;
    const c = m.groups?.case ?? '';
    const grammaticalCase: TurkishCase = /[dt][ae]n$/.test(c) ? 'ablative' : /[dt][ae]$/.test(c) ? 'locative' : /^[yn]?[ae]$/.test(c) ? 'dative' : null;
    return { plural: Boolean(m.groups?.plural), grammaticalCase };
  }
  return null;
}

const TR_VERB = /^(?:y?[ae]bil)?(?:m[aeıiuü])?(?:[ıiuü]?yor|[dt][ıiuü]|m[ıiuü]ş|y?[ae]c[ae][kğ]|[ıiuüae]?r|z|m[ae]l[ıi]|s[ae]|y?[ıiuü]p|y?[ae]r[ae]k|m[ae]|[dt][ıiuü][kğ]|y?[ae]n)\p{L}*$/u;

/** Infinitives an inflected Turkish verb can come from for a given stem, e.g. "gidiyor" + "gid" → "gitmek". */
export function matchTurkishVerb(form: string, stem: string): string[] {
  if (!form.startsWith(stem) || !TR_VERB.test(form.slice(stem.length))) return [];
  const ending = /[aıou][^aeıioöuü]*$/.test(stem) ? 'mak' : 'mek';
  const stems = stem.endsWith('d') ? [stem, stem.slice(0, -1) + 't'] : [stem];
  // The vowel before -iyor narrows: "başlıyor" ← "başla".
  if (/^yor/.test(form.slice(stem.length)) && /[ıiuü]$/.test(stem)) stems.push(stem.slice(0, -1) + (ending === 'mak' ? 'a' : 'e'));
  return stems.map((s) => s + ending);
}

export function pluralizeEnglish(term: string): string {
  if (/[^aeiou]y$/.test(term)) return term.slice(0, -1) + 'ies';
  return /(s|x|z|ch|sh)$/.test(term) ? term + 'es' : term + 's';
}
