import { isServiceOrigin } from '../core/online-providers';
import { isBlocked, originPattern } from '../core/url';
import type { Settings } from '../core/settings';
import type { PageCommand, TabState } from '../messages';

/** What the worker knows about a page script. Lives in session storage because the worker can stop at any time. */
interface Grant {
  mode: 'tab' | 'site';
  documentId: string | null;
  origin: string;
  docKey: string | null;
  title: string | null;
  instance: string | null;
}

const key = (tabId: number) => `grant:${tabId}`;
const READER = 'reader.js';
const SCRIPT_ID = 'satir-sites';

export async function getGrant(tabId: number): Promise<Grant | null> {
  return ((await chrome.storage.session.get(key(tabId)))[key(tabId)] as Grant | undefined) ?? null;
}
const setGrant = (tabId: number, grant: Grant) => chrome.storage.session.set({ [key(tabId)]: grant });

/** Runs read-then-write steps one after another; a page leaving and its successor arriving overlap otherwise. */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(step: () => Promise<T>): Promise<T> {
  const run = queue.then(step, step);
  queue = run.catch(() => undefined);
  return run;
}

/** Forgets a tab. With `documentId`, only while that document still holds the grant. */
export const dropGrant = (tabId: number, documentId?: string): Promise<void> =>
  exclusive(async () => {
    if (documentId === undefined || (await getGrant(tabId))?.documentId === documentId) await chrome.storage.session.remove(key(tabId));
  });

export async function grantedTabs(): Promise<Array<{ tabId: number; grant: Grant }>> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all).flatMap(([k, v]) => (k.startsWith('grant:') ? [{ tabId: Number(k.slice(6)), grant: v as Grant }] : []));
}

export async function hasSiteAccess(url: string): Promise<boolean> {
  const pattern = originPattern(url);
  return pattern !== null && chrome.permissions.contains({ origins: [pattern] });
}

export async function toPage<T>(tabId: number, command: PageCommand): Promise<T | undefined> {
  const grant = await getGrant(tabId);
  if (!grant?.documentId) return undefined;
  // Addressed to one document, so a page that has just navigated never receives it.
  return chrome.tabs.sendMessage(tabId, command, { documentId: grant.documentId }).catch(() => undefined) as Promise<T | undefined>;
}

async function stopTab(tabId: number): Promise<void> {
  await toPage(tabId, { type: 'stop' });
  await dropGrant(tabId);
}

export async function tabState(tabId: number, settings: Settings): Promise<TabState> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const grant = await getGrant(tabId);
  const url = tab?.url ?? null;
  const base: TabState = { status: 'inactive', origin: url && originPattern(url), hasSiteAccess: false, docKey: null, title: null };
  if (url && !originPattern(url)) return { ...base, status: 'unsupported' };
  if (url) {
    const blocked = isBlocked(url, settings.blocklist);
    if (blocked) return { ...base, status: blocked === 'user' ? 'blocked' : 'sensitive' };
    base.hasSiteAccess = await hasSiteAccess(url);
  }
  if (grant?.documentId && grant.docKey) return { ...base, status: 'active', origin: base.origin ?? originPattern(grant.origin), docKey: grant.docKey, title: grant.title };
  return base;
}

export type ActivationResult = 'started' | 'needs_click' | 'blocked' | 'unsupported';

/** Injects the reader into a tab the user pointed at. Needs activeTab or a site permission. */
export async function activate(tabId: number, settings: Settings): Promise<ActivationResult> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url) return 'needs_click';
  const { url } = tab;
  if (!originPattern(url)) return 'unsupported';
  if (isBlocked(tab.url, settings.blocklist)) return 'blocked';
  const existing = await getGrant(tabId);
  if (existing?.documentId && (await toPage(tabId, { type: 'settings' })) === true) return 'started';
  await exclusive(() => setGrant(tabId, { mode: 'tab', documentId: null, origin: new URL(url).origin, docKey: null, title: null, instance: null }));
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [READER] });
    return 'started';
  } catch {
    await dropGrant(tabId);
    // Chrome Web Store, the PDF viewer and policy-protected pages refuse injection even with a grant.
    return (await hasSiteAccess(tab.url)) || /\.pdf($|[?#])/i.test(tab.url) || /^https:\/\/(chromewebstore|chrome)\.google\.com/.test(tab.url) ? 'unsupported' : 'needs_click';
  }
}

export interface PageSender {
  tabId: number;
  documentId: string;
}

/** Accepts a message only from the top frame of a document that was allowed to run. */
export async function verifySender(sender: chrome.runtime.MessageSender, settings: Settings, isHello: boolean, pageUrl?: string): Promise<PageSender | null> {
  const { tab, documentId, frameId, url, id } = sender;
  if (id !== chrome.runtime.id || !tab?.id || !documentId || frameId !== 0 || !url) return null;
  const origin = new URL(url).origin;
  if (pageUrl && new URL(pageUrl).origin !== origin) return null;
  if (isBlocked(url, settings.blocklist)) return null;
  const tabId = tab.id;
  const site = await hasSiteAccess(url);
  if (isHello) {
    return exclusive(async () => {
      const grant = await getGrant(tabId);
      const invited = grant?.mode === 'tab' && grant.origin === origin && (grant.documentId === null || grant.documentId === documentId);
      if (!invited && !site) return null;
      const known = grant?.documentId === documentId ? grant : null;
      await setGrant(tabId, { mode: invited ? 'tab' : 'site', documentId, origin, docKey: known?.docKey ?? null, title: known?.title ?? null, instance: known?.instance ?? null });
      return { tabId, documentId };
    });
  }
  const grant = await getGrant(tabId);
  if (grant?.documentId !== documentId || grant.origin !== origin) return null;
  return grant.mode === 'tab' || site ? { tabId, documentId } : null;
}

export async function describeDocument(tabId: number, documentId: string, docKey: string, title: string, instance: string): Promise<void> {
  await exclusive(async () => {
    const grant = await getGrant(tabId);
    if (grant?.documentId === documentId) await setGrant(tabId, { ...grant, docKey, title, instance });
  });
}

/** Keeps the registered reader in line with granted sites and the blocklist. */
export async function syncSites(settings: Settings): Promise<void> {
  const { origins = [] } = await chrome.permissions.getAll();
  const matches = origins.filter((o) => /^https?:\/\//.test(o) && !isServiceOrigin(o));
  const excludeMatches = settings.blocklist.flatMap((host) => (/^[a-z0-9.-]+$/.test(host) ? [`*://${host}/*`, `*://*.${host}/*`] : []));
  const [current] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (current) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (matches.length) {
    await chrome.scripting.registerContentScripts([
      { id: SCRIPT_ID, js: [READER], matches, runAt: 'document_idle', persistAcrossSessions: true, ...(excludeMatches.length && { excludeMatches }) },
    ]);
  }
}

/** Stops readers whose site permission or blocklist status changed. */
export async function revokeStale(settings: Settings): Promise<void> {
  for (const { tabId, grant } of await grantedTabs()) {
    const allowed = grant.mode === 'tab' || (await hasSiteAccess(grant.origin));
    if (!allowed || isBlocked(grant.origin, settings.blocklist)) await stopTab(tabId);
  }
}
