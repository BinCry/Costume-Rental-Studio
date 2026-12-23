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
import { ImageWithFallback } from '../components/ImageWithFallback';
import { Button, Skeleton } from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';
import { emptyChatDraft, readChatStorage, saveChatDraft, type ChatDraft } from './chatDraft';
import { startsChatTimeGroup } from './chatTime';
import { ChatCatalogPicker } from './ChatCatalogPicker';
import { useChatPolling, type PollOutcome } from './useChatPolling';

export function ChatThread({
  initialConversation,
  target,
  side,
  draftKey,
  initialCanSend,
  onActivity,
  onLogin,
  orderLink,
  catalogLink,
}: {
  initialConversation?: ChatConversation;
  target?: ChatTarget;
  side: 'CUSTOMER' | 'STAFF';
  draftKey: string;
  initialCanSend: boolean;
  onActivity: () => void;
  onLogin?: (draft: ChatDraft) => void;
  orderLink?: (orderCode: string) => ReactNode;
  catalogLink?: (modelId: string) => ReactNode;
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
  const [pickingCatalog, setPickingCatalog] = useState(false);
  const [loadIssue, setLoadIssue] = useState('');
  const [sendIssue, setSendIssue] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const newest = useRef(0);
  const conversationSnapshot = useRef('');
  const lastRead = useRef(0);
  const sendingRef = useRef(false);
  const catalogAttempt = useRef<{ catalogModelId: string; clientMessageId: string } | null>(null);
  const previousScrollHeight = useRef<number | null>(null);
  const inputId = useId();
  const catalogPickerId = useId();
  const canSend = conversation?.canSend ?? initialCanSend;
  const readOnly = !canSend && !loadIssue;
  const canShareCatalog = side === 'STAFF' && canSend && Boolean(conversationId);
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
    async (signal: AbortSignal): Promise<PollOutcome> => {
      if (!conversationId) return 'unchanged';
      try {
        const after = newest.current || undefined;
        const result = await listChatMessages(conversationId, { after }, signal);
        if (signal.aborted) return 'unchanged';
        if (!after) setHasOlder(result.hasMore);
        let changed = false;
        if (result.messages.length) {
          newest.current = result.messages.at(-1)?.sequence ?? 0;
          setMessages((current) => [...current, ...result.messages]);
          changed = true;
        }
        // Chỉ cập nhật khi thông tin cuộc trò chuyện đổi, để không vẽ lại mỗi lần hỏi.
        const snapshot = JSON.stringify(result.conversation);
        if (snapshot !== conversationSnapshot.current) {
          conversationSnapshot.current = snapshot;
          setConversation(result.conversation);
          changed = true;
        }
        setLoaded(true);
        setLoadIssue('');
        return changed ? 'changed' : 'unchanged';
      } catch (error) {
        if (signal.aborted) return 'unchanged';
        if (error instanceof ApiClientError && [403, 404].includes(error.status)) {
          newest.current = 0;
          conversationSnapshot.current = '';
          setMessages([]);
          setConversation(undefined);
        }
        setLoadIssue('Chưa tải được tin nhắn.');
        return 'failed';
      }
    },
    [conversationId],
  );
  useChatPolling(conversationId ? load : undefined, retry);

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

  function refreshAfterSend(id: string) {
    setConversationId(id);
    pinned.current = true;
    setRetry((current) => current + 1);
    onActivity();
  }

  async function shareModel(catalogModelId: string) {
    if (!conversationId || !canShareCatalog || loadIssue || sendingRef.current) return;
    const attempt =
      catalogAttempt.current?.catalogModelId === catalogModelId
        ? catalogAttempt.current
        : { catalogModelId, clientMessageId: crypto.randomUUID() };
    catalogAttempt.current = attempt;
    sendingRef.current = true;
    setSending(true);
    setSendIssue('');
    try {
      const { conversationId: id } = await sendChatMessage({ conversationId }, attempt);
      catalogAttempt.current = null;
      setPickingCatalog(false);
      refreshAfterSend(id);
    } catch (error) {
      setSendIssue(
        error instanceof ApiClientError && error.code === 'CHAT_CATALOG_NOT_AVAILABLE'
          ? 'Mẫu này đã ngừng hiển thị. Hãy chọn mẫu khác.'
          : 'Chưa gửi được mẫu. Hãy thử lại.',
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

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
      refreshAfterSend(result.conversationId);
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
          <div className="chat-empty">
            {conversationId && !loaded ? (
              <Skeleton label="Đang tải tin nhắn" />
            ) : (
              'Chưa có tin nhắn.'
            )}
          </div>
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
                {message.catalogItem ? (
                  <div className="chat-catalog-card">
                    {message.catalogItem.imageUrl && (
                      <div className="chat-catalog-image">
                        <ImageWithFallback src={message.catalogItem.imageUrl} alt="" compact />
                      </div>
                    )}
                    <div>
                      <strong>{message.catalogItem.name}</strong>
                      {message.catalogItem.published ? (
                        catalogLink?.(message.catalogItem.id)
                      ) : (
                        <span>Mẫu đã ngừng hiển thị</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <p>{message.text}</p>
                )}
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
      {pickingCatalog && canShareCatalog && !loadIssue && (
        <ChatCatalogPicker id={catalogPickerId} sending={sending} onSend={shareModel} />
      )}
      {readOnly ? (
        <p className="chat-read-only">
          {conversation?.branch.status === 'INACTIVE' || !initialConversation
            ? 'Chi nhánh đã ngừng nhận tin nhắn.'
            : 'Tài khoản này chỉ có quyền xem tin nhắn.'}
        </p>
      ) : (
        <form
          className={canShareCatalog ? 'chat-compose chat-compose--staff' : 'chat-compose'}
          onSubmit={(event) => void submit(event)}
        >
          {sendIssue && (
            <p className="chat-send-issue" role="alert">
              {sendIssue}
            </p>
          )}
          {canShareCatalog && (
            <Button
              type="button"
              variant="secondary"
              aria-label={pickingCatalog ? 'Đóng chọn mẫu' : 'Chọn mẫu gửi cho khách'}
              aria-expanded={pickingCatalog}
              aria-controls={pickingCatalog ? catalogPickerId : undefined}
              disabled={sending || !!loadIssue}
              onClick={() => {
                setPickingCatalog(!pickingCatalog);
                setSendIssue('');
              }}
            >
              {pickingCatalog ? 'Đóng' : '+ Mẫu'}
            </Button>
          )}
          <label htmlFor={inputId} className="sr-only">
            Tin nhắn
          </label>
          <textarea
            id={inputId}
            placeholder="Nhập tin nhắn (Enter để gửi, Shift+Enter xuống dòng)"
            maxLength={2000}
            rows={1}
            value={draft.text}
            disabled={sending}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (draft.text.trim()) event.currentTarget.form?.requestSubmit();
            }}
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
