import type { PanelRequest, ReaderRequest, Reply } from './messages';

/** Kept apart from the schemas so page scripts stay small. */
export async function send<T>(message: ReaderRequest | PanelRequest): Promise<T> {
  const reply = await chrome.runtime.sendMessage<ReaderRequest | PanelRequest, Reply<T> | undefined>(message);
  if (!reply) throw new Error('no_reply');
  if (!reply.ok) throw new Error(reply.error);
  return reply.value;
}
