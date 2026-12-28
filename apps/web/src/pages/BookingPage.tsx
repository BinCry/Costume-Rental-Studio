import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Navigate } from '../App';
import {
  Button,
  EmptyState,
  Feedback,
  Field,
  Icon,
  Skeleton,
  TextAreaField,
} from '../components/ui';
import { defaultRentalDate, money } from '../components/support';
import { useFixtureResource } from '../components/useFixtureResource';
import { fixtureAdapter } from '../fixtures/adapter';
import { studioAdapter } from '../fixtures/studio';
import type { BookingDraft, DemoScenario, QuoteSnapshot } from '../fixtures/types';
import {
  apiEnabled,
  createPaymentCheckout,
  getOwnCustomerProfile,
  hasAccessToken,
  hasPendingRentalOrder,
  pendingRentalSummary,
  paymentCheckoutUrl,
  recoverPendingRentalOrder,
  type RecoveredRentalOrder,
} from '../api/client';
import { formatLocalDateTime } from '../utils/date-format';
import { displayPhone, isValidPhone } from '../utils/phone';
import { rentalPeriodIssues } from '../utils/rental-period';
import { useBranchOptions } from '../components/useBranchOptions';
import { BranchAddressNote } from '../components/BranchAddressNote';
import { quoteNeedsConfirmation } from './quoteConfirmation';
import { clearBookingDraft, readResumedBooking, storeBookingDraft } from './bookingResume';
import { cancellationPolicyText } from './rentalPolicyText';
import { cartUnitLimit } from '../cart/cartModel';
import { costumeOptions } from '../cart/costumeOptions';
import { CostumeThumb } from '../cart/CostumeThumb';
import { QuantityStepper } from '../cart/QuantityStepper';
import { cartStore } from '../cart/useCart';

const quoteDelay = 300;
const loadCatalog = (scenario: DemoScenario) => fixtureAdapter.listCatalog(scenario);
function lateReturnPolicyText(quote: QuoteSnapshot | undefined, apiMode: boolean) {
  const dueRule =
    'Hạn trả là thời điểm ghi trên đơn; đệm lịch nội bộ không kéo dài thời gian thuê.';
  if (quote?.lateFeePercentPerDay === undefined) {
    return apiMode
      ? 'Báo giá chưa trả về mức phí trả trễ. Hãy xác nhận với studio trước khi gửi yêu cầu. ' +
          dueRule
      : 'Bản minh họa không mô phỏng phí trả trễ; studio cần xác nhận chính sách trước khi áp dụng. ' +
          dueRule;
  }
  const rate = Math.max(0, quote.lateFeePercentPerDay);
  if (rate === 0) return 'Chính sách trong báo giá hiện không cấu hình phí trả trễ. ' + dueRule;
  const grace = Math.max(0, quote.lateGraceMinutes ?? 0);
  return `Sau ${grace} phút ân hạn, phụ phí là ${rate}% giá thuê của từng bộ cho mỗi 24 giờ trễ đã bắt đầu, tối đa 100% tiền thuê của bộ đó. Tiền cọc được quyết toán riêng sau khi nhận và kiểm tra đồ. ${dueRule}`;
}

const contactIssue = 'Nhập tên và số điện thoại liên hệ hợp lệ.';
const emptyDraft: BookingDraft = {
  costumeId: '',
  variant: '',
  quantity: 0,
  items: [],
  branch: '',
  pickup: '',
  returnAt: '',
  name: '',
  phone: '',
  note: '',
};
/** "Thuê ngay" carries its one costume in the link; the cart stays as it is. */
function linkedDraft(context: URLSearchParams): BookingDraft {
  const value = (key: string) => context.get(key)?.trim() ?? '';
  const costumeId = value('costume');
  const variant = value('variant');
  const pickup = value('pickup');
  const returnAt = value('returnAt');
  if (!costumeId || !variant) return emptyDraft;
  return {
    ...emptyDraft,
    costumeId,
    variant,
    quantity: 1,
    items: [{ costumeId, variant, quantity: 1 }],
    branch: value('branch'),
    pickup: pickup ? pickup : defaultRentalDate(1),
    returnAt: returnAt ? returnAt : defaultRentalDate(3),
  };
}

export function BookingPage({
  scenario,
  go,
  initialContext,
  onCustomerCreated,
  customerAuthenticated = false,
  renderChat,
}: {
  scenario: DemoScenario;
  go: Navigate;
  initialContext: URLSearchParams;
  onCustomerCreated?: (code: string) => void;
  customerAuthenticated?: boolean;
  renderChat?: (branch: string, saveBooking?: () => void) => ReactNode;
}) {
  const apiMode = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  const {
    options: branchOptions,
    addresses: branchAddresses,
    ready: branchOptionsReady,
    error: branchOptionsError,
    retry: retryBranches,
  } = useBranchOptions();
  const [resumed] = useState(() =>
    readResumedBooking(
      customerAuthenticated && hasPendingRentalOrder()
        ? new URLSearchParams('resume=1')
        : initialContext,
      emptyDraft,
    ),
  );
  const [draftState, setDraft] = useState<BookingDraft>(
    () => resumed?.draft ?? linkedDraft(initialContext),
  );
  const [quote, setQuote] = useState<QuoteSnapshot>();
  const [promotionCode, setPromotionCode] = useState('');
  const [appliedPromotionCode, setAppliedPromotionCode] = useState('');
  const [promotionIssue, setPromotionIssue] = useState('');
  const [quoteIssue, setQuoteIssue] = useState('');
  const [quoteIssueCode, setQuoteIssueCode] = useState('');
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const [submittedId, setSubmittedId] = useState('');
  const [submittedDetails, setSubmittedDetails] = useState<RecoveredRentalOrder>();
  const [copyIssue, setCopyIssue] = useState('');
  const [pendingRequest, setPendingRequest] = useState(hasPendingRentalOrder);
  const quoteRequestRef = useRef(0);
  const submittingRef = useRef(false);
  const contactRef = useRef<HTMLElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const issueRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!issue) return;
    const target =
      contactRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? issueRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [issue]);
  useEffect(() => {
    if (!submittedId) return;
    window.scrollTo({ top: 0 });
    successHeadingRef.current?.focus({ preventScroll: true });
  }, [submittedId]);
  const { loading, data, error, retry } = useFixtureResource(scenario, loadCatalog);
  useEffect(() => {
    if (!apiMode || !hasAccessToken()) return;
    let active = true;
    void getOwnCustomerProfile()
      .then((profile) => {
        if (!active) return;
        setDraft((current) => ({
          ...current,
          name: current.name.trim() ? current.name : profile.displayName,
          phone: current.phone.trim() ? current.phone : displayPhone(profile.phone),
        }));
      })
      .catch(() => {
        // The order form remains editable when a profile is unavailable.
      });
    return () => {
      active = false;
    };
  }, [apiMode]);

  const lines = draftState.items ?? [];
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const draft: BookingDraft = {
    ...draftState,
    quantity: totalQuantity,
    branch: draftState.branch || (branchOptions[0] ?? ''),
  };
  const { fromCart } = draft;
  const rows = lines.map((line) => {
    const costume = data?.find((entry) => entry.id === line.costumeId);
    const option = costumeOptions(costume).find((entry) => entry.value === line.variant);
    const quoted = quote?.lines?.find(
      (entry) =>
        entry.variantId === option?.variantId ||
        entry.variantId === `${line.costumeId}:${line.variant}`,
    );
    return {
      line,
      costume,
      option,
      problem:
        data && !option
          ? 'Mẫu hoặc size/màu này đã ngừng cho thuê.'
          : quoted && quoted.availableUnits < quoted.quantity
            ? `Cần ${quoted.quantity} bộ, hiện còn ${quoted.availableUnits} bộ cho kỳ thuê này.`
            : undefined,
    };
  });
  const dates = rentalPeriodIssues(draft.pickup, draft.returnAt);
  const scheduleIssue =
    dates.pickupIssue ??
    dates.returnIssue ??
    (branchOptionsReady && branchOptions.length > 0 && !branchOptions.includes(draft.branch)
      ? 'Chi nhánh này không còn nhận đặt thuê.'
      : undefined);
  const orderable =
    !!data && branchOptionsReady && !!draft.branch && rows.length > 0 && !scheduleIssue
      ? rows.every((row) => row.option)
      : false;
  const editSelection = () => {
    if (fromCart) {
      go('cart');
      return;
    }
    go('detail', {
      ...Object.fromEntries(
        [...initialContext.entries()].filter(([key]) =>
          ['category', 'size', 'color', 'search', 'sort'].includes(key),
        ),
      ),
      id: lines[0].costumeId,
      ...(apiMode ? { variantCode: lines[0].variant } : {}),
      branch: draft.branch,
      pickup: draft.pickup,
      returnAt: draft.returnAt,
    });
  };
  const update = (key: 'name' | 'phone' | 'note', value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setIssue('');
  };
  const changeQuantity = (quantity: number) => {
    quoteRequestRef.current += 1;
    setQuote(undefined);
    setQuoteIssue('');
    setIssue('');
    setDraft((current) => ({
      ...current,
      quantity,
      items: current.items?.map((line) => ({ ...line, quantity })),
    }));
  };
  const loadQuote = async (requestedPromotionCode = appliedPromotionCode) => {
    const requestId = ++quoteRequestRef.current;
    const isCurrent = () => requestId === quoteRequestRef.current;
    const publicEstimate = apiMode && !customerAuthenticated;
    setBusy(true);
    setPromotionIssue('');
    setQuoteIssue('');
    setQuoteIssueCode('');
    try {
      const result = await fixtureAdapter.getQuote(draft, scenario, {
        promotionCode: requestedPromotionCode || undefined,
        publicEstimate,
      });
      if (!isCurrent()) return;
      setQuote(result);
      setAppliedPromotionCode(result.promotionCode ?? '');
      setPromotionCode(result.promotionCode ?? '');
      if (requestedPromotionCode && !result.promotionCode)
        setPromotionIssue('Mã ưu đãi chưa được áp dụng vào báo giá này.');
    } catch (caught) {
      if (!isCurrent()) return;
      const message = caught instanceof Error ? caught.message : 'Chưa tải được báo giá.';
      setQuote(undefined);
      setAppliedPromotionCode('');
      if (requestedPromotionCode) {
        setPromotionIssue(message);
        const withoutCode = await fixtureAdapter
          .getQuote(draft, scenario, { publicEstimate })
          .catch(() => undefined);
        if (!isCurrent()) return;
        setQuote(withoutCode);
        if (!withoutCode) setQuoteIssue('Chưa tải được báo giá.');
      } else {
        const code =
          caught && typeof caught === 'object' && 'code' in caught ? caught.code : undefined;
        setQuoteIssue(message);
        setQuoteIssueCode(typeof code === 'string' ? code : '');
      }
    } finally {
      if (isCurrent()) setBusy(false);
    }
  };
  const quoteWanted = orderable && !pendingRequest && !submittedId;
  useEffect(() => {
    if (!quoteWanted) return;
    const timer = window.setTimeout(() => void loadQuote(), quoteDelay);
    return () => window.clearTimeout(timer);
    // Đồ và lịch chỉ đổi qua số bộ; các giá trị khác được đọc khi tải báo giá.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteWanted, totalQuantity, customerAuthenticated]);
  const submitIssue = () => {
    if (scheduleIssue) return scheduleIssue;
    if (!orderable) return 'Kiểm tra lại đồ đã chọn trước khi gửi.';
    if (!quote) return 'Cần báo giá trước khi gửi.';
    if (quote.available === false) return 'Không đủ bộ cho kỳ thuê này. Hãy sửa lại lựa chọn.';
    if (promotionCode.trim().toUpperCase() !== appliedPromotionCode)
      return 'Hãy áp dụng hoặc bỏ mã ưu đãi để cập nhật báo giá trước khi gửi.';
    if (!draft.name.trim() || !isValidPhone(draft.phone)) return contactIssue;
    return '';
  };
  const submit = async (reserveOnline = false) => {
    if (submittingRef.current || submittedId) return;
    if (pendingRequest) {
      void recoverPending();
      return;
    }
    if (apiMode && !customerAuthenticated) {
      continueToAuth('login');
      return;
    }
    const message = submitIssue();
    if (message || !quote) {
      setIssue(message || 'Cần báo giá hợp lệ.');
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setIssue('');
    try {
      const refreshedQuote = await fixtureAdapter.getQuote(draft, scenario, {
        promotionCode: appliedPromotionCode || undefined,
      });
      if (quoteNeedsConfirmation(quote, refreshedQuote)) {
        setQuote(refreshedQuote);
        setAppliedPromotionCode(refreshedQuote.promotionCode ?? '');
        setPromotionCode(refreshedQuote.promotionCode ?? '');
        setIssue(
          refreshedQuote.available === false
            ? 'Một bộ đã hết trong kỳ thuê này. Hãy sửa lại lựa chọn.'
            : 'Báo giá hoặc điều kiện thuê đã đổi. Hãy xem lại trước khi gửi.',
        );
        return;
      }
      if (apiMode) {
        try {
          storeBookingDraft(draft);
        } catch {
          setIssue(
            'Trình duyệt chưa lưu được lần gửi. Hãy bật lưu trữ phiên hoặc thử trình duyệt khác.',
          );
          return;
        }
      }
      const id = await fixtureAdapter.submitBooking(
        draft,
        refreshedQuote,
        scenario,
        undefined,
        reserveOnline,
      );
      clearBookingDraft();
      if (fromCart)
        void cartStore.afterOrder(rows.flatMap(({ option }) => (option ? [option.variantId] : [])));
      if (apiMode) onCustomerCreated?.('');
      else onCustomerCreated?.(studioAdapter.recordBooking(id, draft, quote));
      if (reserveOnline) {
        const amount = refreshedQuote.advanceDepositVnd ?? 0;
        if (amount > 0) {
          try {
            const checkout = await createPaymentCheckout(id, 'DEPOSIT', amount, { advance: true });
            const url = paymentCheckoutUrl(checkout.checkoutUrl);
            if (checkout.payment.status === 'PENDING' && url) {
              setSubmittedId(id);
              window.location.assign(url);
              return;
            }
          } catch {
            go('myRentalDetail', { order: id, checkout: 'retry' });
            return;
          }
        }
        go('myRentalDetail', { order: id });
        return;
      }
      setSubmittedId(id);
    } catch (caught) {
      const code =
        caught && typeof caught === 'object' && 'code' in caught ? caught.code : undefined;
      if (
        code === 'QUOTE_CHANGED' ||
        code === 'UNIT_UNAVAILABLE' ||
        code === 'ONLINE_DEPOSIT_UNAVAILABLE'
      ) {
        await loadQuote();
        setIssue(
          code === 'UNIT_UNAVAILABLE'
            ? 'Một bộ vừa được người khác đặt. Hãy sửa lại lựa chọn.'
            : code === 'ONLINE_DEPOSIT_UNAVAILABLE'
              ? 'Chưa thể đặt cọc online cho lịch này. Hãy xem báo giá mới hoặc gửi yêu cầu.'
              : 'Báo giá đã đổi trước khi tạo yêu cầu. Hãy xem lại giá mới rồi gửi lại.',
        );
      } else {
        const uncertain = hasPendingRentalOrder();
        setPendingRequest(uncertain);
        setIssue(
          uncertain
            ? 'Chưa xác nhận được kết quả gửi. Hãy kiểm tra lần gửi này trước khi tạo yêu cầu khác.'
            : caught instanceof Error
              ? caught.message
              : 'Chưa gửi được yêu cầu.',
        );
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };
  const recoverPending = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setIssue('');
    try {
      const result = await recoverPendingRentalOrder();
      setPendingRequest(false);
      if (result) {
        clearBookingDraft();
        void cartStore.afterOrder([]);
        onCustomerCreated?.('');
        if (result.onlineDeposit) go('myRentalDetail', { order: result.code });
        else {
          setSubmittedDetails(result);
          setSubmittedId(result.code);
        }
      }
    } catch (caught) {
      const code =
        caught && typeof caught === 'object' && 'code' in caught
          ? (caught as { code?: unknown }).code
          : undefined;
      if (code === 'QUOTE_CHANGED') {
        // The page loads a new quote as soon as the pending request is gone.
        setPendingRequest(false);
        setIssue('Báo giá đã đổi. Hãy xem lại giá mới trước khi gửi.');
      } else if (code === 'PENDING_ORDER_ACCOUNT_CHANGED') {
        setPendingRequest(false);
        setDraft(emptyDraft);
        clearBookingDraft();
        setIssue(
          caught instanceof Error ? caught.message : 'Hãy kiểm tra tài khoản đang đăng nhập.',
        );
      } else {
        setPendingRequest(hasPendingRentalOrder());
        setIssue(caught instanceof Error ? caught.message : 'Chưa kiểm tra được lần gửi trước.');
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };
  const continueToAuth = (destination: 'login' | 'register') => {
    try {
      storeBookingDraft(draftState);
      go(destination, { next: '/dat-thue?resume=1' });
    } catch {
      setIssue(
        `Chưa thể lưu lựa chọn để tiếp tục sau khi ${destination === 'login' ? 'đăng nhập' : 'đăng ký'}. Hãy thử lại hoặc giữ nguyên trang này.`,
      );
    }
  };
  const issueShownAtField = issue === contactIssue;
  const requiresAuthentication = /AUTH|SESSION|UNAUTHORIZED/i.test(quoteIssueCode);
  const advanceDeposit = apiMode ? quote?.advanceDepositVnd : undefined;
  const editLabel = fromCart ? 'Sửa giỏ' : 'Đổi size hoặc lịch';
  if (submittedId)
    return (
      <div className="page booking-page">
        <div className="booking-success">
          <span className="success-symbol">
            <Icon name="check" size={32} />
          </span>
          <p className="eyebrow">YÊU CẦU ĐÃ GỬI</p>
          <h1 tabIndex={-1} ref={successHeadingRef}>
            {apiMode ? 'Yêu cầu đã được tạo' : 'Yêu cầu xem thử đã được tạo'}
          </h1>
          <p className="success-code">
            Mã yêu cầu <strong>{submittedId}</strong>
            {apiMode && (
              <Button
                variant="secondary"
                onClick={() => {
                  if (!navigator.clipboard?.writeText) {
                    setCopyIssue('Bạn có thể chọn và sao chép mã yêu cầu bên cạnh.');
                    return;
                  }
                  void navigator.clipboard
                    .writeText(submittedId)
                    .then(() => setCopyIssue('Đã sao chép mã yêu cầu.'))
                    .catch(() =>
                      setCopyIssue('Chưa sao chép được. Bạn có thể chọn và sao chép mã bên cạnh.'),
                    );
                }}
              >
                Sao chép mã
              </Button>
            )}
          </p>
          {copyIssue && (
            <p role="status" className="field-hint">
              {copyIssue}
            </p>
          )}
          <Feedback
            tone={apiMode ? 'info' : 'warning'}
            title={
              apiMode ? 'Chờ Studio xác nhận' : 'Đây là bản xem thử; studio chưa nhận yêu cầu này.'
            }
          >
            {apiMode
              ? 'Studio kiểm tra lịch và xác nhận trong giờ mở cửa của chi nhánh. Sau khi xác nhận, bạn thanh toán trong chi tiết đơn; trạng thái mới hiện ở mục Đơn của tôi.'
              : 'Thông tin chỉ được lưu tạm trong trình duyệt này, không tạo đơn thật.'}
          </Feedback>
          <div className="booking-success-details">
            <div>
              <span>Chi nhánh</span>
              <strong>{submittedDetails?.branch ?? draft.branch}</strong>
            </div>
            <div>
              <span>Nhận</span>
              <strong>{submittedDetails?.pickup ?? formatLocalDateTime(draft.pickup)}</strong>
            </div>
            <div>
              <span>Trả</span>
              <strong>{submittedDetails?.returnAt ?? formatLocalDateTime(draft.returnAt)}</strong>
            </div>
            <div>
              <span>Trang phục</span>
              <strong>{submittedDetails?.quantity ?? totalQuantity} bộ</strong>
            </div>
            {quote && (
              <div>
                <span>Tổng dự kiến (gồm cọc hoàn lại)</span>
                <strong>{money(quote.amountDueAtPickup)}</strong>
              </div>
            )}
          </div>
          <Button onClick={() => go('myRentalDetail', { order: submittedId })}>
            Theo dõi yêu cầu <Icon name="arrow" size={18} />
          </Button>
        </div>
        {renderChat?.(draft.branch)}
      </div>
    );
  if (pendingRequest) {
    const summary = pendingRentalSummary();
    return (
      <div className="page booking-page">
        <div className="booking-success booking-pending">
          <h1>Kiểm tra yêu cầu vừa gửi</h1>
          <p>Máy chủ chưa xác nhận kết quả. Lần gửi trước được giữ trong phiên này.</p>
          {summary && customerAuthenticated && (
            <p className="booking-pending-summary">
              {summary.quantity} bộ · {summary.branch} · Nhận {formatLocalDateTime(summary.pickup)}
            </p>
          )}
          {issue && (
            <Feedback tone="warning" title="Chưa rõ kết quả">
              {issue}
            </Feedback>
          )}
          {customerAuthenticated ? (
            <Button onClick={() => void recoverPending()} loading={busy}>
              Kiểm tra và tiếp tục lần gửi trước
            </Button>
          ) : (
            <Button onClick={() => go('login', { next: '/dat-thue' })}>
              Đăng nhập để kiểm tra
            </Button>
          )}
          <Button variant="secondary" onClick={() => go('myRentals')}>
            Đơn của tôi
          </Button>
        </div>
        {renderChat?.(draft.branch, () => storeBookingDraft(draft))}
      </div>
    );
  }
  if (!lines.length)
    return (
      <div className="page booking-page">
        <EmptyState
          title="Chưa có trang phục để đặt"
          action={<Button onClick={() => go('cart')}>Về giỏ thuê</Button>}
        >
          {issue || 'Chọn món trong giỏ thuê rồi bấm Đặt thuê.'}
        </EmptyState>
        {renderChat?.(draft.branch)}
      </div>
    );
  return (
    <div className="page booking-page">
      <div className="booking-heading">
        <button type="button" className="text-link" onClick={editSelection}>
          {fromCart ? '← Về giỏ thuê' : '← Về trang phục vừa xem'}
        </button>
        <h1>Gửi yêu cầu thuê</h1>
        {resumed?.expired && (
          <p className="booking-resume-notice" role="status">
            Đã khôi phục lựa chọn cũ. Kiểm tra lại lịch, báo giá và nhập lại liên hệ.
          </p>
        )}
      </div>
      <div className="booking-layout">
        <div className="booking-main">
          <section className="booking-panel" aria-labelledby="booking-items-heading">
            <div className="booking-panel-head">
              <h2 id="booking-items-heading">Trang phục · {totalQuantity} bộ</h2>
              <button type="button" className="text-button" onClick={editSelection}>
                {editLabel}
              </button>
            </div>
            {error && (
              <Feedback
                tone="danger"
                title="Không tải được mẫu trang phục"
                action={
                  <Button variant="secondary" onClick={retry}>
                    Thử lại
                  </Button>
                }
              >
                {error}
              </Feedback>
            )}
            {loading && !data ? (
              <Skeleton label="Đang tải trang phục" size="row" lines={lines.length} />
            ) : (
              <ul className="booking-items">
                {rows.map(({ line, costume, option, problem }) => {
                  const name = costume?.name ?? 'Mẫu chưa tải được';
                  return (
                    <li key={`${line.costumeId}:${line.variant}`}>
                      <CostumeThumb costume={costume} />
                      <div>
                        <strong>{name}</strong>
                        <span className="muted">{option?.label ?? line.variant}</span>
                        {problem && (
                          <p className="field-error" role="status">
                            {problem}
                          </p>
                        )}
                      </div>
                      <div className="booking-item-amount">
                        {option && <span>{money(option.price)}/ngày</span>}
                        {fromCart ? (
                          <span>× {line.quantity}</span>
                        ) : (
                          <QuantityStepper
                            name={name}
                            value={line.quantity}
                            max={cartUnitLimit}
                            onChange={changeQuantity}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="booking-schedule">
              <strong>{draft.branch || 'Đang tải chi nhánh…'}</strong>
              <span>
                Nhận {formatLocalDateTime(draft.pickup)} → Trả {formatLocalDateTime(draft.returnAt)}
              </span>
              <BranchAddressNote
                branchName={draft.branch}
                address={branchAddresses[draft.branch]}
              />
              {scheduleIssue && (
                <p className="field-error" role="status">
                  {scheduleIssue} Bấm “{editLabel}” để chọn lại.
                </p>
              )}
            </div>
            {branchOptionsError && (
              <Feedback tone="danger" title="Chưa tải được danh sách chi nhánh">
                Hãy thử lại trước khi tiếp tục đặt thuê.{' '}
                <button type="button" className="text-button" onClick={retryBranches}>
                  Thử lại
                </button>
              </Feedback>
            )}
          </section>
          <section
            className="booking-panel form-stack"
            aria-labelledby="booking-contact-heading"
            ref={contactRef}
          >
            <h2 id="booking-contact-heading">Liên hệ nhận đồ</h2>
            <div className="field-group">
              <div className="two-fields">
                <Field
                  label="Tên liên hệ"
                  placeholder="Ví dụ: Nguyễn An"
                  autoComplete="name"
                  value={draft.name}
                  onChange={(event) => update('name', event.target.value)}
                  error={issue && !draft.name.trim() ? 'Nhập tên người thuê.' : undefined}
                />
                <Field
                  label="Số điện thoại"
                  placeholder="09xx xxx xxx"
                  type="tel"
                  autoComplete="tel"
                  value={draft.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  error={
                    issue && !isValidPhone(draft.phone) ? 'Nhập số điện thoại hợp lệ.' : undefined
                  }
                />
              </div>
              {apiMode && customerAuthenticated && (
                <p className="field-hint">Liên hệ này chỉ áp dụng cho yêu cầu đang gửi.</p>
              )}
            </div>
            <TextAreaField
              label="Ghi chú cho studio (không bắt buộc)"
              rows={4}
              placeholder="Thông tin cần lưu ý khi nhận đồ"
              value={draft.note}
              onChange={(event) => update('note', event.target.value)}
            />
          </section>
        </div>
        <section className="booking-panel booking-summary" aria-labelledby="booking-quote-heading">
          <h2 id="booking-quote-heading">Báo giá</h2>
          {quoteIssue && (
            <Feedback
              tone="danger"
              className="booking-quote-error"
              title={
                requiresAuthentication
                  ? 'Phiên đăng nhập cần được làm mới'
                  : 'Chưa tải được báo giá'
              }
              action={
                <Button
                  variant="secondary"
                  loading={busy}
                  onClick={() =>
                    requiresAuthentication ? continueToAuth('login') : void loadQuote()
                  }
                >
                  {requiresAuthentication ? 'Đăng nhập lại' : 'Thử lại'}
                </Button>
              }
            >
              {quoteIssue}
            </Feedback>
          )}
          {apiMode && customerAuthenticated && (
            <details className="booking-promotion-details">
              <summary>
                Mã ưu đãi {quote?.promotionCode ? `· ${quote.promotionCode}` : '(nếu có)'}
              </summary>
              <div className="promotion-entry">
                <div className="promotion-entry__field">
                  <Field
                    label="Mã ưu đãi"
                    autoCapitalize="characters"
                    maxLength={100}
                    placeholder="Nhập mã ưu đãi nếu có"
                    value={promotionCode}
                    onChange={(event) => {
                      setPromotionCode(event.target.value.toUpperCase());
                      setPromotionIssue('');
                    }}
                  />
                  {promotionIssue && (
                    <p className="field-error" role="alert">
                      {promotionIssue}
                    </p>
                  )}
                  {quote?.promotionCode &&
                    appliedPromotionCode === promotionCode.trim().toUpperCase() && (
                      <p className="field-hint">Đã giảm {money(quote.discount)}.</p>
                    )}
                  {promotionCode.trim() &&
                    promotionCode.trim().toUpperCase() !== appliedPromotionCode && (
                      <p className="field-hint" role="status">
                        Bấm “Áp dụng” để trừ mã vào báo giá.
                      </p>
                    )}
                </div>
                <Button
                  variant="secondary"
                  type="button"
                  loading={busy}
                  disabled={
                    busy ||
                    (promotionCode.trim().toUpperCase() === appliedPromotionCode && !promotionIssue)
                  }
                  onClick={() => {
                    setIssue('');
                    void loadQuote(promotionCode.trim().toUpperCase());
                  }}
                >
                  Áp dụng
                </Button>
              </div>
            </details>
          )}
          {quote ? (
            <>
              <div className="confirm-summary">
                <div>
                  <span>Thời gian tính thuê</span>
                  <strong>{quote.daysLabel}</strong>
                </div>
                <div>
                  <span>Tiền thuê</span>
                  <strong>{money(quote.rental)}</strong>
                </div>
                {quote.promotionCode && (
                  <div>
                    <span>Giảm giá · {quote.promotionCode}</span>
                    <strong>−{money(quote.discount)}</strong>
                  </div>
                )}
                <div>
                  <span>Tiền cọc (hoàn lại)</span>
                  <strong>{money(quote.deposit)}</strong>
                </div>
                <div className="booking-total">
                  <span>Tổng dự kiến</span>
                  <strong>{money(quote.amountDueAtPickup)}</strong>
                </div>
                {advanceDeposit !== undefined && advanceDeposit > 0 && (
                  <>
                    <div>
                      <span>Cọc giữ chỗ (trả ngay, nằm trong tiền cọc)</span>
                      <strong>{money(advanceDeposit)}</strong>
                    </div>
                    <div>
                      <span>Cọc còn lại</span>
                      <strong>{money(quote.deposit - advanceDeposit)}</strong>
                    </div>
                    <div>
                      <span>Trả khi nhận đồ (tiền thuê và cọc còn lại)</span>
                      <strong>{money(quote.amountDueAtPickup - advanceDeposit)}</strong>
                    </div>
                  </>
                )}
              </div>
              <p className="inline-note">
                Giá giữ đến {quote.expiresAt}.
                {customerAuthenticated &&
                  advanceDeposit === undefined &&
                  ' Chưa cần thanh toán: bạn trả tiền sau khi Studio xác nhận.'}
              </p>
              <PolicyDetails title="Chính sách trả trễ, cọc và hủy đơn">
                <p className="inline-note">{lateReturnPolicyText(quote, apiMode)}</p>
                <p className="inline-note">{cancellationPolicyText(quote, apiMode)}</p>
              </PolicyDetails>
            </>
          ) : (
            !quoteIssue &&
            (quoteWanted || (loading && !scheduleIssue) ? (
              <Skeleton label="Đang tính báo giá" />
            ) : (
              <p className="inline-note">Báo giá hiện sau khi bạn sửa lại lựa chọn.</p>
            ))
          )}
          {issue && !issueShownAtField && (
            <div ref={issueRef} tabIndex={-1} className="booking-issue">
              <Feedback tone="danger" title="Chưa thể tiếp tục">
                {issue}
              </Feedback>
            </div>
          )}
          <div className="booking-actions">
            <Button
              onClick={() => {
                if (apiMode && !customerAuthenticated) continueToAuth('login');
                else void submit(advanceDeposit !== undefined);
              }}
              loading={busy}
              disabled={!quote || quote.available === false || !orderable}
            >
              {apiMode && !customerAuthenticated
                ? 'Đăng nhập để gửi yêu cầu'
                : advanceDeposit === undefined
                  ? 'Gửi yêu cầu thuê'
                  : advanceDeposit > 0
                    ? `Đặt cọc ${money(advanceDeposit)}`
                    : 'Đặt thuê'}
            </Button>
            {apiMode && !customerAuthenticated && (
              <p className="inline-note">
                Lựa chọn và liên hệ được giữ lại.{' '}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => continueToAuth('register')}
                >
                  Tạo tài khoản
                </button>
              </p>
            )}
            {customerAuthenticated && (advanceDeposit ?? 0) > 0 && (
              <>
                <Button variant="quiet" disabled={busy} onClick={() => void submit()}>
                  Gửi yêu cầu, trả tiền sau
                </Button>
                <p className="inline-note">
                  Đặt cọc online: giữ đồ ngay, không cần chờ Studio xác nhận. Gửi yêu cầu: chờ
                  Studio xác nhận, rồi trả online hoặc tại quầy trước khi nhận đồ.
                </p>
              </>
            )}
          </div>
        </section>
      </div>
      {renderChat?.(draft.branch, () => storeBookingDraft(draft))}
    </div>
  );
}

function PolicyDetails({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="policy-details">
      <summary>{title}</summary>
      <div className="policy-details-body">{children}</div>
    </details>
  );
}
