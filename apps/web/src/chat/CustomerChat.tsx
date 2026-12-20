import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  getChatContext,
  getChatUnread,
  type ChatBranchSummary,
  type ChatContext,
  type ChatTarget,
} from '../api/client';
import { pathFor, type Navigate } from '../app/routes';
import { BranchAddressNote } from '../components/BranchAddressNote';
import { BranchDirectoryContext } from '../components/useBranchOptions';
import { Button, Icon } from '../components/ui';
import {
  chatDraftKey,
  chatLoginKey,
  readChatStorage,
  saveChatStorage,
  targetKey,
  type ChatDraft,
} from './chatDraft';
import { ChatThread } from './ChatThread';
import { useChatPolling, type PollOutcome } from './useChatPolling';
import './chat.css';

interface ChatLogin {
  customerId?: string;
  branchId?: string;
  target: ChatTarget;
  draft: ChatDraft;
}

interface Coordinates {
  latitude: number;
  longitude: number;
}
function distanceKm(from: Coordinates, to: Coordinates) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitude = radians(to.latitude - from.latitude);
  const longitude = radians(to.longitude - from.longitude);
  const a =
    Math.sin(latitude / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitude / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function CustomerChat({
  go,
  customerId,
  preferredBranch,
  orderCode,
  resume,
  saveBooking,
}: {
  go: Navigate;
  customerId?: string;
  preferredBranch?: string;
  orderCode?: string;
  resume: boolean;
  saveBooking?: () => void;
}) {
  const directory = useContext(BranchDirectoryContext);
  const [handoff] = useState(() => {
    if (!customerId || !resume) return;
    const pending = readChatStorage<ChatLogin>(chatLoginKey);
    if (pending && (!pending.customerId || pending.customerId === customerId)) return pending;
  });
  const [open, setOpen] = useState(Boolean(customerId && resume));
  const [selection, setSelection] = useState<ChatTarget | undefined>(handoff?.target);
  const [branchChats, setBranchChats] = useState<{ unread: number; branches: ChatBranchSummary[] }>(
    {
      unread: 0,
      branches: [],
    },
  );
  const [unreadRevision, setUnreadRevision] = useState(0);
  const [contextRevision, setContextRevision] = useState(0);
  const [context, setContext] = useState<{ key: string; data?: ChatContext; failed?: boolean }>();
  const [distances, setDistances] = useState<Record<string, number>>({});
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  const launcherRef = useRef<HTMLButtonElement>(null);
  const locationRequest = useRef(0);
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const panelId = useId();
  const branchFieldId = useId();
  const options = directory?.items ?? [];
  const branchesWithCoordinates = options.flatMap((branch) =>
    typeof branch.latitude === 'number' && typeof branch.longitude === 'number'
      ? [{ id: branch.id, latitude: branch.latitude, longitude: branch.longitude }]
      : [],
  );
  const canFindNearest = Boolean(
    window.isSecureContext && navigator.geolocation && branchesWithCoordinates.length,
  );
  const preferredId = preferredBranch ? directory?.ids[preferredBranch] : undefined;
  const target =
    selection ?? (orderCode ? { orderCode } : preferredId ? { branchId: preferredId } : undefined);
  const targetOrder = target && 'orderCode' in target ? target.orderCode : undefined;
  const targetBranch = target && 'branchId' in target ? target.branchId : undefined;
  const contextKey = target ? targetKey(target) : '';
  const currentContext = context?.key === contextKey ? context : undefined;
  const linkedBranch = currentContext?.data?.branch;
  const selectedBranchId = targetBranch ?? linkedBranch?.id;
  const bookingPage = !!saveBooking;

  useEffect(() => {
    if (!customerId || !resume) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('chat')) {
      url.searchParams.delete('chat');
      window.history.replaceState(window.history.state, '', url);
    }
    try {
      if (handoff) {
        const key = targetKey(handoff.branchId ? { branchId: handoff.branchId } : handoff.target);
        saveChatStorage(chatDraftKey(customerId, key), handoff.draft);
      }
      saveChatStorage(chatLoginKey);
    } catch {
      // The resumed draft remains in the open conversation when storage is unavailable.
    }
  }, [customerId, handoff, resume]);

  useEffect(() => {
    if (!open || !customerId || (!targetOrder && !targetBranch)) return;
    const controller = new AbortController();
    const currentTarget = targetOrder ? { orderCode: targetOrder } : { branchId: targetBranch! };
    void getChatContext(currentTarget, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (targetOrder) {
          const previousKey = chatDraftKey(customerId, contextKey);
          const previousDraft = readChatStorage<ChatDraft>(previousKey);
          const branchKey = chatDraftKey(customerId, targetKey({ branchId: data.branch.id }));
          if (previousDraft && !readChatStorage<ChatDraft>(branchKey)) {
            try {
              saveChatStorage(branchKey, previousDraft);
              saveChatStorage(previousKey);
            } catch {
              // The order draft remains available if storage is full.
            }
          }
        }
        setContext({ key: contextKey, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setContext({ key: contextKey, failed: true });
      });
    return () => controller.abort();
  }, [open, customerId, targetOrder, targetBranch, contextKey, contextRevision]);

  const unreadSnapshot = useRef('');
  const refreshUnread = useCallback(async (signal: AbortSignal): Promise<PollOutcome> => {
    try {
      const result = await getChatUnread(signal);
      if (signal.aborted) return 'unchanged';
      const next = JSON.stringify(result);
      if (next === unreadSnapshot.current) return 'unchanged';
      unreadSnapshot.current = next;
      setBranchChats(result);
      return 'changed';
    } catch {
      // A later refresh will recover the unread badge.
      return 'failed';
    }
  }, []);
  useChatPolling(customerId ? refreshUnread : undefined, unreadRevision);
  const onActivity = useCallback(() => setUnreadRevision((current) => current + 1), []);

  useEffect(() => {
    if (!open) return;
    headingRef.current?.focus({ preventScroll: true });
    const panel = panelRef.current;
    const viewport = window.visualViewport;
    if (!panel || !viewport) return;
    const adjust = () => {
      panel.style.setProperty('--chat-visible-height', `${viewport.height}px`);
      panel.style.setProperty(
        '--chat-keyboard-inset',
        `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
      );
    };
    adjust();
    viewport.addEventListener('resize', adjust);
    viewport.addEventListener('scroll', adjust);
    return () => {
      viewport.removeEventListener('resize', adjust);
      viewport.removeEventListener('scroll', adjust);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!bookingPage || open) return;
    const button = launcherRef.current;
    const actions = document.querySelector<HTMLElement>('[data-chat-clearance]');
    if (!button || !actions) return;

    let lift = 0;
    let frame = 0;
    const position = () => {
      frame = 0;
      const bubble = button.getBoundingClientRect();
      const row = actions.getBoundingClientRect();
      const gap = 8;
      const overlaps =
        row.right > bubble.left &&
        row.left < bubble.right &&
        row.bottom > bubble.top + lift - gap &&
        row.top < bubble.bottom + lift + gap;
      const nextLift = overlaps ? Math.max(0, Math.ceil(bubble.bottom + lift - row.top + gap)) : 0;
      if (nextLift !== lift) {
        lift = nextLift;
        button.style.setProperty('--chat-lift', `${lift}px`);
      }
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(position);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(actions.parentElement ?? actions);
    observer.observe(actions);
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    position();
    return () => {
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      button.style.removeProperty('--chat-lift');
    };
  }, [bookingPage, open]);

  function close() {
    setOpen(false);
    setContext(undefined);
    locationRequest.current += 1;
    setLocating(false);
    setLocationNotice('');
    window.requestAnimationFrame(() => launcherRef.current?.focus({ preventScroll: true }));
  }

  function signIn(draft?: ChatDraft) {
    if (draft && customerId && target) {
      saveChatStorage(chatLoginKey, {
        customerId,
        branchId: selectedBranchId,
        target,
        draft,
      } satisfies ChatLogin);
    }
    const returnTo = new URL(window.location.href);
    returnTo.searchParams.set('chat', '1');
    if (saveBooking) {
      try {
        saveBooking();
        returnTo.searchParams.set('resume', '1');
      } catch {
        // Login is still available when the booking draft cannot be saved.
      }
    }
    go('login', { next: returnTo.pathname + returnTo.search + returnTo.hash });
  }

  function findNearest() {
    if (!canFindNearest) return;
    setLocating(true);
    setLocationNotice('');
    const request = ++locationRequest.current;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== locationRequest.current) return;
        const nearby = branchesWithCoordinates
          .map((branch) => ({ id: branch.id, km: distanceKm(coords, branch) }))
          .sort((left, right) => left.km - right.km);
        setDistances(Object.fromEntries(nearby.map(({ id, km }) => [id, km])));
        if (nearby[0]) {
          if (nearby[0].id !== targetBranch) setContext(undefined);
          setSelection({ branchId: nearby[0].id });
        }
        setLocationNotice(
          branchesWithCoordinates.length < options.length
            ? 'Khoảng cách hiển thị cho các chi nhánh đã có tọa độ.'
            : '',
        );
        setLocating(false);
      },
      () => {
        if (request !== locationRequest.current) return;
        setLocationNotice('Chưa xác định được vị trí. Hãy chọn chi nhánh theo địa chỉ.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  }

  const branches = new Map(branchChats.branches.map((branch) => [branch.id, branch]));
  for (const { id, name, address } of options) {
    branches.set(id, {
      id,
      name,
      address,
      status: 'ACTIVE',
      unread: branches.get(id)?.unread ?? false,
    });
  }
  if (linkedBranch && !branches.has(linkedBranch.id)) {
    branches.set(linkedBranch.id, { ...linkedBranch, unread: false });
  }
  const sortedBranches = [...branches.values()].sort(
    (left, right) =>
      Number(left.status === 'INACTIVE') - Number(right.status === 'INACTIVE') ||
      (distances[left.id] ?? Infinity) - (distances[right.id] ?? Infinity) ||
      left.name.localeCompare(right.name, 'vi'),
  );
  const visibleBranch = selectedBranchId ? branches.get(selectedBranchId) : undefined;
  const { unread } = branchChats;
  const draftKey = chatDraftKey(
    customerId ?? 'guest',
    selectedBranchId ? targetKey({ branchId: selectedBranchId }) : contextKey,
  );
  return createPortal(
    <>
      <button
        type="button"
        ref={launcherRef}
        className={bookingPage ? 'chat-launcher chat-launcher--booking' : 'chat-launcher'}
        onClick={() => {
          if (orderCode) setSelection(undefined);
          setOpen(true);
        }}
        aria-controls={panelId}
        aria-expanded={open}
        aria-label={unread ? `Nhắn với Studio, ${unread} chi nhánh có tin mới` : 'Nhắn với Studio'}
        hidden={open}
      >
        <Icon name="message" size={23} />
        <span className="chat-launcher-label">Nhắn với Studio</span>
        {!!unread && (
          <span className="chat-unread-count" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <section
          id={panelId}
          ref={panelRef}
          className={customerId ? 'chat-widget' : 'chat-widget chat-widget--guest'}
          role="dialog"
          aria-labelledby={headingId}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              close();
            }
          }}
        >
          <header className="chat-widget-header">
            <h2 id={headingId} tabIndex={-1} ref={headingRef}>
              Nhắn với Studio
            </h2>
            <button className="icon-button" type="button" onClick={close} aria-label="Đóng chat">
              <Icon name="close" />
            </button>
          </header>
          {!customerId ? (
            <div className="chat-sign-in">
              <Button type="button" onClick={() => signIn()}>
                Đăng nhập để gửi tin nhắn
              </Button>
            </div>
          ) : (
            <>
              <div className="chat-widget-destination">
                <label htmlFor={branchFieldId} className="sr-only">
                  Chi nhánh nhận tin
                </label>
                <div className="chat-branch-controls">
                  <select
                    id={branchFieldId}
                    value={selectedBranchId ?? ''}
                    onChange={(event) => {
                      locationRequest.current += 1;
                      setLocating(false);
                      setSelection({ branchId: event.target.value });
                      setContext(undefined);
                      setLocationNotice('');
                    }}
                  >
                    <option value="" disabled>
                      Chọn chi nhánh
                    </option>
                    {sortedBranches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                        {branch.status === 'INACTIVE' && ' · Ngừng hoạt động'}
                        {branch.unread && ' · Tin mới'}
                        {distances[branch.id] !== undefined
                          ? ` · ${distances[branch.id].toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`
                          : ''}
                      </option>
                    ))}
                  </select>
                  {canFindNearest && (
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={findNearest}
                      loading={locating}
                    >
                      <Icon name="pin" size={16} /> Gần tôi
                    </Button>
                  )}
                </div>
                {visibleBranch && (
                  <BranchAddressNote
                    branchName={visibleBranch.name}
                    address={visibleBranch.address ?? undefined}
                  />
                )}
                {currentContext?.data?.orderCode && (
                  <p className="chat-order-chip">
                    <span>
                      Đang hỏi về đơn <strong>{currentContext.data.orderCode}</strong>
                    </span>
                    <button
                      type="button"
                      aria-label={`Bỏ gắn đơn ${currentContext.data.orderCode}, nhắn chung với chi nhánh`}
                      onClick={() => {
                        const branchId = currentContext.data?.branch.id;
                        if (!branchId) return;
                        setSelection({ branchId });
                        setContext(undefined);
                      }}
                    >
                      ×
                    </button>
                  </p>
                )}
                {locationNotice && (
                  <p className="chat-location-note" role="status">
                    {locationNotice}
                  </p>
                )}
                {directory?.error && (
                  <div className="chat-load-issue" role="alert">
                    <span>Chưa tải được chi nhánh.</span>
                    <Button variant="quiet" type="button" onClick={directory.retry}>
                      Tải lại
                    </Button>
                  </div>
                )}
              </div>
              {currentContext?.failed ? (
                <div className="chat-load-issue" role="alert">
                  <span>Chưa mở được cuộc trò chuyện.</span>
                  <Button
                    variant="quiet"
                    type="button"
                    onClick={() => setContextRevision((current) => current + 1)}
                  >
                    Thử lại
                  </Button>
                </div>
              ) : target && currentContext?.data ? (
                <ChatThread
                  key={draftKey}
                  side="CUSTOMER"
                  initialConversation={currentContext?.data?.conversation ?? undefined}
                  target={target}
                  draftKey={draftKey}
                  initialCanSend={linkedBranch?.status !== 'INACTIVE'}
                  onActivity={onActivity}
                  onLogin={signIn}
                  catalogLink={(modelId) => {
                    const params = {
                      id: modelId,
                      ...(linkedBranch?.status === 'ACTIVE' ? { branch: linkedBranch.name } : {}),
                    };
                    return (
                      <a
                        href={pathFor('detail', params)}
                        onClick={(event) => {
                          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
                            return;
                          event.preventDefault();
                          go('detail', params);
                        }}
                      >
                        Xem mẫu
                      </a>
                    );
                  }}
                />
              ) : (
                <p className="chat-empty">
                  {target || !directory?.ready
                    ? 'Đang tải cuộc trò chuyện…'
                    : 'Chọn chi nhánh để bắt đầu.'}
                </p>
              )}
            </>
          )}
        </section>
      )}
    </>,
    document.body,
  );
}
