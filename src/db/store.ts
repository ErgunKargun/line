import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { Backup } from '../core/backup';
import { BACKUP_FORMAT } from '../core/backup';
import { hash } from '../core/hash';
import { newReview, schedule } from '../core/srs';
import { addsPages, fromSyncValue, planJoin, syncBase, toSyncValue, type SyncBase, type SyncValue, type WordRecords } from '../core/sync';
import { normalize } from '../core/text';
import type {
  Definition, Direction, Encounter, EnrichmentState, FieldSource, Grade, ProviderErrorCode, Quote, ReviewLog, Sense, SenseStatus, Word,
} from '../core/types';

export interface NotebookEntry {
  word: Word;
  senses: Sense[];
  encounters: Encounter[];
}

interface TrashItem {
  id: string;
  at: number;
  words: Word[];
  senses: Sense[];
  encounters: Encounter[];
  reviews: ReviewLog[];
}

export interface UsageRecord {
  id: string;
  at: number;
  kind: 'word' | 'summary';
  model: string;
  promptTokens: number;
  completionTokens: number;
  /** Null when neither the provider nor the price list gave a figure. */
  costUsd: number | null;
}

export interface CacheRecord {
  key: string;
  at: number;
  value: unknown;
}

/** What the server and this device agreed on for one word. A word whose hash differs has changed here since. */
export interface SyncRecord {
  key: string;
  rev: number;
  hash: string;
  /** Null for a deleted word. */
  base: SyncBase | null;
}

export interface SyncChange {
  key: string;
  base: number;
  value: SyncValue | null;
  hash: string;
}

interface Schema extends DBSchema {
  words: { key: string; value: Word; indexes: { byKey: string } };
  senses: { key: string; value: Sense; indexes: { byWord: string } };
  encounters: { key: string; value: Encounter; indexes: { byWord: string; byDoc: string; byState: string } };
  reviews: { key: string; value: ReviewLog; indexes: { byWord: string } };
  trash: { key: string; value: TrashItem };
  cache: { key: string; value: CacheRecord; indexes: { byAt: number } };
  usage: { key: string; value: UsageRecord; indexes: { byAt: number } };
  sync: { key: string; value: SyncRecord };
  syncCursor: { key: string; value: string };
}

const NOTEBOOK = ['words', 'senses', 'encounters', 'reviews', 'trash'] as const;
type Tx = IDBPTransaction<Schema, (typeof NOTEBOOK)[number][], 'readwrite'>;

// Never equal to a real hash, which is always 16 characters.
const DELETED = 'deleted';
const CHANGED = 'changed';
const syncHash = (value: SyncValue | null): string => (value ? hash(JSON.stringify(value)) : DELETED);

export interface CaptureInput extends Direction {
  normalized: string;
  surface: string;
  lemma: string;
  docKey: string;
  docTitle: string;
  host: string;
  contextKey: string;
  sentence: string | null;
  quote: Quote | null;
}

export interface SenseInput {
  senseKey: string;
  translation: string | null;
  translationSource: FieldSource | null;
  definitions: Definition[];
  partOfSpeech: string | null;
  domain: string | null;
  alternatives: Array<{ translation: string; cue: string }>;
  metaSource: FieldSource | null;
}

export interface EncounterPatch {
  status: SenseStatus;
  contextNote?: Encounter['contextNote'];
  surfaceTranslation?: string | null;
  state: EnrichmentState;
  error?: ProviderErrorCode | null;
}

export const wordKey = (dir: Direction, normalized: string): string => `${dir.sourceLang}|${dir.targetLang}|${normalized}`;
export const manualSenseKey = (translation: string, lang: string): string => `t:${normalize(translation, lang)}`;

const TRASH_TTL = 24 * 3600_000;
const CACHE_LIMIT = 3000;

export class Store {
  private constructor(
    private readonly db: IDBPDatabase<Schema>,
    private readonly now: () => number,
  ) {}

  static async open(name = 'satir', now: () => number = Date.now): Promise<Store> {
    const db = await openDB<Schema>(name, 2, {
      upgrade(d, from) {
        if (from < 2) {
          d.createObjectStore('sync', { keyPath: 'key' });
          d.createObjectStore('syncCursor');
        }
        if (from >= 1) return;
        d.createObjectStore('words', { keyPath: 'id' }).createIndex('byKey', 'key', { unique: true });
        d.createObjectStore('senses', { keyPath: 'id' }).createIndex('byWord', 'wordId');
        const encounters = d.createObjectStore('encounters', { keyPath: 'id' });
        encounters.createIndex('byWord', 'wordId');
        encounters.createIndex('byDoc', 'docKey');
        encounters.createIndex('byState', 'enrichment.state');
        d.createObjectStore('reviews', { keyPath: 'id' }).createIndex('byWord', 'wordId');
        d.createObjectStore('trash', { keyPath: 'id' });
        d.createObjectStore('cache', { keyPath: 'key' }).createIndex('byAt', 'at');
        d.createObjectStore('usage', { keyPath: 'id' }).createIndex('byAt', 'at');
      },
      blocking(_current, _blocked, event) {
        (event.target as IDBDatabase).close();
      },
    });
    return new Store(db, now);
  }

  close(): void {
    this.db.close();
  }

  private write(): Tx {
    return this.db.transaction([...NOTEBOOK], 'readwrite');
  }

  // ---- capture -------------------------------------------------------------

  /** Records one deliberate selection. Runs in a single transaction so rapid repeats never split a word. */
  async capture(input: CaptureInput): Promise<{ word: Word; encounter: Encounter; isNewEncounter: boolean }> {
    const tx = this.write();
    const at = this.now();
    const key = wordKey(input, input.normalized);
    let word = await tx.objectStore('words').index('byKey').get(key);
    if (!word) {
      word = {
        id: crypto.randomUUID(), key, sourceLang: input.sourceLang, targetLang: input.targetLang, normalized: input.normalized,
        surface: input.surface, lemma: input.lemma, note: '', difficult: false, review: newReview(), createdAt: at, updatedAt: at,
      };
    }
    word = { ...word, updatedAt: at };
    await tx.objectStore('words').put(word);
    const siblings = await tx.objectStore('encounters').index('byWord').getAll(word.id);
    const found = siblings.find((enc) => enc.docKey === input.docKey && enc.contextKey === input.contextKey);
    const encounter: Encounter = found
      ? { ...found, selectionCount: found.selectionCount + 1, lastAt: at }
      : {
          id: crypto.randomUUID(), wordId: word.id, senseId: null, senseStatus: 'unresolved', docKey: input.docKey, docTitle: input.docTitle,
          host: input.host, surface: input.surface, contextKey: input.contextKey, sentence: input.sentence, quote: input.quote,
          contextNote: null, surfaceTranslation: null, selectionCount: 1,
          enrichment: { state: 'pending', error: null, attemptId: null }, createdAt: at, lastAt: at,
        };
    await tx.objectStore('encounters').put(encounter);
    await tx.done;
    return { word, encounter, isNewEncounter: !found };
  }

  // ---- reading -------------------------------------------------------------

  async entry(wordId: string): Promise<NotebookEntry | null> {
    const tx = this.db.transaction(['words', 'senses', 'encounters']);
    const [word, senses, encounters] = await Promise.all([
      tx.objectStore('words').get(wordId),
      tx.objectStore('senses').index('byWord').getAll(wordId),
      tx.objectStore('encounters').index('byWord').getAll(wordId),
    ]);
    return word ? { word, senses, encounters: encounters.sort((a, b) => b.lastAt - a.lastAt) } : null;
  }

  async entryByEncounter(encounterId: string): Promise<(NotebookEntry & { encounter: Encounter }) | null> {
    const enc = await this.db.get('encounters', encounterId);
    const entry = enc && (await this.entry(enc.wordId));
    const encounter = entry?.encounters.find((x) => x.id === encounterId);
    return entry && encounter ? { ...entry, encounter } : null;
  }

  async findWord(dir: Direction, normalized: string): Promise<Word | null> {
    return (await this.db.getFromIndex('words', 'byKey', wordKey(dir, normalized))) ?? null;
  }

  async all(): Promise<NotebookEntry[]> {
    const tx = this.db.transaction(['words', 'senses', 'encounters']);
    const [words, senses, encounters] = await Promise.all([
      tx.objectStore('words').getAll(), tx.objectStore('senses').getAll(), tx.objectStore('encounters').getAll(),
    ]);
    const map = new Map<string, NotebookEntry>(words.map((word) => [word.id, { word, senses: [], encounters: [] }]));
    for (const s of senses) map.get(s.wordId)?.senses.push(s);
    for (const enc of encounters) map.get(enc.wordId)?.encounters.push(enc);
    for (const entry of map.values()) entry.encounters.sort((a, b) => b.lastAt - a.lastAt);
    return [...map.values()].sort((a, b) => b.word.updatedAt - a.word.updatedAt);
  }

  async words(): Promise<Word[]> {
    return this.db.getAll('words');
  }

  async inDocument(docKey: string): Promise<Encounter[]> {
    return (await this.db.getAllFromIndex('encounters', 'byDoc', docKey)).sort((a, b) => b.lastAt - a.lastAt);
  }

  // ---- enrichment ----------------------------------------------------------

  /**
   * Attaches a meaning to an encounter. Returns false when the record was deleted, the user already chose a
   * meaning, or a newer attempt owns the encounter — a late answer must never win.
   */
  async applySense(encounterId: string, sense: SenseInput | null, patch: EncounterPatch, attemptId: string | null = null): Promise<boolean> {
    const tx = this.write();
    const encounters = tx.objectStore('encounters');
    const enc = await encounters.get(encounterId);
    if (!enc || enc.senseStatus === 'chosen' || enc.enrichment.attemptId !== attemptId) {
      await tx.done;
      return false;
    }
    const previous = enc.senseId;
    const senseId = sense ? await this.upsertSense(tx, enc.wordId, sense) : enc.senseId;
    await encounters.put({
      ...enc,
      senseId,
      senseStatus: senseId ? patch.status : 'unresolved',
      contextNote: patch.contextNote === undefined ? enc.contextNote : patch.contextNote,
      surfaceTranslation: patch.surfaceTranslation === undefined ? enc.surfaceTranslation : patch.surfaceTranslation,
      enrichment: { state: patch.state, error: patch.error ?? null, attemptId: patch.state === 'sent' ? attemptId : null },
    });
    if (previous && previous !== senseId) await this.dropUnusedSense(tx, previous);
    await tx.done;
    return true;
  }

  private async upsertSense(tx: Tx, wordId: string, input: SenseInput): Promise<string> {
    const senses = tx.objectStore('senses');
    const found = (await senses.index('byWord').getAll(wordId)).find((s) => s.senseKey === input.senseKey);
    const at = this.now();
    if (!found) {
      const id = crypto.randomUUID();
      await senses.put({ ...input, id, wordId, createdAt: at, updatedAt: at });
      return id;
    }
    // Known meaning: only fill gaps, so manual corrections survive regeneration.
    const langs = new Set(found.definitions.map((d) => d.lang));
    await senses.put({
      ...found,
      translation: found.translation ?? input.translation,
      translationSource: found.translation ? found.translationSource : input.translationSource,
      definitions: [...found.definitions, ...input.definitions.filter((d) => !langs.has(d.lang))],
      partOfSpeech: found.partOfSpeech ?? input.partOfSpeech,
      domain: found.domain ?? input.domain,
      alternatives: found.alternatives.length ? found.alternatives : input.alternatives,
      metaSource: found.metaSource ?? input.metaSource,
    });
    return found.id;
  }

  /** Removes a provider-made meaning nobody refers to. Anything the user typed stays. */
  private async dropUnusedSense(tx: Tx, senseId: string): Promise<void> {
    const sense = await tx.objectStore('senses').get(senseId);
    if (!sense || sense.translationSource === 'manual' || sense.definitions.some((d) => d.source === 'manual')) return;
    const used = await tx.objectStore('encounters').index('byWord').getAll(sense.wordId);
    if (!used.some((enc) => enc.senseId === senseId)) await tx.objectStore('senses').delete(senseId);
  }

  /** Marks the moment before a paid request. Returns false if another attempt is already out. */
  async markSent(encounterId: string, attemptId: string): Promise<boolean> {
    const tx = this.db.transaction('encounters', 'readwrite');
    const enc = await tx.store.get(encounterId);
    const free = Boolean(enc) && enc!.enrichment.state !== 'sent';
    if (free) await tx.store.put({ ...enc!, enrichment: { state: 'sent', error: null, attemptId } });
    await tx.done;
    return free;
  }

  async finishAttempt(encounterId: string, attemptId: string | null, state: EnrichmentState, error: ProviderErrorCode | null): Promise<boolean> {
    const tx = this.db.transaction('encounters', 'readwrite');
    const enc = await tx.store.get(encounterId);
    const mine = Boolean(enc) && enc!.enrichment.attemptId === attemptId;
    if (mine) await tx.store.put({ ...enc!, enrichment: { state, error, attemptId: null } });
    await tx.done;
    return mine;
  }

  /**
   * Called once when the worker starts. A request that was on its way when the worker died may have been
   * billed, so it becomes `uncertain` and waits for the user. Work that was never sent is returned to resume.
   */
  async recover(): Promise<string[]> {
    const tx = this.write();
    const encounters = tx.objectStore('encounters');
    for (const enc of await encounters.index('byState').getAll('sent')) {
      await encounters.put({ ...enc, enrichment: { state: 'uncertain', error: 'interrupted', attemptId: null } });
    }
    const pending = await encounters.index('byState').getAllKeys('pending');
    const limit = this.now() - TRASH_TTL;
    for (const item of await tx.objectStore('trash').getAll()) if (item.at < limit) await tx.objectStore('trash').delete(item.id);
    await tx.done;
    return pending;
  }

  /** Fills an empty translation from a local translator; never replaces existing text. */
  async fillTranslation(encounterId: string, translation: string, source: FieldSource): Promise<boolean> {
    const tx = this.write();
    const enc = await tx.objectStore('encounters').get(encounterId);
    const word = enc && (await tx.objectStore('words').get(enc.wordId));
    let changed = false;
    if (enc && word && enc.senseStatus !== 'chosen') {
      const senses = tx.objectStore('senses');
      const sense = enc.senseId ? await senses.get(enc.senseId) : undefined;
      if (sense && !sense.translation) {
        await senses.put({ ...sense, translation, translationSource: source, updatedAt: this.now() });
        changed = true;
      } else if (!sense) {
        const senseId = await this.upsertSense(tx, word.id, {
          senseKey: manualSenseKey(translation, word.targetLang), translation, translationSource: source, definitions: [], partOfSpeech: null,
          domain: null, alternatives: [], metaSource: null,
        });
        await tx.objectStore('encounters').put({ ...enc, senseId, senseStatus: 'general' });
        changed = true;
      }
    }
    await tx.done;
    return changed;
  }

  async addDefinition(encounterId: string, definition: Definition, partOfSpeech: string | null): Promise<void> {
    const tx = this.write();
    const enc = await tx.objectStore('encounters').get(encounterId);
    const sense = enc?.senseId ? await tx.objectStore('senses').get(enc.senseId) : undefined;
    if (enc && sense && !sense.definitions.some((d) => d.lang === definition.lang)) {
      await tx.objectStore('senses').put({ ...sense, definitions: [...sense.definitions, definition], partOfSpeech: sense.partOfSpeech ?? partOfSpeech });
      await tx.objectStore('encounters').put({ ...enc, enrichment: { ...enc.enrichment, state: enc.enrichment.state === 'partial' ? 'done' : enc.enrichment.state } });
    }
    await tx.done;
  }

  /** Drops an encounter that was refiled under another language pair and carries its count over. */
  async discard(encounterId: string, movedTo: string): Promise<void> {
    const tx = this.write();
    const encounters = tx.objectStore('encounters');
    const enc = await encounters.get(encounterId);
    const target = await encounters.get(movedTo);
    if (enc && target && enc.id !== target.id) {
      await encounters.put({ ...target, selectionCount: target.selectionCount - 1 + enc.selectionCount });
      await encounters.delete(enc.id);
      if (enc.senseId) await this.dropUnusedSense(tx, enc.senseId);
      const left = await encounters.index('byWord').count(enc.wordId);
      if (!left) {
        for (const s of await tx.objectStore('senses').index('byWord').getAll(enc.wordId)) await tx.objectStore('senses').delete(s.id);
        for (const id of await tx.objectStore('reviews').index('byWord').getAllKeys(enc.wordId)) await tx.objectStore('reviews').delete(id);
        await tx.objectStore('words').delete(enc.wordId);
      }
    }
    await tx.done;
  }

  // ---- user edits ----------------------------------------------------------

  async chooseSense(encounterId: string, choice: { senseId: string } | { sense: SenseInput }): Promise<boolean> {
    const tx = this.write();
    const enc = await tx.objectStore('encounters').get(encounterId);
    let ok = false;
    if (enc) {
      const senseId = 'senseId' in choice ? choice.senseId : await this.upsertSense(tx, enc.wordId, choice.sense);
      const sense = await tx.objectStore('senses').get(senseId);
      if (sense?.wordId === enc.wordId) {
        const changed = enc.senseId !== senseId;
        await tx.objectStore('encounters').put({
          ...enc, senseId, senseStatus: 'chosen',
          // A note written for the previous meaning would mislead.
          contextNote: changed ? null : enc.contextNote,
          surfaceTranslation: changed ? null : enc.surfaceTranslation,
          enrichment: { state: sense.translation && sense.definitions.length ? 'done' : 'partial', error: null, attemptId: null },
        });
        if (changed && enc.senseId) await this.dropUnusedSense(tx, enc.senseId);
        ok = true;
      }
    }
    await tx.done;
    return ok;
  }

  /** Manual correction of the meaning attached to an encounter. Creates one when nothing was found. */
  async editMeaning(encounterId: string, edit: { translation?: string; definition?: { lang: string; text: string } }): Promise<boolean> {
    const tx = this.write();
    const enc = await tx.objectStore('encounters').get(encounterId);
    const word = enc && (await tx.objectStore('words').get(enc.wordId));
    if (!enc || !word) {
      await tx.done;
      return false;
    }
    const senses = tx.objectStore('senses');
    const at = this.now();
    let sense = enc.senseId ? await senses.get(enc.senseId) : undefined;
    sense ??= {
      id: crypto.randomUUID(), wordId: word.id, senseKey: `m:${hash(`${enc.id}${at}`)}`, translation: null, translationSource: null,
      definitions: [], partOfSpeech: null, domain: null, alternatives: [], metaSource: null, createdAt: at, updatedAt: at,
    };
    if (edit.translation !== undefined) {
      const text = edit.translation.trim();
      sense = { ...sense, translation: text || null, translationSource: text ? 'manual' : null };
    }
    if (edit.definition) {
      const { lang } = edit.definition;
      const text = edit.definition.text.trim();
      const rest = sense.definitions.filter((d) => d.lang !== lang);
      sense = { ...sense, definitions: text ? [{ lang, text, source: 'manual' }, ...rest] : rest };
    }
    await senses.put({ ...sense, updatedAt: at });
    await tx.objectStore('encounters').put({
      ...enc, senseId: sense.id, senseStatus: 'chosen',
      enrichment: { state: sense.translation && sense.definitions.length ? 'done' : 'partial', error: null, attemptId: null },
    });
    await tx.objectStore('words').put({ ...word, updatedAt: at });
    await tx.done;
    return true;
  }

  async updateWord(wordId: string, patch: Partial<Pick<Word, 'note' | 'difficult'>>): Promise<boolean> {
    const tx = this.db.transaction('words', 'readwrite');
    const word = await tx.store.get(wordId);
    if (word) await tx.store.put({ ...word, ...patch, updatedAt: this.now() });
    await tx.done;
    return Boolean(word);
  }

  async review(wordId: string, grade: Grade): Promise<Word | null> {
    const tx = this.write();
    const word = await tx.objectStore('words').get(wordId);
    const at = this.now();
    let next: Word | null = null;
    if (word) {
      next = { ...word, review: schedule(word.review, grade, at) };
      await tx.objectStore('words').put(next);
      await tx.objectStore('reviews').put({ id: crypto.randomUUID(), wordId, grade, at });
    }
    await tx.done;
    return next;
  }

  // ---- delete & undo -------------------------------------------------------

  /** Moves a word, or only its encounters in one document, to the trash. Returns the undo id. */
  async remove(wordId: string, docKey: string | null = null): Promise<string | null> {
    const tx = this.write();
    const id = await this.removeIn(tx, wordId, (enc) => docKey === null || enc.docKey === docKey);
    await tx.done;
    return id;
  }

  /** Takes back the latest deliberate selection. */
  async undoCapture(encounterId: string): Promise<{ removed: boolean; undoId: string | null }> {
    const tx = this.write();
    const enc = await tx.objectStore('encounters').get(encounterId);
    let undoId: string | null = null;
    if (enc && enc.selectionCount > 1) await tx.objectStore('encounters').put({ ...enc, selectionCount: enc.selectionCount - 1 });
    else if (enc) undoId = await this.removeIn(tx, enc.wordId, (x) => x.id === encounterId);
    await tx.done;
    return { removed: undoId !== null, undoId };
  }

  private async removeIn(tx: Tx, wordId: string, match: (enc: Encounter) => boolean): Promise<string | null> {
    const word = await tx.objectStore('words').get(wordId);
    if (!word) return null;
    const encounters = await tx.objectStore('encounters').index('byWord').getAll(wordId);
    const senses = await tx.objectStore('senses').index('byWord').getAll(wordId);
    const gone = encounters.filter(match);
    const left = encounters.filter((enc) => !match(enc));
    if (left.length && !gone.length) return null;
    const orphaned = left.length ? senses.filter((s) => !left.some((enc) => enc.senseId === s.id) && gone.some((enc) => enc.senseId === s.id)) : senses;
    const reviews = left.length ? [] : await tx.objectStore('reviews').index('byWord').getAll(wordId);
    const item: TrashItem = { id: crypto.randomUUID(), at: this.now(), words: [word], senses: orphaned, encounters: gone, reviews };
    await tx.objectStore('trash').put(item);
    for (const enc of gone) await tx.objectStore('encounters').delete(enc.id);
    for (const s of orphaned) await tx.objectStore('senses').delete(s.id);
    for (const r of reviews) await tx.objectStore('reviews').delete(r.id);
    if (!left.length) await tx.objectStore('words').delete(wordId);
    return item.id;
  }

  async restore(undoId: string): Promise<boolean> {
    const tx = this.write();
    const item = await tx.objectStore('trash').get(undoId);
    if (item) {
      await this.merge(tx, item);
      await tx.objectStore('trash').delete(undoId);
    }
    await tx.done;
    return Boolean(item);
  }

  /** Adds records back, folding them into a word with the same key if one was created meanwhile. */
  private async merge(tx: Tx, data: Pick<TrashItem, 'words' | 'senses' | 'encounters' | 'reviews'>): Promise<{ added: number; updated: number }> {
    const result = { added: 0, updated: 0 };
    const words = tx.objectStore('words');
    const wordIds = new Map<string, string>();
    const senseIds = new Map<string, string>();
    for (const incoming of data.words) {
      const existing = await words.index('byKey').get(incoming.key);
      const collides = !existing && (await words.get(incoming.id));
      const id = existing?.id ?? (collides ? crypto.randomUUID() : incoming.id);
      wordIds.set(incoming.id, id);
      if (!existing) {
        await words.put({ ...incoming, id });
        result.added++;
      } else {
        const newer = incoming.updatedAt > existing.updatedAt ? incoming : existing;
        const reviewed = (incoming.review.lastAt ?? 0) > (existing.review.lastAt ?? 0) ? incoming.review : existing.review;
        await words.put({
          ...newer, id, review: reviewed, note: newer.note || existing.note || incoming.note,
          createdAt: Math.min(existing.createdAt, incoming.createdAt),
        });
        result.updated++;
      }
    }
    const senses = tx.objectStore('senses');
    for (const s of data.senses) {
      const wordId = wordIds.get(s.wordId) ?? s.wordId;
      const same = (await senses.index('byWord').getAll(wordId)).find((x) => x.senseKey === s.senseKey);
      const id = same?.id ?? ((await senses.get(s.id)) ? crypto.randomUUID() : s.id);
      senseIds.set(s.id, id);
      // A definition found later does not count as an edit, so with equal times the fuller record wins.
      const newer = !same || s.updatedAt > same.updatedAt || (s.updatedAt === same.updatedAt && s.definitions.length > same.definitions.length);
      if (newer) await senses.put({ ...s, id, wordId });
    }
    const encounters = tx.objectStore('encounters');
    for (const enc of data.encounters) {
      const wordId = wordIds.get(enc.wordId) ?? enc.wordId;
      const same = (await encounters.index('byWord').getAll(wordId)).find((x) => x.id === enc.id || (x.docKey === enc.docKey && x.contextKey === enc.contextKey));
      const id = same?.id ?? ((await encounters.get(enc.id)) ? crypto.randomUUID() : enc.id);
      // A request that was out when the record left may have been billed: never resend by itself.
      const enrichment = enc.enrichment.state === 'sent' ? { state: 'uncertain' as const, error: 'interrupted' as const, attemptId: null } : enc.enrichment;
      const senseId = enc.senseId && (senseIds.get(enc.senseId) ?? enc.senseId);
      if (!same) await encounters.put({ ...enc, id, wordId, senseId, enrichment });
      else {
        const page = same.docKey ? same : enc;
        await encounters.put({
          ...same, docKey: page.docKey, docTitle: page.docTitle, host: page.host, contextKey: page.contextKey, sentence: page.sentence, quote: page.quote,
          contextNote: page.contextNote, selectionCount: Math.max(same.selectionCount, enc.selectionCount),
        });
      }
    }
    const reviews = tx.objectStore('reviews');
    for (const r of data.reviews) {
      if (!(await reviews.get(r.id))) await reviews.put({ ...r, wordId: wordIds.get(r.wordId) ?? r.wordId });
    }
    return result;
  }

  async purgeSentences(): Promise<void> {
    const tx = this.write();
    for await (const cursor of tx.objectStore('encounters')) {
      await cursor.update({ ...cursor.value, sentence: null, quote: null });
    }
    await tx.objectStore('trash').clear();
    await tx.done;
  }

  // ---- backup --------------------------------------------------------------

  async exportAll(): Promise<Omit<Backup, 'settings'>> {
    const tx = this.db.transaction(['words', 'senses', 'encounters', 'reviews']);
    const [words, senses, encounters, reviews] = await Promise.all([
      tx.objectStore('words').getAll(), tx.objectStore('senses').getAll(), tx.objectStore('encounters').getAll(), tx.objectStore('reviews').getAll(),
    ]);
    return { app: 'satir', format: BACKUP_FORMAT, exportedAt: new Date(this.now()).toISOString(), words, senses, encounters, reviews };
  }

  async importAll(data: Pick<Backup, 'words' | 'senses' | 'encounters' | 'reviews'>): Promise<{ added: number; updated: number }> {
    const tx = this.write();
    const result = await this.merge(tx, {
      ...data,
      // An imported record must not trigger a request on its own.
      encounters: data.encounters.map((enc) =>
        enc.enrichment.state === 'pending' ? { ...enc, enrichment: { state: 'partial', error: null, attemptId: null } } : enc),
    });
    await tx.done;
    return result;
  }

  // ---- sync ----------------------------------------------------------------

  async syncCursor(): Promise<string> {
    return (await this.db.get('syncCursor', 'cursor')) ?? '0';
  }

  async setSyncCursor(cursor: string): Promise<void> {
    await this.db.put('syncCursor', cursor, 'cursor');
  }

  /** Forgets the account. The next sync joins this notebook with whatever the server holds. */
  async resetSync(): Promise<void> {
    const tx = this.db.transaction(['sync', 'syncCursor'], 'readwrite');
    await Promise.all([tx.objectStore('sync').clear(), tx.objectStore('syncCursor').clear()]);
    await tx.done;
  }

  /** Words added, edited or deleted here since the last sync. */
  async syncChanges(withPages: boolean): Promise<SyncChange[]> {
    const tx = this.db.transaction(['words', 'senses', 'encounters', 'reviews', 'sync']);
    const [words, senses, encounters, reviews, records] = await Promise.all([
      tx.objectStore('words').getAll(), tx.objectStore('senses').getAll(), tx.objectStore('encounters').getAll(), tx.objectStore('reviews').getAll(),
      tx.objectStore('sync').getAll(),
    ]);
    const known = new Map(records.map((r) => [r.key, r]));
    const all = new Map<string, WordRecords>(words.map((word) => [word.id, { word, senses: [], encounters: [], reviews: [] }]));
    for (const s of senses) all.get(s.wordId)?.senses.push(s);
    for (const enc of encounters) all.get(enc.wordId)?.encounters.push(enc);
    for (const r of reviews) all.get(r.wordId)?.reviews.push(r);
    const changes: SyncChange[] = [];
    for (const entry of all.values()) {
      const { key } = entry.word;
      const value = toSyncValue(entry, withPages);
      const record = known.get(key);
      known.delete(key);
      if (record?.hash !== syncHash(value)) changes.push({ key, base: record?.rev ?? 0, value, hash: syncHash(value) });
    }
    for (const { key, rev, hash: last } of known.values()) if (last !== DELETED) changes.push({ key, base: rev, value: null, hash: DELETED });
    return changes;
  }

  async markSynced(changes: ReadonlyArray<SyncChange & { rev: number }>): Promise<void> {
    const tx = this.db.transaction('sync', 'readwrite');
    for (const { key, rev, hash: sent, value } of changes) await tx.store.put({ key, rev, hash: sent, base: value && syncBase(value) });
    await tx.done;
  }

  /**
   * Takes over one word from another device. If it also changed here, both versions are joined and the result waits to
   * be sent; a word edited on one device and deleted on the other survives. Returns whether the notebook changed.
   */
  async applyRemote(item: { key: string; rev: number; value: SyncValue | null }, prefs: { withPages: boolean; storeSentences: boolean }): Promise<boolean> {
    const tx = this.db.transaction([...NOTEBOOK, 'sync'], 'readwrite');
    const record = await tx.objectStore('sync').get(item.key);
    if (record && item.rev <= record.rev) {
      await tx.done;
      return false;
    }
    const read = async (): Promise<WordRecords | null> => {
      const word = await tx.objectStore('words').index('byKey').get(item.key);
      if (!word) return null;
      const [senses, encounters, reviews] = await Promise.all([
        tx.objectStore('senses').index('byWord').getAll(word.id), tx.objectStore('encounters').index('byWord').getAll(word.id),
        tx.objectStore('reviews').index('byWord').getAll(word.id),
      ]);
      return { word, senses, encounters, reviews };
    };
    const local = await read();
    const edited = local !== null && syncHash(toSyncValue(local, prefs.withPages)) !== record?.hash;
    let agreed = CHANGED;
    if (!item.value) {
      if (local && !edited) await this.erase(tx as unknown as Tx, local);
      if (!edited) agreed = DELETED;
    } else {
      const incoming = fromSyncValue(item.value, local?.word.id ?? crypto.randomUUID(), local?.encounters ?? [], prefs.storeSentences);
      if (local && !edited) await this.erase(tx as unknown as Tx, local);
      if (local && edited && record?.base) await this.join(tx as unknown as Tx, local, incoming, record.base);
      else await this.merge(tx as unknown as Tx, { ...incoming, words: [incoming.word] });
      const now = await read();
      if (now && !edited) {
        const value = toSyncValue(now, prefs.withPages);
        if (!addsPages(value, item.value)) agreed = syncHash(value);
      }
    }
    await tx.objectStore('sync').put({ key: item.key, rev: item.rev, hash: agreed, base: item.value && syncBase(item.value) });
    await tx.done;
    return local !== null || item.value !== null;
  }

  /** Joins two versions that grew from the same one, keeping what each side changed by itself. */
  private async join(tx: Tx, local: WordRecords, incoming: WordRecords, base: SyncBase): Promise<void> {
    const plan = planJoin(base, local, incoming);
    const encounters = tx.objectStore('encounters');
    // A word without any record cannot be shown, so opposite deletions keep what is left.
    const added = incoming.encounters.filter((enc) => !plan.dropped.includes(enc.id));
    const left = new Set([...local.encounters.map((enc) => enc.id).filter((id) => !plan.gone.includes(id)), ...added.map((enc) => enc.id)]);
    if (left.size) for (const id of plan.gone) await encounters.delete(id);
    await this.merge(tx, { ...incoming, words: [incoming.word], encounters: left.size ? added : incoming.encounters });
    const word = await tx.objectStore('words').get(local.word.id);
    if (word) await tx.objectStore('words').put({ ...word, ...plan.word });
    const senses = await tx.objectStore('senses').index('byWord').getAll(local.word.id);
    for (const { encounter: theirs, senseKey } of plan.choices) {
      const mine = await encounters.get(theirs.id);
      if (!mine) continue;
      await encounters.put({
        ...mine, senseId: senses.find((s) => s.senseKey === senseKey)?.id ?? null, senseStatus: theirs.senseStatus,
        surfaceTranslation: theirs.surfaceTranslation, contextNote: theirs.contextNote,
      });
    }
    for (const s of senses) await this.dropUnusedSense(tx, s.id);
  }

  private async erase(tx: Tx, { word, senses, encounters, reviews }: WordRecords): Promise<void> {
    for (const s of senses) await tx.objectStore('senses').delete(s.id);
    for (const enc of encounters) await tx.objectStore('encounters').delete(enc.id);
    for (const r of reviews) await tx.objectStore('reviews').delete(r.id);
    await tx.objectStore('words').delete(word.id);
  }

  // ---- cache & usage -------------------------------------------------------

  async cached(key: string): Promise<unknown> {
    return (await this.db.get('cache', key))?.value;
  }

  async cache(key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction('cache', 'readwrite');
    await tx.store.put({ key, at: this.now(), value });
    let extra = (await tx.store.count()) - CACHE_LIMIT;
    for (let cursor = await tx.store.index('byAt').openCursor(); cursor && extra > 0; cursor = await cursor.continue(), extra--) await cursor.delete();
    await tx.done;
  }

  async clearCache(): Promise<void> {
    await this.db.clear('cache');
  }

  async addUsage(record: Omit<UsageRecord, 'id' | 'at'>): Promise<void> {
    await this.db.put('usage', { ...record, id: crypto.randomUUID(), at: this.now() });
  }

  async usage(): Promise<{ monthUsd: number; monthRequests: number; monthTokens: number; unknownCost: number; todayRequests: number }> {
    const now = new Date(this.now());
    const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const records = await this.db.getAllFromIndex('usage', 'byAt', IDBKeyRange.lowerBound(month));
    return {
      monthUsd: records.reduce((n, r) => n + (r.costUsd ?? 0), 0),
      monthRequests: records.length,
      monthTokens: records.reduce((n, r) => n + r.promptTokens + r.completionTokens, 0),
      unknownCost: records.filter((r) => r.costUsd === null).length,
      todayRequests: records.filter((r) => r.at >= today).length,
    };
  }
}
