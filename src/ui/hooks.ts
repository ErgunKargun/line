import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { loadSettings, onSettings, saveSettings } from '../background/settings-store';
import { translator, type Translate } from '../core/i18n';
import type { Settings } from '../core/settings';
import { Store, type NotebookEntry } from '../db/store';
import type { AccountState, PanelEvent, TabState } from '../messages';
import { send } from '../send';

export function useSettings(): { settings: Settings | null; t: Translate; update: (patch: Partial<Settings>) => Promise<void> } {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettings(setSettings);
  }, []);
  useEffect(() => {
    if (!settings) return;
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.uiLang;
  }, [settings]);
  const t = useMemo(() => translator(settings?.uiLang ?? 'tr'), [settings?.uiLang]);
  const update = useCallback(async (patch: Partial<Settings>) => {
    // Show the choice at once; the stored value follows and wins.
    setSettings((old) => old && { ...old, ...patch });
    setSettings(await saveSettings(patch));
  }, []);
  return { settings, t, update };
}

export function usePanelEvents(listener: (event: PanelEvent) => void): void {
  const latest = useRef(listener);
  useLayoutEffect(() => {
    latest.current = listener;
  });
  useEffect(() => {
    const handler = (message: unknown, sender: chrome.runtime.MessageSender) => {
      if (sender.id === chrome.runtime.id && typeof message === 'object' && message && 'event' in message) latest.current(message as PanelEvent);
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);
}

/** The signed-in account: null when signed out, undefined until read. While `watched`, news of the membership are fetched, also on return from the purchase page. */
export function useAccount(watched: boolean): AccountState | null | undefined {
  const [account, setAccount] = useState<AccountState | null>();
  const load = useCallback(async () => setAccount(await send<AccountState | null>({ type: 'account' })), []);
  useEffect(() => void load(), [load]);
  usePanelEvents((event) => event.event === 'account' && void load());
  useEffect(() => {
    if (!watched) return;
    // Without an answer the last known state stays on screen.
    const check = () => void send({ type: 'check-account' }).catch(() => undefined);
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [watched]);
  return account;
}

/** The current time for rendering, renewed often enough for "due" labels. */
export function useNow(): [now: number, renew: () => void] {
  const [now, setNow] = useState(Date.now);
  const renew = useCallback(() => setNow(Date.now()), []);
  useEffect(() => {
    const timer = setInterval(renew, 30_000);
    return () => clearInterval(timer);
  }, [renew]);
  return [now, renew];
}

/** Extension pages share the origin, so they read the notebook directly and send every write to the worker. */
let shared: Promise<Store> | null = null;
export const openShared = (): Promise<Store> => (shared ??= Store.open());

export function useNotebook(): { entries: NotebookEntry[] | null; failed: boolean; reload: () => void } {
  const [entries, setEntries] = useState<NotebookEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const again = useRef(false);
  const load = useCallback(async (wordId: string | null) => {
    try {
      const store = await openShared();
      if (wordId) {
        const entry = await store.entry(wordId);
        setEntries((old) => {
          if (!old) return old;
          const rest = old.filter((x) => x.word.id !== wordId);
          return (entry ? [entry, ...rest] : rest).sort((a, b) => b.word.updatedAt - a.word.updatedAt);
        });
        return;
      }
      if (running.current) {
        again.current = true;
        return;
      }
      running.current = true;
      do {
        again.current = false;
        setEntries(await store.all());
      } while (again.current);
      running.current = false;
      setFailed(false);
    } catch {
      running.current = false;
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(null), [load]);
  usePanelEvents((event) => event.event === 'words' && void load(event.wordId));
  return { entries, failed, reload: () => void load(null) };
}

export interface ActiveTab {
  tabId: number | null;
  state: TabState | null;
  refresh: () => void;
}

/** Follows the active tab of the window the panel belongs to. */
export function useActiveTab(): ActiveTab {
  const [tab, setTab] = useState<{ tabId: number | null; state: TabState | null }>({ tabId: null, state: null });
  const ticket = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++ticket.current;
    // Test pages and pop-outs name their tab explicitly; the real panel uses its own window.
    const fixed = Number(new URLSearchParams(location.search).get('tab')) || null;
    const windowId = (await chrome.windows.getCurrent()).id;
    const tabId = fixed ?? (await chrome.tabs.query({ active: true, windowId }))[0]?.id ?? null;
    const state = tabId === null ? null : await send<TabState>({ type: 'tab-state', tabId }).catch(() => null);
    if (mine === ticket.current) setTab({ tabId, state });
  }, []);
  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    chrome.tabs.onActivated.addListener(onChange);
    chrome.tabs.onAttached.addListener(onChange);
    return () => {
      chrome.tabs.onActivated.removeListener(onChange);
      chrome.tabs.onAttached.removeListener(onChange);
    };
  }, [refresh]);
  usePanelEvents((event) => event.event === 'tab' && void refresh());
  return { ...tab, refresh: () => void refresh() };
}
