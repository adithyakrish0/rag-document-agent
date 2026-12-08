/** Minimal cross-component events. Avoids a context provider for two signals. */
export const CONVERSATIONS_CHANGED = 'document-agent:conversations-changed';
export const ACTIVE_CONVERSATION = 'document-agent:active-conversation';

export function emitConversationsChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CONVERSATIONS_CHANGED));
}

export function emitActiveConversation(id: string | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string | null>(ACTIVE_CONVERSATION, { detail: id }));
}

export function onConversationsChanged(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CONVERSATIONS_CHANGED, handler);
  return () => window.removeEventListener(CONVERSATIONS_CHANGED, handler);
}

export function onActiveConversation(handler: (id: string | null) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = (event: Event): void => {
    const detail = (event as CustomEvent<string | null>).detail;
    handler(typeof detail === 'string' ? detail : null);
  };
  window.addEventListener(ACTIVE_CONVERSATION, listener);
  return () => window.removeEventListener(ACTIVE_CONVERSATION, listener);
}
