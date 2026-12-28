import { z } from 'zod';
import type { Block } from './core/article';
import { PROVIDER_IDS } from './core/online-providers';
import type { ReaderSettings } from './core/settings';
import type { SummaryDraft } from './core/summary';
import type { CardModel, Quote } from './core/types';

const id = z.string().min(1).max(100);
const lang = z.string().regex(/^[a-z]{2,3}$/);
const direction = z.object({ sourceLang: lang, targetLang: lang });
const url = z.string().max(8000).regex(/^https?:\/\//);

export const selectionSchema = z.object({
  surface: z.string().trim().min(1).max(160),
  sentence: z.string().max(700).nullable(),
  quote: z.object({ prefix: z.string().max(200), exact: z.string().max(200), suffix: z.string().max(200) }).nullable(),
  declaredLang: z.string().max(40).nullable(),
  detectedLang: z.string().max(40).nullable(),
  url,
  title: z.string().max(500),
  direction: direction.optional(),
});

const liveSentence = z.string().max(700).nullable();

/** Requests a page script may make. Everything is checked again in the background. */
export const readerRequest = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), url, title: z.string().max(500), instance: id }),
  z.object({ type: z.literal('save'), selection: selectionSchema, replaces: id.optional() }),
  z.object({ type: z.literal('preview'), selection: selectionSchema }),
  z.object({ type: z.literal('card'), encounterId: id.nullable(), wordId: id }),
  z.object({ type: z.literal('undo-capture'), encounterId: id }),
  z.object({ type: z.literal('restore'), undoId: id }),
  z.object({ type: z.literal('choose'), encounterId: id, ref: z.string().max(120), liveSentence }),
  z.object({ type: z.literal('redirect'), encounterId: id, direction, liveSentence }),
  z.object({ type: z.literal('edit-meaning'), encounterId: id, translation: z.string().max(400).optional(), definition: z.object({ lang, text: z.string().max(1000) }).optional() }),
  z.object({ type: z.literal('retry'), encounterId: id, liveSentence }),
  z.object({ type: z.literal('cancel'), encounterId: id }),
  z.object({ type: z.literal('open-panel') }),
  z.object({ type: z.literal('still-reading') }),
]);
export type ReaderRequest = z.infer<typeof readerRequest>;

/** Extra requests only the extension's own pages may make. */
export const panelRequest = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tab-state'), tabId: z.number().int() }),
  z.object({ type: z.literal('activate-tab'), tabId: z.number().int() }),
  z.object({ type: z.literal('site-granted'), tabId: z.number().int() }),
  z.object({ type: z.literal('remove-word'), wordId: id, docKey: z.string().max(8000).nullable() }),
  z.object({ type: z.literal('update-word'), wordId: id, note: z.string().max(20_000).optional(), difficult: z.boolean().optional() }),
  z.object({ type: z.literal('review'), wordId: id, grade: z.enum(['again', 'hard', 'good']) }),
  z.object({ type: z.literal('fill-translation'), encounterId: id, translation: z.string().max(400) }),
  z.object({ type: z.literal('to-page'), tabId: z.number().int(), command: z.unknown() }),
  z.object({ type: z.literal('import'), json: z.string() }),
  z.object({ type: z.literal('purge-sentences') }),
  z.object({ type: z.literal('clear-cache') }),
  z.object({ type: z.literal('load-models'), provider: z.enum(PROVIDER_IDS) }),
  z.object({ type: z.literal('summarize'), tabId: z.number().int(), scope: z.enum(['article', 'selection']), contentHash: z.string().max(64) }),
  z.object({ type: z.literal('cancel-summary'), key: z.string().max(500) }),
  z.object({ type: z.enum(['account', 'sign-in', 'sync-now', 'sign-out', 'delete-account']) }),
]);
export type PanelRequest = z.infer<typeof panelRequest>;

export type Reply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

export interface Mark {
  encounterId: string;
  wordId: string;
  surface: string;
  quote: Quote | null;
  step: number;
}
export interface KnownWord {
  wordId: string;
  normalized: string;
  sourceLang: string;
  step: number;
}

export interface HelloReply {
  docKey: string;
  settings: ReaderSettings;
  marks: Mark[];
  known: KnownWord[];
}

/** Background → page. */
export type PageCommand =
  | { type: 'stop' }
  | { type: 'settings' }
  | { type: 'word-changed'; docKey: string; wordId: string; known: KnownWord | null; marks: Mark[]; cards: CardModel[] }
  | { type: 'add-selection' }
  | { type: 'next-mark' }
  | { type: 'scroll-to'; encounterId: string }
  | { type: 'scroll-to-block'; blockId: string }
  | { type: 'extract'; scope: 'article' | 'selection' };

export type ScrollResult = 'found' | 'ambiguous' | 'missing';

export interface ExtractReply {
  title: string;
  lang: string | null;
  blocks: Block[];
  quality: 'ok' | 'thin' | 'gated';
}

/** Background → extension pages. */
export type PanelEvent = { event: 'account' } | { event: 'words'; wordId: string | null } | { event: 'tab'; tabId: number } | { event: 'summary'; key: string; draft: SummaryDraft };

/** The signed-in account without its session token. */
export interface AccountState {
  email: string;
  paidUntil: number | null;
  syncedAt: number | null;
  skipped: number;
  error: 'offline' | 'no_permission' | 'cancelled' | 'signed_out' | 'plan_required' | 'notebook_full' | 'newer_format' | 'server_down' | null;
}

export interface TabState {
  status: 'active' | 'inactive' | 'blocked' | 'sensitive' | 'unsupported';
  /** Null when Chrome does not reveal the address to the extension yet. */
  origin: string | null;
  hasSiteAccess: boolean;
  docKey: string | null;
  title: string | null;
}
