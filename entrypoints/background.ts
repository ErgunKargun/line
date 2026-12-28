import { defineBackground } from 'wxt/utils/define-background';
import {
  activate, describeDocument, dropGrant, getGrant, grantedTabs, revokeStale, syncSites, tabState, toPage, verifySender,
} from '../src/background/access';
import { Notebook } from '../src/background/notebook';
import { lockStorage, loadAccount, loadApiKey, loadSettings, onSettings, saveAccount, saveSettings } from '../src/background/settings-store';
import { parseBackup } from '../src/core/backup';
import { contentHash } from '../src/core/article';
import { Summarizer } from '../src/background/summarizer';
import { Syncer } from '../src/background/syncer';
import { providerPermission } from '../src/core/online-providers';
import { SERVER } from '../src/core/server';
import { translator } from '../src/core/i18n';
import { readerSettings } from '../src/core/settings';
import { cleanUrl } from '../src/core/url';
import { Store } from '../src/db/store';
import { panelRequest, type AccountState, readerRequest, type ExtractReply, type HelloReply, type KnownWord, type Mark, type PageCommand, type PanelEvent, type PanelRequest, type ReaderRequest, type Reply } from '../src/messages';
import { AccountError, pageCode } from '../src/providers/account';
import { listModels, ProviderError } from '../src/providers/chat';
import type { Encounter, Word } from '../src/core/types';

const known = (w: Word): KnownWord => ({ wordId: w.id, normalized: w.normalized, sourceLang: w.sourceLang, step: w.review.step });
const mark = (enc: Encounter, step: number): Mark => ({ encounterId: enc.id, wordId: enc.wordId, surface: enc.surface, quote: enc.quote, step });

export default defineBackground(() => {
  const tellPanels = (event: PanelEvent) => void chrome.runtime.sendMessage(event).catch(() => undefined);

  const services = (async () => {
    await lockStorage();
    const store = await Store.open();
    const notebook = new Notebook({
      store,
      settings: loadSettings,
      apiKey: loadApiKey,
      onlineAllowed: (provider) => chrome.permissions.contains({ origins: [providerPermission(provider)] }),
      changed: (wordId) => void wordChanged(store, notebook, wordId),
    });
    // Before any new work: whatever was in flight belonged to a worker that no longer exists.
    void notebook.recover();
    const syncer = new Syncer({
      store,
      settings: loadSettings,
      load: loadAccount,
      save: saveAccount,
      allowed: () => chrome.permissions.contains({ permissions: ['identity'], origins: [`${SERVER}/*`] }),
      received: () => void refreshPages(),
      changed: () => tellPanels({ event: 'account' }),
    });
    const summarizer = new Summarizer({ store, notebook, memberToken: () => syncer.token(), draft: (key, draft) => tellPanels({ event: 'summary', key, draft }) });
    void syncer.refresh();
    return { store, notebook, summarizer, syncer };
  })();

  /** Every local change of the notebook passes here on its way to the other devices. */
  const syncSoon = () => void services.then(({ syncer }) => syncer.soon());

  async function wordChanged(store: Store, notebook: Notebook, wordId: string): Promise<void> {
    tellPanels({ event: 'words', wordId });
    syncSoon();
    const tabs = await grantedTabs();
    if (!tabs.length) return;
    const entry = await store.entry(wordId);
    for (const { tabId, grant } of tabs) {
      if (!grant.docKey) continue;
      const here = entry?.encounters.filter((enc) => enc.docKey === grant.docKey) ?? [];
      const cards = await Promise.all(here.map((enc) => notebook.card(enc.id)));
      void toPage(tabId, {
        type: 'word-changed', docKey: grant.docKey, wordId, known: entry ? known(entry.word) : null,
        marks: here.map((enc) => mark(enc, entry!.word.review.step)), cards: cards.filter((c) => c !== null),
      });
    }
  }

  // ---- messages --------------------------------------------------------------

  async function fromReader(message: ReaderRequest, sender: chrome.runtime.MessageSender): Promise<unknown> {
    const { store, notebook, syncer } = await services;
    const settings = await loadSettings();
    const url = message.type === 'hello' ? message.url : message.type === 'save' || message.type === 'preview' ? message.selection.url : undefined;
    const page = await verifySender(sender, settings, message.type === 'hello', url);
    if (!page) throw new Error('not_allowed');
    switch (message.type) {
      case 'hello': {
        const docKey = cleanUrl(message.url);
        await describeDocument(page.tabId, page.documentId, docKey, message.title, message.instance);
        tellPanels({ event: 'tab', tabId: page.tabId });
        void syncer.refresh();
        const [words, encounters] = await Promise.all([store.words(), store.inDocument(docKey)]);
        const steps = new Map(words.map((w) => [w.id, w.review.step]));
        return {
          docKey, settings: readerSettings(settings), marks: encounters.map((enc) => mark(enc, steps.get(enc.wordId) ?? 0)),
          known: settings.highlightKnown ? words.map(known) : [],
        } satisfies HelloReply;
      }
      case 'save': {
        // Extending "consistency" to "eventual consistency" replaces the record that was just made.
        if (message.replaces) await undo(message.replaces);
        return notebook.save(message.selection);
      }
      case 'preview':
        return notebook.preview(message.selection);
      case 'still-reading':
        await syncer.refresh();
        return true;
      default:
        return shared(message);
    }
  }

  async function undo(encounterId: string): Promise<{ removed: boolean; undoId: string | null }> {
    const { store, notebook } = await services;
    const entry = await store.entryByEncounter(encounterId);
    const result = await store.undoCapture(encounterId);
    if (entry) await wordChanged(store, notebook, entry.word.id);
    return result;
  }

  /** Requests that mean the same thing from a page card and from the panel. */
  async function shared(message: Exclude<ReaderRequest, { type: 'hello' | 'save' | 'preview' | 'still-reading' }>): Promise<unknown> {
    const { store, notebook } = await services;
    switch (message.type) {
      case 'card':
        return message.encounterId ? notebook.card(message.encounterId) : notebook.cardForWord(message.wordId);
      case 'undo-capture':
        return undo(message.encounterId);
      case 'restore': {
        const restored = await store.restore(message.undoId);
        for (const { tabId, grant } of await grantedTabs()) if (grant.docKey) await toPage(tabId, { type: 'settings' });
        tellPanels({ event: 'words', wordId: null });
        syncSoon();
        return restored;
      }
      case 'choose':
        await notebook.choose(message.encounterId, message.ref);
        return notebook.card(message.encounterId, message.liveSentence);
      case 'redirect': {
        const entry = await store.entryByEncounter(message.encounterId);
        const card = await notebook.redirect(message.encounterId, message.direction, message.liveSentence);
        if (entry?.encounter.host) {
          const { siteDirections } = await loadSettings();
          await saveSettings({ siteDirections: { ...siteDirections, [entry.encounter.host]: message.direction } });
        }
        return card;
      }
      case 'edit-meaning': {
        const entry = await store.entryByEncounter(message.encounterId);
        await store.editMeaning(message.encounterId, { ...(message.translation !== undefined && { translation: message.translation }), ...(message.definition && { definition: message.definition }) });
        if (entry) await wordChanged(store, notebook, entry.word.id);
        return notebook.card(message.encounterId);
      }
      case 'retry':
        await notebook.retry(message.encounterId, message.liveSentence);
        return notebook.card(message.encounterId, message.liveSentence);
      case 'cancel':
        notebook.cancel(message.encounterId);
        return true;
      case 'open-panel':
        return false; // handled synchronously below
    }
  }

  async function fromPanel(message: PanelRequest): Promise<unknown> {
    const { store, notebook, summarizer, syncer } = await services;
    switch (message.type) {
      case 'tab-state':
        return tabState(message.tabId, await loadSettings());
      case 'activate-tab':
        return activate(message.tabId, await loadSettings());
      case 'site-granted': {
        const settings = await loadSettings();
        await syncSites(settings);
        return activate(message.tabId, settings);
      }
      case 'remove-word': {
        const undoId = await store.remove(message.wordId, message.docKey);
        await wordChanged(store, notebook, message.wordId);
        return undoId;
      }
      case 'update-word': {
        const done = await store.updateWord(message.wordId, { ...(message.note !== undefined && { note: message.note }), ...(message.difficult !== undefined && { difficult: message.difficult }) });
        await wordChanged(store, notebook, message.wordId);
        return done;
      }
      case 'review': {
        const word = await store.review(message.wordId, message.grade);
        await wordChanged(store, notebook, message.wordId);
        return word;
      }
      case 'fill-translation':
        return notebook.fillTranslation(message.encounterId, message.translation);
      case 'to-page':
        return toPage(message.tabId, message.command as PageCommand);
      case 'import': {
        const parsed = parseBackup(message.json);
        if (!parsed.ok) throw new Error(parsed.problem);
        const result = await store.importAll(parsed.data);
        await refreshPages();
        syncSoon();
        return { ...result, settings: parsed.data.settings ?? null };
      }
      case 'purge-sentences':
        await store.purgeSentences();
        await refreshPages();
        syncSoon();
        return true;
      case 'clear-cache':
        await store.clearCache();
        return true;
      case 'load-models':
        return listModels(message.provider, await loadApiKey(message.provider));
      case 'summarize': {
        // Read again here: what is sent is what the page shows now, and it must equal what the user reviewed.
        const page = await toPage<ExtractReply>(message.tabId, { type: 'extract', scope: message.scope });
        if (!page || contentHash(page.blocks) !== message.contentHash) throw new Error('changed');
        return summarizer.summarize(page.blocks, page.lang, await loadSettings(), message.source);
      }
      case 'cancel-summary':
        summarizer.cancel(message.key);
        return true;
      case 'account':
        return accountState();
      case 'check-account':
        await syncer.check();
        return true;
      case 'open-membership':
        await chrome.tabs.create({ url: `${SERVER}/${(await loadSettings()).uiLang}#code=${await pageCode(await syncer.token())}` });
        return true;
      case 'sign-in':
        await syncer.signIn();
        return accountState();
      case 'sync-now':
        await syncer.sync();
        return accountState();
      case 'sign-out':
        await syncer.signOut();
        return null;
      case 'delete-account':
        await syncer.deleteAccount();
        return null;
    }
  }

  async function accountState(): Promise<AccountState | null> {
    const account = await loadAccount();
    if (!account) return null;
    const { token: _token, id: _id, ...state } = account;
    return state;
  }

  async function refreshPages(): Promise<void> {
    for (const { tabId } of await grantedTabs()) await toPage(tabId, { type: 'settings' });
    tellPanels({ event: 'words', wordId: null });
  }

  chrome.runtime.onMessage.addListener((raw: unknown, sender, respond) => {
    if (sender.id !== chrome.runtime.id || typeof raw !== 'object' || raw === null || !('type' in raw)) return false;
    const reply = (value: Reply) => respond(value);
    const fail = (error: unknown) => reply({ ok: false, error: error instanceof ProviderError || error instanceof AccountError ? error.code : error instanceof Error ? error.message : 'failed' });
    const ownPage = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false;
    const fromPage = readerRequest.safeParse(raw);
    if (fromPage.success && fromPage.data.type === 'open-panel') {
      // Must run before any await: Chrome only accepts this inside the user's gesture.
      const windowId = sender.tab?.windowId;
      if (windowId === undefined) return false;
      chrome.sidePanel.open({ windowId }).then(() => reply({ ok: true, value: true }), () => reply({ ok: true, value: false }));
      return true;
    }
    if (ownPage) {
      const own = panelRequest.safeParse(raw);
      const job = own.success ? fromPanel(own.data)
        : fromPage.success && !['hello', 'save', 'preview', 'still-reading'].includes(fromPage.data.type) ? shared(fromPage.data as Parameters<typeof shared>[0])
        : null;
      if (!job) return false;
      job.then((value) => reply({ ok: true, value }), fail);
      return true;
    }
    if (!fromPage.success) return false;
    fromReader(fromPage.data, sender).then((value) => reply({ ok: true, value }), fail);
    return true;
  });

  // ---- browser events --------------------------------------------------------

  chrome.action.onClicked.addListener((tab) => {
    // The click also grants activeTab, so the panel can offer "now, in this tab".
    void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
    if (tab.id) tellPanels({ event: 'tab', tabId: tab.id });
  });

  async function runInTab(tabId: number, command: PageCommand): Promise<void> {
    if ((await activate(tabId, await loadSettings())) !== 'started') return tellPanels({ event: 'tab', tabId });
    // The freshly injected reader needs a moment to introduce itself.
    for (let i = 0; i < 20 && !(await getGrant(tabId))?.docKey; i++) await new Promise((r) => setTimeout(r, 50));
    await toPage(tabId, command);
  }

  chrome.commands.onCommand.addListener((command, tab) => {
    if (!tab?.id) return;
    if (command === 'add-selection') void runInTab(tab.id, { type: 'add-selection' });
    if (command === 'next-mark') void runInTab(tab.id, { type: 'next-mark' });
  });

  async function buildMenus(): Promise<void> {
    const t = translator((await loadSettings()).uiLang);
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({ id: 'add-selection', title: t('menu_add'), contexts: ['selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] }, () => void chrome.runtime.lastError);
  }
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'add-selection' && tab?.id && !info.editable && (info.frameId ?? 0) === 0) void runInTab(tab.id, { type: 'add-selection' });
  });

  const setUp = async () => {
    await buildMenus();
    await syncSites(await loadSettings());
  };
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    void setUp();
    if (reason === 'update') void services.then(({ notebook }) => notebook.refill());
  });
  chrome.runtime.onStartup.addListener(() => void setUp());

  onSettings((settings) => {
    void (async () => {
      await revokeStale(settings);
      await syncSites(settings);
      await buildMenus();
      await refreshPages();
      syncSoon();
    })();
  });
  chrome.permissions.onRemoved.addListener(() => void loadSettings().then(async (s) => {
    await revokeStale(s);
    await syncSites(s);
    tellPanels({ event: 'words', wordId: null });
  }));
  chrome.permissions.onAdded.addListener(() => void loadSettings().then(syncSites));

  chrome.tabs.onRemoved.addListener((tabId) => void dropGrant(tabId));
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status !== 'complete' && !change.url) return;
    void (async () => {
      const grant = await getGrant(tabId);
      // A full navigation removes the reader; a route change keeps it.
      if (grant?.documentId && change.status === 'complete' && !(await toPage(tabId, { type: 'settings' }))) {
        await dropGrant(tabId, grant.documentId);
      }
      tellPanels({ event: 'tab', tabId });
    })();
  });

});
