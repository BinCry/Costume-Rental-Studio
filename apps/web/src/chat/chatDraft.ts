import type { ChatTarget } from '../api/client';

export interface ChatDraft {
  text: string;
  clientMessageId?: string;
}

export const emptyChatDraft = { text: '' };
export const chatLoginKey = 'studio.chat.after-login';

export function targetKey(target: ChatTarget) {
  return 'branchId' in target ? `branch:${target.branchId}` : `order:${target.orderCode}`;
}

export function chatDraftKey(accountId: string, context: string) {
  return `studio.chat.draft:${accountId}:${context}`;
}

export function readChatStorage<T>(key: string): T | undefined {
  try {
    return (JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as T | null) ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveChatStorage(key: string, value?: unknown) {
  if (value === undefined) window.sessionStorage.removeItem(key);
  else window.sessionStorage.setItem(key, JSON.stringify(value));
}

export function saveChatDraft(key: string, value: ChatDraft) {
  try {
    saveChatStorage(key, value.text ? value : undefined);
  } catch {
    // The current draft remains editable when browser storage is unavailable.
  }
}
