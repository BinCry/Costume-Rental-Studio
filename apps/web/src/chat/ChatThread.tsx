import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ApiClientError,
  listChatMessages,
  markChatRead,
  sendChatMessage,
  type ChatConversation,
  type ChatMessage,
  type ChatTarget,
} from '../api/client';
import { Button } from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';
import { emptyChatDraft, readChatStorage, saveChatDraft, type ChatDraft } from './chatDraft';
import { startsChatTimeGroup } from './chatTime';
import { useChatPolling } from './useChatPolling';

export function ChatThread({
  initialConversation,
  target,
  side,
  draftKey,
  initialCanSend,
  onActivity,
  onLogin,
  orderLink,
}: {
  initialConversation?: ChatConversation;
  target?: ChatTarget;
  side: 'CUSTOMER' | 'STAFF';
  draftKey: string;
  initialCanSend: boolean;
  onActivity: () => void;
  onLogin?: (draft: ChatDraft) => void;
  orderLink?: (orderCode: string) => ReactNode;
}) {
  const [conversationId, setConversationId] = useState(initialConversation?.id);
  const [conversation, setConversation] = useState(initialConversation);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState<ChatDraft>(
    () => readChatStorage<ChatDraft>(draftKey) ?? emptyChatDraft,
  );
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadIssue, setLoadIssue] = useState('');
  const [sendIssue, setSendIssue] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const newest = useRef(0);
  const lastRead = useRef(0);
  const sendingRef = useRef(false);
  const previousScrollHeight = useRef<number | null>(null);
  const inputId = useId();
  const canSend = conversation?.canSend ?? initialCanSend;
  const readOnly = !canSend && !loadIssue;
  const timeLabels = useMemo(
    () =>
      messages.map((message, index) =>
        startsChatTimeGroup(message.createdAt, messages[index - 1]?.createdAt)
          ? formatVietnamDateTime(message.createdAt)
          : '',
      ),
    [messages],
  );

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!conversationId) return;
      try {
        const after = newest.current || undefined;
        const result = await listChatMessages(conversationId, { after }, signal);
        if (signal.aborted) return;
        if (!after) setHasOlder(result.hasMore);
        if (result.messages.length) {
          newest.current = result.messages.at(-1)?.sequence ?? 0;
          setMessages((current) => [...current, ...result.messages]);
        }
        setConversation(result.conversation);
        setLoaded(true);
        setLoadIssue('');
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiClientError && [403, 404].includes(error.status)) {
          newest.current = 0;
          setMessages([]);
          setConversation(undefined);
        }
        setLoadIssue('Chưa tải được tin nhắn.');
      }
    },
    [conversationId],
  );
  useChatPolling(conversationId ? load : undefined, 12_000, retry);

  const readVisibleMessages = useCallback(() => {
    const through = messages.at(-1)?.sequence ?? 0;
    if (
      !conversationId ||
      !conversation?.unread ||
      !pinned.current ||
      document.visibilityState !== 'visible' ||
      through <= lastRead.current
    )
      return;
    lastRead.current = through;
    void markChatRead(conversationId, through)
      .then(onActivity)
      .catch(() => {
        if (lastRead.current === through) lastRead.current = 0;
      });
  }, [conversationId, conversation, messages, onActivity]);

  useLayoutEffect(() => {
    const log = logRef.current;
    if (!log) return;
    if (previousScrollHeight.current !== null) {
      log.scrollTop += log.scrollHeight - previousScrollHeight.current;
      previousScrollHeight.current = null;
    } else if (pinned.current) {
      log.scrollTop = log.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    readVisibleMessages();
  }, [readVisibleMessages]);

  const loadOlder = async () => {
    const before = messages[0]?.sequence;
    if (!conversationId || !before || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const result = await listChatMessages(conversationId, { before });
      previousScrollHeight.current = logRef.current?.scrollHeight ?? null;
      setMessages((current) => [...result.messages, ...current]);
      setHasOlder(result.hasMore);
      setLoadIssue('');
    } catch {
      setLoadIssue('Chưa tải được tin nhắn cũ.');
    } finally {
      setLoadingOlder(false);
    }
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.text.trim();
    if (!text || !canSend || sendingRef.current) return;
    const destination = target ?? (conversationId ? { conversationId } : undefined);
    if (!destination) return;
    const attempt = { text, clientMessageId: draft.clientMessageId ?? crypto.randomUUID() };
    sendingRef.current = true;
    setDraft(attempt);
    saveChatDraft(draftKey, attempt);
    setSending(true);
    setSendIssue('');
    try {
      const result = await sendChatMessage(destination, attempt);
      if (readChatStorage<ChatDraft>(draftKey)?.clientMessageId === attempt.clientMessageId)
        saveChatDraft(draftKey, emptyChatDraft);
      setDraft(emptyChatDraft);
      setConversationId(result.conversationId);
      pinned.current = true;
      setRetry((current) => current + 1);
      onActivity();
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401 && onLogin) {
        try {
          onLogin(attempt);
          return;
        } catch {
          setSendIssue('Chưa lưu được tin nhắn để tiếp tục sau khi đăng nhập.');
        }
      } else if (error instanceof ApiClientError && error.code === 'INVALID_BRANCH') {
        setSendIssue('Chi nhánh đã ngừng nhận tin nhắn.');
      } else {
        setSendIssue('Chưa gửi được tin nhắn. Hãy thử gửi lại.');
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <div className="chat-thread">
      <div
        className="chat-message-log"
        ref={logRef}
        role="log"
        aria-label="Nội dung trò chuyện"
        aria-relevant="additions"
        tabIndex={messages.length ? 0 : undefined}
        onScroll={(event) => {
          const log = event.currentTarget;
          pinned.current = log.scrollHeight - log.scrollTop - log.clientHeight < 36;
          readVisibleMessages();
        }}
      >
        {hasOlder && (
          <Button
            variant="quiet"
            type="button"
            loading={loadingOlder}
            onClick={() => void loadOlder()}
          >
            Xem tin nhắn cũ
          </Button>
        )}
        {messages.length === 0 && !loadIssue && (
          <p className="chat-empty">
            {conversationId && !loaded ? 'Đang tải tin nhắn…' : 'Chưa có tin nhắn.'}
          </p>
        )}
        {messages.map((message, index) => {
          const timeLabel = timeLabels[index];
          const showSender =
            Boolean(timeLabel) || message.senderRole !== messages[index - 1]?.senderRole;
          const own = message.senderRole === side;
          const sender = own ? 'Bạn' : side === 'CUSTOMER' ? 'Studio' : 'Khách hàng';
          return (
            <Fragment key={message.id}>
              {timeLabel && (
                <time className="chat-time-marker" dateTime={message.createdAt}>
                  {timeLabel}
                </time>
              )}
              <article
                className={[
                  'chat-message',
                  own && 'is-own',
                  !showSender && 'chat-message--continuation',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <strong className={showSender ? 'chat-message-sender' : 'sr-only'}>{sender}</strong>
                {message.order && (
                  <div className="chat-message-order">
                    {orderLink
                      ? orderLink(message.order.orderCode)
                      : `Đơn ${message.order.orderCode}`}
                  </div>
                )}
                <p>{message.text}</p>
              </article>
            </Fragment>
          );
        })}
        {loadIssue && (
          <div className="chat-load-issue" role="alert">
            <span>{loadIssue}</span>
            <Button
              variant="quiet"
              type="button"
              onClick={() => setRetry((current) => current + 1)}
            >
              Tải lại
            </Button>
          </div>
        )}
      </div>
      {readOnly ? (
        <p className="chat-read-only">
          {conversation?.branch.status === 'INACTIVE' || !initialConversation
            ? 'Chi nhánh đã ngừng nhận tin nhắn.'
            : 'Tài khoản này chỉ có quyền xem tin nhắn.'}
        </p>
      ) : (
        <form className="chat-compose" onSubmit={(event) => void submit(event)}>
          {sendIssue && (
            <p className="chat-send-issue" role="alert">
              {sendIssue}
            </p>
          )}
          <label htmlFor={inputId} className="sr-only">
            Tin nhắn
          </label>
          <textarea
            id={inputId}
            placeholder="Nhập tin nhắn"
            maxLength={2000}
            rows={1}
            value={draft.text}
            disabled={sending}
            onChange={(event) => {
              const next = { text: event.target.value };
              setDraft(next);
              saveChatDraft(draftKey, next);
              setSendIssue('');
            }}
          />
          <Button type="submit" disabled={!draft.text.trim() || !!loadIssue} loading={sending}>
            Gửi
          </Button>
        </form>
      )}
    </div>
  );
}
