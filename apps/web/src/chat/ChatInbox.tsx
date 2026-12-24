import { useCallback, useState } from 'react';
import { listChatConversations, type ChatConversation } from '../api/client';
import { pathFor, type Navigate } from '../app/routes';
import { PageHeading, Panel } from '../components/studio';
import { Button, DetailDialog, Skeleton } from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';
import { chatDraftKey } from './chatDraft';
import { ChatThread } from './ChatThread';
import { createPollSnapshot, useChatPolling, type PollOutcome } from './useChatPolling';
import './chat.css';

export function ChatInbox({
  branchId,
  branchName,
  accountId,
  orderScreen,
  canReadOrders,
  go,
}: {
  branchId: string;
  branchName: string;
  accountId: string;
  orderScreen: 'adminOrders' | 'orders';
  canReadOrders: boolean;
  go: Navigate;
}) {
  const [waiting, setWaiting] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof listChatConversations>>>();
  const [issue, setIssue] = useState('');
  const [selected, setSelected] = useState<ChatConversation>();
  const refresh = useCallback(() => setRevision((current) => current + 1), []);
  const [snapshot] = useState(createPollSnapshot);
  const load = useCallback(
    async (signal: AbortSignal): Promise<PollOutcome> => {
      try {
        const data = await listChatConversations({ branchId, waiting, page }, signal);
        if (signal.aborted) return 'unchanged';
        const lastPage = Math.max(1, data.pagination?.totalPages ?? 1);
        if (page > lastPage) {
          setPage(lastPage);
          return 'changed';
        }
        setIssue('');
        // Chỉ cập nhật khi danh sách đổi, để không vẽ lại mỗi lần hỏi.
        if (!snapshot.update(`${branchId}|${waiting}|${page}`, data)) return 'unchanged';
        setResult(data);
        return 'changed';
      } catch {
        if (signal.aborted) return 'unchanged';
        snapshot.reset();
        setResult(undefined);
        setIssue('Chưa tải được hộp thư của chi nhánh.');
        return 'failed';
      }
    },
    [branchId, waiting, page, snapshot],
  );
  useChatPolling(load, revision);

  return (
    <div className="page chat-inbox">
      <PageHeading title="Tin nhắn" />
      <Panel title={branchName}>
        <div className="chat-inbox-toolbar">
          <label className="chat-waiting-filter">
            <input
              type="checkbox"
              checked={waiting}
              onChange={(event) => {
                setWaiting(event.target.checked);
                setPage(1);
                setResult(undefined);
                snapshot.reset();
              }}
            />
            Chờ trả lời
          </label>
          {issue && (
            <Button variant="secondary" type="button" onClick={refresh}>
              Thử lại
            </Button>
          )}
        </div>
        {issue ? (
          <p className="chat-send-issue" role="alert">
            {issue}
          </p>
        ) : !result?.items.length ? (
          <div className="chat-empty">
            {!result ? (
              <Skeleton label="Đang tải tin nhắn" size="row" />
            ) : waiting ? (
              'Không có tin nhắn chờ trả lời.'
            ) : (
              'Chưa có cuộc trò chuyện.'
            )}
          </div>
        ) : (
          <div className="chat-table-scroll" tabIndex={0} aria-label="Danh sách cuộc trò chuyện">
            <table className="chat-inbox-table">
              <thead>
                <tr>
                  <th scope="col">Khách hàng</th>
                  <th scope="col" className="chat-inbox-updated-at">
                    Cập nhật
                  </th>
                  <th scope="col" className="chat-inbox-status-heading">
                    Trạng thái
                  </th>
                  <th scope="col">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((item) => {
                  const updatedAt = formatVietnamDateTime(item.lastMessageAt);
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.customerName}</strong>
                        {item.unread && <span className="chat-new-dot">Bạn chưa xem</span>}
                        <time
                          className="chat-inbox-mobile-updated-at"
                          dateTime={item.lastMessageAt}
                        >
                          {updatedAt}
                        </time>
                      </td>
                      <td className="chat-inbox-updated-at">
                        <time dateTime={item.lastMessageAt}>{updatedAt}</time>
                      </td>
                      <td>
                        <span
                          className={
                            item.awaitingReply ? 'chat-reply-state is-waiting' : 'chat-reply-state'
                          }
                        >
                          {item.awaitingReply ? 'Khách đang chờ trả lời' : 'Studio đã trả lời'}
                        </span>
                      </td>
                      <td>
                        <Button
                          variant="quiet"
                          type="button"
                          onClick={() => setSelected(item)}
                          aria-label={`Mở cuộc trò chuyện với ${item.customerName}`}
                        >
                          Mở
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {(result?.pagination?.totalPages ?? 0) > 1 && (
          <div className="chat-pagination">
            <Button
              variant="secondary"
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Trước
            </Button>
            <span>
              Trang {page} / {result?.pagination?.totalPages}
            </span>
            <Button
              variant="secondary"
              type="button"
              disabled={page >= (result?.pagination?.totalPages ?? 1)}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </Button>
          </div>
        )}
      </Panel>
      {selected && (
        <DetailDialog
          title={selected.customerName}
          onClose={() => setSelected(undefined)}
          closeLabel="Đóng cuộc trò chuyện"
          className="chat-inbox-dialog"
        >
          <p className="chat-inbox-context">{selected.branch.name}</p>
          <ChatThread
            key={selected.id}
            side="STAFF"
            initialConversation={selected}
            initialCanSend={selected.canSend}
            draftKey={chatDraftKey(accountId, selected.id)}
            onActivity={refresh}
            orderLink={
              canReadOrders
                ? (orderCode) => (
                    <a
                      href={pathFor(orderScreen, { order: orderCode })}
                      onClick={(event) => {
                        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
                          return;
                        event.preventDefault();
                        go(orderScreen, { order: orderCode });
                      }}
                    >
                      Đơn {orderCode}
                    </a>
                  )
                : undefined
            }
          />
        </DetailDialog>
      )}
    </div>
  );
}
