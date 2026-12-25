import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { Reader } from '../src/content/reader';
import type { PageCommand } from '../src/messages';

/** Lives in the extension's isolated world; pages cannot see it. */
declare global {
  var __satir: Reader | undefined;
}

export default defineUnlistedScript(() => {
  if (window.top !== window || !document.body || globalThis.__satir?.active) return;
  const reader = new Reader();
  globalThis.__satir = reader;
  chrome.runtime.onMessage.addListener(function onCommand(command: PageCommand, sender, respond) {
    if (sender.id !== chrome.runtime.id || sender.tab) return false;
    if (!reader.active) {
      chrome.runtime.onMessage.removeListener(onCommand);
      return false;
    }
    void Promise.resolve(reader.handle(command)).then(respond, () => respond(undefined));
    return true;
  });
  void reader.start();
});
