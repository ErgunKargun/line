import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getGrant, revokeStale, syncSites, verifySender } from '../../src/background/access';
import { SERVER } from '../../src/core/server';
import { parseSettings } from '../../src/core/settings';

/** Minimal stand-in for the Chrome APIs used here; removing a site permission cannot be automated in the browser. */
let origins: string[];
let session: Record<string, unknown>;
let registered: any[];
const sendMessage = vi.fn(async () => true);
const sender = (tabId: number, url: string) => ({ id: 'self', tab: { id: tabId }, documentId: `d${tabId}`, frameId: 0, url }) as unknown as chrome.runtime.MessageSender;

beforeEach(() => {
  // Provider and server permissions let Satır send requests; they never make those addresses reading sites.
  origins = ['https://blog.test/*', 'https://api.openai.com/*', 'https://openrouter.ai/*', `${SERVER}/*`];
  session = {};
  registered = [];
  sendMessage.mockClear();
  vi.stubGlobal('chrome', {
    runtime: { id: 'self' },
    storage: { session: {
      get: async (k: string | null) => (k === null ? { ...session } : { [k]: session[k] }),
      set: async (v: object) => void Object.assign(session, v),
      remove: async (k: string) => void delete session[k],
    } },
    permissions: { contains: async (q: { origins: string[] }) => q.origins.every((o) => origins.includes(o)), getAll: async () => ({ origins }) },
    scripting: {
      getRegisteredContentScripts: async () => registered,
      unregisterContentScripts: async () => { registered = []; },
      registerContentScripts: async (s: any[]) => { registered = s; },
    },
    tabs: { sendMessage },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('stops the page and unregisters the script when a site permission is removed', async () => {
  const settings = parseSettings({});
  await syncSites(settings);
  expect(registered[0].matches).toEqual(['https://blog.test/*']);
  expect(await verifySender(sender(1, 'https://blog.test/a'), settings, true)).not.toBeNull();
  expect((await getGrant(1))!.mode).toBe('site');

  origins = [];
  await syncSites(settings);
  await revokeStale(settings);
  expect(registered).toEqual([]);
  expect(sendMessage).toHaveBeenCalledWith(1, { type: 'stop' }, { documentId: 'd1' });
  expect(await getGrant(1)).toBeNull();
  expect(await verifySender(sender(1, 'https://blog.test/a'), settings, false)).toBeNull();
});

it('lets the blocklist win over a granted site', async () => {
  await verifySender(sender(1, 'https://blog.test/a'), parseSettings({}), true);
  const settings = parseSettings({ blocklist: ['blog.test'] });
  await syncSites(settings);
  await revokeStale(settings);
  expect(registered[0].excludeMatches).toContain('*://blog.test/*');
  expect(await getGrant(1)).toBeNull();
  expect(await verifySender(sender(1, 'https://blog.test/a'), settings, true)).toBeNull();
});

it('refuses subframes, other extensions and pages nobody granted', async () => {
  const settings = parseSettings({});
  expect(await verifySender({ ...sender(1, 'https://blog.test/a'), frameId: 2 }, settings, true)).toBeNull();
  expect(await verifySender({ ...sender(1, 'https://blog.test/a'), id: 'other' }, settings, true)).toBeNull();
  expect(await verifySender(sender(1, 'https://evil.test/a'), settings, true)).toBeNull();
});
