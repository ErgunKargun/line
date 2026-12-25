import { useEffect, useRef, useState } from 'react';
import type { NotebookEntry } from '../db/store';
import { translateLocally } from '../providers/chrome-ai';
import { send } from '../send';

/**
 * Fills missing translations of the open article with Chrome's on-device translator.
 * Runs here because the API needs a visible document; nothing happens while the panel is closed.
 */
export function useLocalTranslation(entries: NotebookEntry[] | null, docKey: string | null): boolean {
  const tried = useRef(new Set<string>());
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!entries || !docKey) return;
    const jobs = entries.flatMap(({ word, senses, encounters }) =>
      encounters
        .filter((e) => e.docKey === docKey && e.enrichment.state !== 'pending' && e.enrichment.state !== 'sent' && e.senseStatus !== 'chosen'
          && word.sourceLang !== word.targetLang && !senses.find((s) => s.id === e.senseId)?.translation && !tried.current.has(e.id))
        .map((e) => ({ id: e.id, text: word.lemma, from: word.sourceLang, to: word.targetLang })));
    if (!jobs.length) return;
    for (const job of jobs) tried.current.add(job.id);
    void (async () => {
      for (const job of jobs) {
        const text = await translateLocally(job.text, job.from, job.to).catch(() => null);
        if (!text) continue;
        setRunning(true);
        await send({ type: 'fill-translation', encounterId: job.id, translation: text }).catch(() => undefined);
      }
      setRunning(false);
    })();
  }, [entries, docKey]);
  return running;
}
