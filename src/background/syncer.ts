import type { AccountErrorCode } from '../core/account';
import type { Settings } from '../core/settings';
import { syncValue } from '../core/sync';
import type { Store, SyncChange } from '../db/store';
import { AccountError, deleteAccount, getProfile, pull, push, signIn, signOut } from '../providers/account';
import type { Account } from './settings-store';

// Below the server's limits of 100 words, 1 MB a request and 200 000 characters a word.
const MAX_ITEMS = 100;
const MAX_BYTES = 900_000;
const MAX_ITEM = 190_000;
const ROUNDS = 5;
const DELAY = 4000;
// A little under the reader's five-minute signal, so no signal comes too early.
const STALE = 4 * 60_000;

export interface SyncDeps {
  store: Store;
  settings: () => Promise<Settings>;
  load: () => Promise<Account | null>;
  save: (account: Account | null) => Promise<void>;
  allowed: () => Promise<boolean>;
  /** Words arrived from another device. */
  received: () => void;
  /** The account or its state changed. */
  changed: () => void;
}

const isLockedOut = (error: AccountErrorCode | null): boolean => error === 'signed_out' || error === 'no_permission';

export class Syncer {
  private running: Promise<void> | null = null;
  private again = false;
  /** Grows when the account changes hands, so a run that began before cannot write its account back. */
  private session = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: SyncDeps) {}

  /** The session, for a request the user just asked for. */
  async token(): Promise<string> {
    const account = await this.deps.load();
    if (!account) throw new AccountError('signed_out');
    if (!(await this.deps.allowed())) throw new AccountError('no_permission');
    return account.token;
  }

  /** Asks what the membership allows now, without syncing. */
  async check(): Promise<void> {
    const { session } = this;
    let news: Partial<Account>;
    try {
      news = await getProfile(await this.token());
    } catch (reason) {
      // Being offline says nothing about the account.
      if (!(reason instanceof AccountError) || !isLockedOut(reason.code)) return;
      news = { error: reason.code };
    }
    const account = await this.deps.load();
    if (!account || this.session !== session) return;
    // An answer proves that the way is open again. What went wrong with the words themselves is for the next sync to tell.
    const reopened = !news.error && isLockedOut(account.error);
    await this.deps.save({ ...account, ...(reopened && { error: null }), ...news });
    this.deps.changed();
    // A membership that has just begun also lets the waiting changes go.
    if (reopened || (account.error === 'plan_required' && news.plan)) void this.sync();
  }

  /** After an edit: waits a moment so a burst of changes travels together. */
  soon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), DELAY);
  }

  /** While reading: looks for news from other devices now and then. */
  async refresh(): Promise<void> {
    const account = await this.deps.load();
    if (account && Date.now() - (account.triedAt ?? 0) > STALE) await this.sync();
  }

  async signIn(): Promise<void> {
    if (!(await this.deps.allowed())) throw new AccountError('no_permission');
    const token = await signIn();
    const profile = await getProfile(token);
    const previous = await this.deps.load();
    this.session++;
    await this.deps.save(null);
    await this.idle();
    // After an expired session the history tells which deletions still have to be sent.
    if (previous?.id !== profile.id) await this.deps.store.resetSync();
    await this.deps.save({ ...profile, token, triedAt: null, syncedAt: null, skipped: 0, error: null });
    this.deps.changed();
    void this.sync();
  }

  /** The words stay on this device. */
  async signOut(): Promise<void> {
    const account = await this.deps.load();
    await this.forget();
    // The session also ends by itself; being offline must not keep the user signed in here.
    if (account) await signOut(account.token).catch(() => undefined);
  }

  /** Deletes the account and every synced word on the server, then signs out. */
  async deleteAccount(): Promise<void> {
    const account = await this.deps.load();
    if (!account) return;
    await deleteAccount(account.token);
    await this.forget();
  }

  private async forget(): Promise<void> {
    clearTimeout(this.timer);
    this.session++;
    await this.deps.save(null);
    await this.idle();
    await this.deps.store.resetSync();
    this.deps.changed();
  }

  private async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  /** One run at a time; a call during a run starts another one after it. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.run();
        } while (this.again);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async run(): Promise<void> {
    const { session } = this;
    const account = await this.deps.load();
    if (!account) return;
    let error: AccountErrorCode | null = null;
    let skipped = account.skipped;
    let profile: Partial<Account> = {};
    try {
      if (!(await this.deps.allowed())) throw new AccountError('no_permission');
      profile = await getProfile(account.token);
      skipped = await this.exchange(account.token);
    } catch (reason) {
      if (!(reason instanceof AccountError)) console.error('sync failed', reason instanceof Error ? reason.name : '');
      error = reason instanceof AccountError ? reason.code : 'server_down';
    }
    // No waiting between this check and the save, or a sign-out could slip in between.
    if (this.session !== session) return;
    const now = Date.now();
    await this.deps.save({ ...account, ...profile, triedAt: now, syncedAt: error ? account.syncedAt : now, skipped, error });
    this.deps.changed();
  }

  /** Receives, joins, sends; repeats when another device was faster. Returns how many words were too large to send. */
  private async exchange(token: string): Promise<number> {
    const { store } = this.deps;
    for (let round = 0; round < ROUNDS; round++) {
      await this.receive(token);
      const { syncContext: withPages } = await this.deps.settings();
      const { batches, skipped } = pack(await store.syncChanges(withPages));
      let settled = true;
      for (const { items, body } of batches) {
        // The user may withdraw sentences and addresses while earlier batches travel.
        if ((await this.deps.settings()).syncContext !== withPages) {
          settled = false;
          break;
        }
        const reply = await push(token, body);
        const revs = new Map(reply.saved.map((s) => [s.key, s.rev]));
        await store.markSynced(items.flatMap((item) => { const rev = revs.get(item.key); return rev === undefined ? [] : { ...item, rev }; }));
        if (reply.conflicts.length) settled = false;
      }
      if (settled) return skipped;
    }
    throw new AccountError('server_down');
  }

  private async receive(token: string): Promise<void> {
    const { store } = this.deps;
    let changed = false;
    try {
      for (let more = true; more; ) {
        const reply = await pull(token, await store.syncCursor());
        for (const item of reply.items) {
          // Read again for every word: sentences deleted while words arrive must not come back.
          const { syncContext: withPages, storeSentences } = await this.deps.settings();
          changed = (await store.applyRemote(item, { withPages, storeSentences })) || changed;
        }
        await store.setSyncCursor(reply.cursor);
        more = reply.more;
      }
    } finally {
      if (changed) this.deps.received();
    }
  }
}

function pack(changes: readonly SyncChange[]): { batches: Array<{ items: SyncChange[]; body: string }>; skipped: number } {
  const batches: Array<{ items: SyncChange[]; body: string }> = [];
  let bytes = 0;
  let skipped = 0;
  for (const change of changes) {
    const text = JSON.stringify({ key: change.key, base: change.base, value: change.value });
    if (text.length > MAX_ITEM || !syncValue.nullable().safeParse(change.value).success) {
      skipped++;
      continue;
    }
    const size = new TextEncoder().encode(text).length + 1;
    const last = batches.at(-1);
    if (last && last.items.length < MAX_ITEMS && bytes + size <= MAX_BYTES) {
      last.items.push(change);
      last.body += `,${text}`;
      bytes += size;
    } else {
      batches.push({ items: [change], body: text });
      bytes = size;
    }
  }
  return { batches, skipped };
}
