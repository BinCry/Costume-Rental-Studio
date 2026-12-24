import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Navigate } from '../App';
import { ImageWithFallback } from '../components/ImageWithFallback';
import {
  Button,
  EmptyState,
  Feedback,
  DateTimeField,
  Field,
  Icon,
  SelectField,
  SkeletonGrid,
  TextAreaField,
  Skeleton,
} from '../components/ui';
import { defaultRentalDate, money } from '../components/support';
import { useFixtureResource } from '../components/useFixtureResource';
import { branches, fixtureAdapter, fixtureCatalog, fixturePeriod } from '../fixtures/adapter';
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
import {
  formatLocalDateTime,
  minimumRentalDateTime,
  minimumRentalReturnDateTime,
} from '../utils/date-format';
import { isValidPhone } from '../utils/phone';
import { rentalPeriodIssues } from '../utils/rental-period';
import { useBranchOptions } from '../components/useBranchOptions';
import { BranchAddressNote } from '../components/BranchAddressNote';
import { quoteNeedsConfirmation } from './quoteConfirmation';
import { bookingDraftStorageKey, readResumedBooking, type ResumedBooking } from './bookingResume';
import { displayPhone } from '../utils/phone';
import { colorLabel } from '../components/statusLabels';
import { cancellationPolicyText } from './rentalPolicyText';
import type { CartLine, CartState } from '../cart/cartModel';
import type { CartSnapshot } from '../cart/cartStore';
import { cartStore } from '../cart/useCart';

const steps = ['Chọn bộ, lịch & báo giá', 'Liên hệ & gửi'];
type BookingLine = NonNullable<BookingDraft['items']>[number];

function revealBookingField(target: HTMLElement | null | undefined, panel: HTMLElement | null) {
  if (!target) return;
  target.focus({ preventScroll: true });
  if (panel && getComputedStyle(panel).overflowY === 'auto') {
    const fieldBounds = target.getBoundingClientRect();
    const panelBounds = panel.getBoundingClientRect();
    panel.scrollBy({
      top: (fieldBounds.top + fieldBounds.bottom - panelBounds.top - panelBounds.bottom) / 2,
      behavior: 'instant',
    });
  } else {
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
}

function storeBookingDraft(draft: BookingDraft) {
  window.sessionStorage.setItem(
    bookingDraftStorageKey,
    JSON.stringify({ savedAt: Date.now(), draft }),
  );
}
/** Costumes and schedule come from the cart; contact details stay with the draft. */
function withCart(draft: BookingDraft, cart: CartState): BookingDraft {
  return {
    ...draft,
    ...cart.schedule,
    items: cart.lines.map(({ costumeId, variant, quantity }) => ({ costumeId, variant, quantity })),
  };
}
/** An old or fallback link still carries a costume that is not in the cart. */
function linkedCostume() {
  return new URLSearchParams(window.location.search).get('costume');
}
function startingDraft(draft: BookingDraft, cart: CartSnapshot): BookingDraft {
  const usable = cart.status === 'ready' || cart.unmerged;
  if (!usable || !cart.state.lines.length) return draft;
  const merged = withCart(draft, cart.state);
  const linked = linkedCostume();
  const line = linked ? draft.items?.find((entry) => entry.costumeId === linked) : undefined;
  const present = merged.items!.some(
    (entry) => entry.costumeId === linked && (!line?.variant || entry.variant === line.variant),
  );
  return line && !present ? { ...merged, items: [...merged.items!, line] } : merged;
}
const cartSaveDelay = 500;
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
const pickerPageSize = 5;
const baseDraft: BookingDraft = {
  costumeId: 'ao-dai-lina',
  variant: 'M / Hồng phấn',
  quantity: 1,
  branch: branches[0],
  pickup: fixturePeriod.pickup,
  returnAt: fixturePeriod.returnAt,
  name: '',
  phone: '',
  note: '',
};

const initialDraft = (
  costumeId?: string,
  context?: URLSearchParams,
  resumed?: ResumedBooking,
): BookingDraft => {
  const selected = fixtureCatalog.find((entry) => entry.id === costumeId);
  const variants = selected?.sizes.map((size) => `${size} / ${selected.colors[0]}`) ?? [];
  const requestedVariant = context?.get('variant') ?? '';
  const requestedBranch = context?.get('branch');
  const requestedPickup = context?.get('pickup');
  const requestedReturn = context?.get('returnAt');
  const apiMode = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  if (resumed) return resumed.draft;
  const selectedVariant = variants.includes(requestedVariant)
    ? requestedVariant
    : apiMode
      ? costumeId
        ? requestedVariant
        : ''
      : (variants[0] ?? baseDraft.variant);
  return {
    ...baseDraft,
    // Live mode must never start from the sample costume: it is not in the real catalog.
    costumeId: costumeId ?? (apiMode ? '' : baseDraft.costumeId),
    variant: selectedVariant,
    items:
      costumeId || !apiMode
        ? [{ costumeId: costumeId ?? baseDraft.costumeId, variant: selectedVariant, quantity: 1 }]
        : [],
    branch: requestedBranch?.trim() ? requestedBranch : apiMode ? '' : baseDraft.branch,
    pickup: requestedPickup?.trim()
      ? requestedPickup
      : apiMode
        ? defaultRentalDate(1)
        : baseDraft.pickup,
    returnAt: requestedReturn?.trim()
      ? requestedReturn
      : apiMode
        ? defaultRentalDate(3)
        : baseDraft.returnAt,
  };
};

export function BookingPage({
  scenario,
  go,
  costumeId,
  initialContext,
  onCustomerCreated,
  customerAuthenticated = false,
  renderChat,
  cart,
}: {
  scenario: DemoScenario;
  go: Navigate;
  costumeId?: string;
  initialContext: URLSearchParams;
  onCustomerCreated?: (code: string) => void;
  customerAuthenticated?: boolean;
  renderChat?: (branch: string, saveBooking?: () => void) => ReactNode;
  cart: CartSnapshot;
}) {
  const cartUsable = cart.status === 'ready' || cart.unmerged;
  const sourceCostumeId = costumeId ?? initialContext.get('from') ?? undefined;
  const apiMode = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  const {
    options: branchOptions,
    addresses: branchAddresses,
    ready: branchOptionsReady,
    error: branchOptionsError,
    retry: retryBranches,
  } = useBranchOptions();
  const [step, setStep] = useState(0);
  const [resumed] = useState(() =>
    readResumedBooking(
      customerAuthenticated && hasPendingRentalOrder()
        ? new URLSearchParams('resume=1')
        : initialContext,
      baseDraft,
    ),
  );
  const [draftState, setDraft] = useState<BookingDraft>(() =>
    startingDraft(initialDraft(costumeId, initialContext, resumed), cart),
  );
  const [pickerClosed, setPickerClosed] = useState(
    () => !!sourceCostumeId || !!resumed || cart.state.lines.length > 0,
  );
  const [costumeQuery, setCostumeQuery] = useState('');
  const [pickerPage, setPickerPage] = useState(1);
  const [quote, setQuote] = useState<QuoteSnapshot>();
  const [promotionCode, setPromotionCode] = useState('');
  const [appliedPromotionCode, setAppliedPromotionCode] = useState('');
  const [promotionIssue, setPromotionIssue] = useState('');
  const [quoteIssue, setQuoteIssue] = useState('');
  const [quoteIssueCode, setQuoteIssueCode] = useState('');
  const [issue, setIssue] = useState('');
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [submittedId, setSubmittedId] = useState('');
  const [submittedDetails, setSubmittedDetails] = useState<RecoveredRentalOrder>();
  const [copyIssue, setCopyIssue] = useState('');
  const [pendingRequest, setPendingRequest] = useState(hasPendingRentalOrder);
  const quoteRequestRef = useRef(0);
  const revealQuoteResult = useRef(false);
  const submittingRef = useRef(false);
  const panelRef = useRef<HTMLElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const quoteHeadingRef = useRef<HTMLHeadingElement>(null);
  const quoteErrorRef = useRef<HTMLDivElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const issueRef = useRef<HTMLDivElement>(null);
  const previousStepRef = useRef(step);
  useEffect(() => {
    const updateTime = () => setCurrentTime(Date.now());
    const initialTimer = window.setTimeout(updateTime, 0);
    const interval = window.setInterval(updateTime, 60_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    if (previousStepRef.current === step) return;
    previousStepRef.current = step;
    stepHeadingRef.current?.focus({ preventScroll: true });
    const panel = panelRef.current;
    if (step === 0 && panel && getComputedStyle(panel).overflowY === 'auto') {
      window.scrollTo({ top: 0, behavior: 'instant' });
      panel.scrollTop = 0;
    } else {
      stepHeadingRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [step]);
  useEffect(() => {
    if (!issue) return;
    const invalidField = panelRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    revealBookingField(invalidField ?? issueRef.current, panelRef.current);
  }, [issue]);
  useLayoutEffect(() => {
    if (!revealQuoteResult.current) return;
    const result =
      quoteHeadingRef.current ??
      quoteErrorRef.current ??
      panelRef.current?.querySelector<HTMLElement>('[data-stock-shortage] select');
    if (!result) return;
    revealQuoteResult.current = false;
    revealBookingField(result, panelRef.current);
  }, [quote, quoteIssue]);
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
  const catalog = data ?? (apiMode ? [] : fixtureCatalog);
  const choicesFor = (costumeId: string) => {
    const costume = catalog.find((entry) => entry.id === costumeId);
    return costume?.apiVariants?.length
      ? costume.apiVariants.map((variant) => ({
          value: variant.code,
          label: `${variant.size} / ${colorLabel(variant.color)}`,
        }))
      : costume
        ? costume.sizes.map((size) => ({
            value: `${size} / ${costume.colors[0]}`,
            label: `${size} / ${costume.colors[0]}`,
          }))
        : [];
  };
  const rawLines =
    draftState.items ??
    (draftState.costumeId
      ? [
          {
            costumeId: draftState.costumeId,
            variant: draftState.variant,
            quantity: draftState.quantity,
          },
        ]
      : []);
  const cartLineFor = (line: BookingLine) =>
    cart.state.lines.find(
      (entry) => entry.costumeId === line.costumeId && entry.variant === line.variant,
    );
  const isRetired = (line: BookingLine) =>
    apiMode && !!data?.length && !data.some((entry) => entry.id === line.costumeId);
  const lines = rawLines.map((line) => {
    const options = choicesFor(line.costumeId);
    return {
      ...line,
      variant:
        line.variant && options.length && !options.some((option) => option.value === line.variant)
          ? apiMode
            ? ''
            : options[0].value
          : line.variant,
    };
  });
  const selectedCostumes = new Map<string, { line: BookingLine; index: number }[]>();
  for (const [index, line] of lines.entries()) {
    const selections = selectedCostumes.get(line.costumeId) ?? [];
    selections.push({ line, index });
    selectedCostumes.set(line.costumeId, selections);
  }
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const summaryLines = lines.map((line) => ({
    name:
      catalog.find((entry) => entry.id === line.costumeId)?.name ??
      cartLineFor(line)?.name ??
      'Mẫu chưa tải',
    variant:
      choicesFor(line.costumeId).find((option) => option.value === line.variant)?.label ??
      cartLineFor(line)?.label ??
      (line.variant || 'Chưa chọn size/màu'),
    quantity: line.quantity,
  }));
  const draft = {
    ...draftState,
    items: lines,
    costumeId: lines[0]?.costumeId ?? '',
    variant: lines[0]?.variant ?? '',
    quantity: totalQuantity,
    branch: branchOptions.includes(draftState.branch)
      ? draftState.branch
      : (branchOptions[0] ?? (apiMode ? '' : draftState.branch)),
  };
  const backToCatalog = () =>
    go('catalog', {
      ...Object.fromEntries(
        [...initialContext.entries()].filter(([key]) =>
          ['category', 'size', 'color', 'search', 'sort'].includes(key),
        ),
      ),
      branch: draft.branch,
      pickup: draft.pickup,
      returnAt: draft.returnAt,
    });
  const leaveBooking = () => {
    if (!sourceCostumeId) {
      backToCatalog();
      return;
    }
    go('detail', {
      ...Object.fromEntries(
        [...initialContext.entries()].filter(([key]) =>
          ['category', 'size', 'color', 'search', 'sort'].includes(key),
        ),
      ),
      id: sourceCostumeId,
      branch: draft.branch,
      pickup: draft.pickup,
      returnAt: draft.returnAt,
    });
  };
  const filteredCostumes = [...(data ?? [])]
    .filter((entry) =>
      entry.name.toLocaleLowerCase('vi').includes(costumeQuery.trim().toLocaleLowerCase('vi')),
    )
    .sort((left, right) => {
      const leftSelected = lines.some((line) => line.costumeId === left.id);
      const rightSelected = lines.some((line) => line.costumeId === right.id);
      if (leftSelected !== rightSelected) return leftSelected ? -1 : 1;
      return left.name.localeCompare(right.name, 'vi');
    });
  const pickerPageCount = Math.max(1, Math.ceil(filteredCostumes.length / pickerPageSize));
  const currentPickerPage = Math.min(pickerPage, pickerPageCount);
  const invalidateQuote = () => {
    quoteRequestRef.current += 1;
    revealQuoteResult.current = false;
    setQuote(undefined);
    setQuoteIssue('');
    setQuoteIssueCode('');
    if (!submittingRef.current) setBusy(false);
  };
  /** Undefined while a line is incomplete, so a half-typed quantity never reaches the cart. */
  const cartLinesFor = (nextLines: BookingLine[]): CartLine[] | undefined => {
    const result: CartLine[] = [];
    for (const line of nextLines) {
      const stored = cartLineFor(line);
      const costume = catalog.find((entry) => entry.id === line.costumeId);
      const variant = costume?.apiVariants?.find((entry) => entry.code === line.variant);
      const variantId =
        variant?.id ??
        stored?.variantId ??
        (!apiMode && line.variant ? `${line.costumeId}|${line.variant}` : undefined);
      if (!variantId || !Number.isInteger(line.quantity) || line.quantity < 1) return undefined;
      result.push({
        ...line,
        variantId,
        name: costume?.name ?? stored?.name ?? '',
        label: variant
          ? `${variant.size} / ${colorLabel(variant.color)}`
          : (stored?.label ?? line.variant),
        active: stored?.active ?? true,
      });
    }
    return result;
  };
  const pendingCart = useRef<Pick<CartState, 'lines' | 'schedule'>>(undefined);
  const cartTimer = useRef<number>(undefined);
  const saveCartNow = async () => {
    window.clearTimeout(cartTimer.current);
    const next = pendingCart.current;
    pendingCart.current = undefined;
    if (!next) return true;
    const result = await cartStore.save(next);
    if (result === 'saved' && linkedCostume()) {
      // The costume is in the cart now; reloading this link must not add it again.
      const url = new URL(window.location.href);
      url.searchParams.set('from', url.searchParams.get('costume')!);
      url.searchParams.delete('costume');
      url.searchParams.delete('variant');
      window.history.replaceState(window.history.state, '', url);
    }
    if (result !== 'changed') return true;
    window.clearTimeout(cartTimer.current);
    pendingCart.current = undefined;
    setDraft((current) => withCart(current, cartStore.getSnapshot().state));
    invalidateQuote();
    setStep(0);
    return false;
  };
  const saveCartSoon = (next: BookingDraft) => {
    window.clearTimeout(cartTimer.current);
    pendingCart.current = undefined;
    const nextLines = cartLinesFor(next.items ?? []);
    const { pickupIssue, returnIssue } = rentalPeriodIssues(next.pickup, next.returnAt);
    if (!cartUsable || !nextLines) return;
    const stored = cartStore.getSnapshot().state;
    if (!nextLines.length && !stored.lines.length) return;
    const scheduleReady =
      !pickupIssue && !returnIssue && next.branch && next.pickup && next.returnAt;
    pendingCart.current = {
      lines: nextLines,
      // Costume edits are kept even while the dates still need fixing.
      schedule: scheduleReady
        ? { branch: next.branch, pickup: next.pickup, returnAt: next.returnAt }
        : stored.schedule,
    };
    cartTimer.current = window.setTimeout(() => void saveCartNow(), cartSaveDelay);
    try {
      // Keep the login draft in step, or resuming it would bring removed costumes back.
      if (window.sessionStorage.getItem(bookingDraftStorageKey)) storeBookingDraft(next);
    } catch {
      // The cart itself does not need session storage.
    }
  };
  useEffect(() => {
    const flush = () => {
      window.clearTimeout(cartTimer.current);
      const next = pendingCart.current;
      pendingCart.current = undefined;
      if (next) void cartStore.save(next);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);
  const linkSavedRef = useRef(false);
  useEffect(() => {
    if (linkSavedRef.current || loading || !branchOptionsReady || !linkedCostume()) return;
    linkSavedRef.current = true;
    saveCartSoon(draft);
    // Chỉ lưu mẫu từ liên kết một lần, khi danh mục đã tải xong.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, branchOptionsReady]);
  const update = <K extends keyof BookingDraft>(key: K, value: BookingDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    if (['branch', 'pickup', 'returnAt'].includes(key)) {
      invalidateQuote();
      saveCartSoon({ ...draft, [key]: value });
    }
    setIssue('');
  };
  const updateLines = (nextLines: BookingLine[]) => {
    setDraft((current) => ({
      ...current,
      items: nextLines,
      costumeId: nextLines[0]?.costumeId ?? '',
      variant: nextLines[0]?.variant ?? '',
      quantity: nextLines.reduce((sum, line) => sum + line.quantity, 0),
    }));
    invalidateQuote();
    saveCartSoon({ ...draft, items: nextLines });
    setIssue('');
  };
  const addSize = (costumeId: string, variant: string) => {
    const newIndex = lines.length;
    updateLines([...lines, { costumeId, variant, quantity: 1 }]);
    requestAnimationFrame(() => {
      const panel = panelRef.current;
      revealBookingField(
        panel?.querySelector<HTMLSelectElement>(`[data-booking-line="${newIndex}"] select`),
        panel,
      );
    });
  };
  const { pickupIssue, returnIssue } = rentalPeriodIssues(draft.pickup, draft.returnAt);
  const canContinue = () => {
    const dates = rentalPeriodIssues(draft.pickup, draft.returnAt);
    const dateIssue = dates.pickupIssue ?? dates.returnIssue;
    if (dateIssue) return dateIssue;
    if (step === 0 || step === 1) {
      if (!lines.length) return 'Hãy thêm ít nhất một mẫu trang phục.';
      if (lines.some(isRetired)) return 'Bỏ mẫu đã ngừng cho thuê khỏi giỏ trước khi tiếp tục.';
      if (lines.some((line) => !line.variant)) return 'Chọn size và màu cho từng bộ.';
      if (
        totalQuantity < 1 ||
        totalQuantity > 50 ||
        lines.some(
          (line) =>
            !Number.isInteger(line.quantity) ||
            line.quantity < 1 ||
            !catalog.some((entry) => entry.id === line.costumeId) ||
            !choicesFor(line.costumeId).some((choice) => choice.value === line.variant),
        )
      )
        return 'Kiểm tra mẫu, size và số bộ ở từng dòng (tối đa 50 bộ).';
      if (!draft.branch || !draft.pickup || !draft.returnAt)
        return 'Chọn cùng chi nhánh và kỳ nhận/trả hợp lệ.';
      if (currentTime > 0 && new Date(draft.pickup).getTime() <= currentTime)
        return 'Giờ nhận đã qua. Hãy chọn thời điểm nhận trong tương lai.';
    }
    if (step === 0 && quote?.available === false)
      return 'Không đủ bộ cho kỳ thuê này. Hãy đổi size, mẫu, chi nhánh hoặc thời gian.';
    if (step === 0 && quote && promotionCode.trim().toUpperCase() !== appliedPromotionCode)
      return 'Áp dụng mã ưu đãi để cập nhật báo giá trước khi tiếp tục.';
    if (step === 1) {
      if (!quote) return 'Cần xem báo giá trước khi tiếp tục.';
      if (quote.available === false)
        return 'Không đủ bộ cho kỳ thuê này. Hãy đổi size, mẫu, chi nhánh hoặc thời gian.';
      if (promotionCode.trim().toUpperCase() !== appliedPromotionCode)
        return 'Hãy áp dụng hoặc bỏ mã ưu đãi để cập nhật báo giá trước khi tiếp tục.';
      if (!draft.name.trim() || !isValidPhone(draft.phone))
        return 'Nhập tên và số điện thoại liên hệ hợp lệ.';
    }
    return '';
  };
  const next = () => {
    const message = canContinue();
    if (message) {
      setIssue(message);
      return;
    }
    setIssue('');
    if (step === 0) {
      if (!quote) {
        loadQuoteAndReveal();
        return;
      }
      setStep(1);
      return;
    }
  };
  const loadQuote = async (requestedPromotionCode = appliedPromotionCode, revealResult = false) => {
    const dates = rentalPeriodIssues(draft.pickup, draft.returnAt);
    const dateIssue = dates.pickupIssue ?? dates.returnIssue;
    if (dateIssue || !draft.pickup || !draft.returnAt) {
      setIssue(dateIssue ?? 'Chọn thời điểm nhận và trả đồ trước khi tải báo giá.');
      return;
    }
    const requestId = ++quoteRequestRef.current;
    const normalizedCode = requestedPromotionCode.trim().toUpperCase();
    setBusy(true);
    setIssue('');
    setPromotionIssue('');
    setQuoteIssue('');
    setQuoteIssueCode('');
    setQuote(undefined);
    try {
      const result = await fixtureAdapter.getQuote(draft, scenario, {
        promotionCode: normalizedCode || undefined,
        publicEstimate: apiMode && !customerAuthenticated,
      });
      if (requestId === quoteRequestRef.current) {
        revealQuoteResult.current = revealResult;
        setQuote(result);
        setAppliedPromotionCode(result.promotionCode ?? '');
        setPromotionCode(result.promotionCode ?? '');
        if (normalizedCode && !result.promotionCode) {
          setPromotionIssue('Mã ưu đãi chưa được áp dụng vào báo giá này.');
          return false;
        }
        return true;
      }
      return false;
    } catch (caught) {
      if (requestId === quoteRequestRef.current) {
        const message = caught instanceof Error ? caught.message : 'Chưa tải được báo giá.';
        setQuote(undefined);
        setAppliedPromotionCode('');
        if (normalizedCode) {
          setPromotionIssue(message);
          try {
            const withoutCode = await fixtureAdapter.getQuote(draft, scenario, {
              publicEstimate: apiMode && !customerAuthenticated,
            });
            if (requestId === quoteRequestRef.current) {
              revealQuoteResult.current = revealResult;
              setQuote(withoutCode);
            }
          } catch {
            // Keep the rejection reason; the quote stays empty when it cannot be loaded either.
          }
        } else {
          const caughtCode =
            caught && typeof caught === 'object' && 'code' in caught
              ? (caught as { code?: unknown }).code
              : undefined;
          const code = typeof caughtCode === 'string' ? caughtCode : '';
          revealQuoteResult.current = revealResult;
          setQuoteIssue(message);
          setQuoteIssueCode(code);
        }
      }
      return false;
    } finally {
      if (requestId === quoteRequestRef.current) setBusy(false);
    }
  };
  const loadQuoteAndReveal = () => void loadQuote(appliedPromotionCode, true);
  const autoResumeRef = useRef(false);
  useEffect(() => {
    if (
      autoResumeRef.current ||
      loading ||
      !resumed ||
      resumed.expired ||
      !customerAuthenticated ||
      initialContext.get('resume') !== '1' ||
      lines.some(isRetired)
    )
      return;
    autoResumeRef.current = true;
    void loadQuote(appliedPromotionCode).then((ok) => {
      if (ok) setStep(1);
    });
    // loadQuote đọc draft hiện tại; chỉ cần chạy một lần khi danh mục tải xong.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, resumed, customerAuthenticated, initialContext]);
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
    const message = canContinue();
    if (message || !quote) {
      setIssue(message || 'Cần báo giá hợp lệ.');
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setIssue('');
    try {
      if (!(await saveCartNow())) {
        setIssue('Giỏ vừa được sửa trên thiết bị khác. Hãy xem lại đồ và báo giá trước khi gửi.');
        return;
      }
      const refreshedQuote = await fixtureAdapter.getQuote(draft, scenario, {
        promotionCode: appliedPromotionCode || undefined,
      });
      if (quoteNeedsConfirmation(quote, refreshedQuote)) {
        setQuote(refreshedQuote);
        setAppliedPromotionCode(refreshedQuote.promotionCode ?? '');
        setPromotionCode(refreshedQuote.promotionCode ?? '');
        setStep(0);
        setIssue(
          refreshedQuote.available === false
            ? 'Một bộ đã hết trong kỳ thuê này. Hãy đổi size, mẫu, chi nhánh hoặc lịch.'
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
      try {
        window.sessionStorage.removeItem(bookingDraftStorageKey);
      } catch {
        // Ignore unavailable session storage after the request has completed.
      }
      void cartStore.afterOrder((cartLinesFor(lines) ?? []).map((line) => line.variantId));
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
        setStep(0);
        await loadQuote();
        setIssue(
          code === 'UNIT_UNAVAILABLE'
            ? 'Một bộ vừa được người khác đặt. Hãy chọn lại mẫu, size hoặc lịch.'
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
        try {
          window.sessionStorage.removeItem(bookingDraftStorageKey);
        } catch {
          /* Completed. */
        }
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
        setPendingRequest(false);
        setStep(0);
        await loadQuote();
        setIssue('Báo giá đã đổi. Hãy xem lại giá mới trước khi gửi.');
      } else if (code === 'PENDING_ORDER_ACCOUNT_CHANGED') {
        setPendingRequest(false);
        setDraft(initialDraft(costumeId, initialContext));
        try {
          window.sessionStorage.removeItem(bookingDraftStorageKey);
        } catch {
          /* No draft. */
        }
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
  // These problems already show next to their field, so the general notice stays hidden.
  const issueShownAtField =
    step === 0
      ? !!pickupIssue ||
        !!returnIssue ||
        !draft.pickup ||
        !draft.returnAt ||
        (currentTime > 0 && new Date(draft.pickup).getTime() <= currentTime) ||
        lines.some((line) => !line.variant || line.quantity < 1)
      : !draft.name.trim() || !isValidPhone(draft.phone);
  const shortageShownAtField = !!quote?.lines?.some((line) => line.availableUnits < line.quantity);
  const requiresAuthentication = /AUTH|SESSION|UNAUTHORIZED/i.test(quoteIssueCode);
  const advanceDeposit = apiMode ? quote?.advanceDepositVnd : undefined;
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
  return (
    <div className={step === 0 ? 'page booking-page booking-page--selection' : 'page booking-page'}>
      <div className="booking-heading">
        <div>
          {step === 0 && (
            <button type="button" className="text-link" onClick={leaveBooking}>
              {sourceCostumeId ? '← Về trang phục vừa xem' : '← Về bộ sưu tập'}
            </button>
          )}
          <h1>Gửi yêu cầu thuê</h1>
          {resumed?.expired && (
            <p className="booking-resume-notice" role="status">
              Đã khôi phục lựa chọn cũ. Kiểm tra lại lịch, xem báo giá mới và nhập lại liên hệ.
            </p>
          )}
        </div>
        <nav className="step-progress" aria-label="Tiến độ đặt thuê">
          {steps.map((label, index) => (
            <button
              key={label}
              className={index === step ? 'active' : index < step ? 'done' : ''}
              onClick={() => {
                if (index < step) {
                  setIssue('');
                  setStep(index);
                }
              }}
              disabled={index > step}
              aria-current={index === step ? 'step' : undefined}
              aria-label={`Bước ${index + 1}: ${label}`}
            >
              <span>{index < step ? <Icon name="check" size={15} /> : index + 1}</span>
              <small>{label}</small>
            </button>
          ))}
        </nav>
      </div>
      <div className={step === 0 ? 'booking-layout' : 'booking-layout booking-layout--review'}>
        {step === 0 && lines.length > 0 && (
          <details className="booking-mobile-summary">
            <summary>
              <span>{totalQuantity} bộ đã chọn</span>
              {quote && <strong>{money(quote.amountDueAtPickup)}</strong>}
              <Icon name="chevron" size={16} />
            </summary>
            <BookingSummaryContent
              lines={summaryLines}
              branch={draft.branch}
              pickup={draft.pickup}
              returnAt={draft.returnAt}
              quote={quote}
              apiMode={apiMode}
            />
          </details>
        )}
        {step === 0 && (
          <aside
            className="booking-selection-card"
            aria-labelledby="booking-costume-heading"
            tabIndex={0}
          >
            <div className="booking-selection-heading">
              <h2 id="booking-costume-heading">Trang phục thuê</h2>
              {Boolean(data?.length) && (
                <button
                  type="button"
                  className="text-button booking-picker-toggle"
                  aria-controls="booking-costume-list"
                  aria-expanded={!pickerClosed}
                  onClick={() => setPickerClosed(!pickerClosed)}
                >
                  {pickerClosed ? 'Thêm trang phục' : 'Thu gọn'}
                  <Icon name="chevron" size={16} />
                </button>
              )}
            </div>
            {pickerClosed ? null : loading ? (
              <Skeleton label="Đang tải bộ sưu tập" size="row" />
            ) : error ? (
              <p className="booking-selection-status" role="status">
                Chưa tải được danh sách. Hãy thử lại ở phần thông tin thuê.
              </p>
            ) : data?.length ? (
              <>
                {data.length > pickerPageSize && (
                  <input
                    type="search"
                    className="booking-costume-search"
                    aria-label="Tìm mẫu trang phục"
                    placeholder="Tìm theo tên mẫu"
                    value={costumeQuery}
                    onChange={(event) => {
                      setCostumeQuery(event.target.value);
                      setPickerPage(1);
                    }}
                  />
                )}
                <div id="booking-costume-list" className="booking-costumes">
                  {filteredCostumes
                    .slice(
                      (currentPickerPage - 1) * pickerPageSize,
                      currentPickerPage * pickerPageSize,
                    )
                    .map((entry) => {
                      const isSelected = lines.some((line) => line.costumeId === entry.id);
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className={`booking-costume ${isSelected ? 'selected' : ''}`}
                          aria-label={
                            isSelected
                              ? `Bỏ ${entry.name} khỏi yêu cầu thuê`
                              : `Thêm ${entry.name} vào yêu cầu thuê`
                          }
                          aria-pressed={isSelected}
                          disabled={!isSelected && totalQuantity >= 50}
                          onClick={() => {
                            if (isSelected) {
                              updateLines(lines.filter((line) => line.costumeId !== entry.id));
                              return;
                            }
                            updateLines([
                              ...lines,
                              {
                                costumeId: entry.id,
                                variant: apiMode ? '' : `${entry.sizes[0]} / ${entry.colors[0]}`,
                                quantity: 1,
                              },
                            ]);
                          }}
                        >
                          <span
                            className={`booking-costume-image costume-${entry.imagePosition}`}
                            role="img"
                            aria-label={entry.imageAlt ?? `Ảnh ${entry.name}`}
                          >
                            <ImageWithFallback
                              src={entry.imageUrl}
                              alt=""
                              compact
                              missingText="Chưa có ảnh"
                              failedText="Ảnh chưa tải được"
                            />
                          </span>
                          <span>
                            <strong>{entry.name}</strong>
                            <small>
                              {entry.category} · Từ {money(entry.priceFrom)}/ngày
                            </small>
                          </span>
                          <span className="booking-add-icon" aria-hidden="true">
                            {isSelected ? '−' : '+'}
                          </span>
                        </button>
                      );
                    })}
                </div>
                {pickerPageCount > 1 && (
                  <nav className="booking-picker-pages" aria-label="Trang danh sách trang phục">
                    <button
                      type="button"
                      className="icon-button calendar-prev"
                      aria-label="Trang trước"
                      disabled={currentPickerPage === 1}
                      onClick={() => setPickerPage(currentPickerPage - 1)}
                    >
                      <Icon name="chevron" size={18} />
                    </button>
                    <span aria-live="polite">
                      {currentPickerPage} / {pickerPageCount}
                    </span>
                    <button
                      type="button"
                      className="icon-button calendar-next"
                      aria-label="Trang sau"
                      disabled={currentPickerPage === pickerPageCount}
                      onClick={() => setPickerPage(currentPickerPage + 1)}
                    >
                      <Icon name="chevron" size={18} />
                    </button>
                  </nav>
                )}
              </>
            ) : (
              <p className="booking-selection-status">Chưa có mẫu trang phục để chọn.</p>
            )}
          </aside>
        )}
        <section
          className="booking-panel"
          ref={panelRef}
          aria-labelledby="booking-step-heading"
          tabIndex={step === 0 ? 0 : undefined}
        >
          <div className="panel-intro">
            <h2
              id="booking-step-heading"
              ref={stepHeadingRef}
              tabIndex={-1}
              className="booking-step-heading"
            >
              {steps[step]}
            </h2>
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
          {scenario === 'empty' && !loading && (
            <EmptyState
              title="Chưa có trang phục để hiển thị"
              action={
                <Button variant="secondary" onClick={backToCatalog}>
                  Về bộ sưu tập
                </Button>
              }
            />
          )}
          {loading && <SkeletonGrid count={2} />}
          {!loading && !error && scenario !== 'empty' && (
            <>
              {step === 0 && (
                <div className="form-stack booking-selection-form">
                  <div className="booking-rental-fields">
                    <div className="branch-picker-field">
                      <SelectField
                        label="Chi nhánh nhận và trả"
                        value={draft.branch}
                        disabled={!branchOptionsReady || branchOptions.length === 0}
                        onChange={(event) => update('branch', event.target.value)}
                      >
                        {branchOptions.length === 0 && (
                          <option value="">
                            {branchOptionsReady
                              ? 'Chưa có chi nhánh khả dụng'
                              : 'Đang tải chi nhánh…'}
                          </option>
                        )}
                        {branchOptions.map((entry) => (
                          <option key={entry}>{entry}</option>
                        ))}
                      </SelectField>
                      <BranchAddressNote
                        branchName={draft.branch}
                        address={branchAddresses[draft.branch]}
                      />
                    </div>
                    <div className="two-fields">
                      <DateTimeField
                        label="Nhận đồ"
                        value={draft.pickup}
                        min={currentTime > 0 ? minimumRentalDateTime(currentTime) : undefined}
                        onChange={(value) => update('pickup', value)}
                        error={
                          pickupIssue ??
                          (issue && !draft.pickup
                            ? 'Chọn thời điểm nhận đồ.'
                            : issue &&
                                currentTime > 0 &&
                                draft.pickup &&
                                new Date(draft.pickup).getTime() <= currentTime
                              ? 'Thời điểm này đã qua. Hãy chọn ngày giờ nhận trong tương lai.'
                              : undefined)
                        }
                      />
                      <DateTimeField
                        label="Trả đồ"
                        value={draft.returnAt}
                        min={
                          currentTime > 0
                            ? minimumRentalReturnDateTime(draft.pickup, currentTime)
                            : undefined
                        }
                        onChange={(value) => update('returnAt', value)}
                        error={
                          returnIssue ??
                          (issue && !draft.returnAt ? 'Chọn thời điểm trả đồ.' : undefined)
                        }
                      />
                    </div>
                  </div>
                  {branchOptionsError && (
                    <Feedback tone="danger" title="Chưa tải được danh sách chi nhánh">
                      Hãy thử lại trước khi tiếp tục đặt thuê.{' '}
                      <button type="button" className="text-button" onClick={retryBranches}>
                        Thử lại
                      </button>
                    </Feedback>
                  )}
                  {Boolean(data?.length) && (
                    <>
                      <h3 className="booking-subheading">Chọn size và số lượng</h3>
                      {lines.length ? (
                        <div className="booking-lines">
                          {[...selectedCostumes].map(([costumeId, selections]) => {
                            const costume = catalog.find((entry) => entry.id === costumeId);
                            const name =
                              costume?.name ??
                              cartLineFor(selections[0].line)?.name ??
                              'Mẫu chưa tải';
                            if (selections.some(({ line }) => isRetired(line)))
                              return (
                                <div
                                  className="booking-line"
                                  key={costumeId}
                                  role="group"
                                  aria-label={name}
                                >
                                  <div className="booking-line-title">
                                    <strong>{name}</strong>
                                    <button
                                      type="button"
                                      className="text-button"
                                      aria-label={`Bỏ ${name} khỏi giỏ`}
                                      onClick={() =>
                                        updateLines(
                                          lines.filter((line) => line.costumeId !== costumeId),
                                        )
                                      }
                                    >
                                      Bỏ khỏi giỏ
                                    </button>
                                  </div>
                                  <p className="field-error" role="status">
                                    Mẫu này đã ngừng cho thuê. Hãy bỏ khỏi giỏ để tiếp tục.
                                  </p>
                                </div>
                              );
                            const choices = choicesFor(costumeId);
                            const unusedChoices = choices.filter((choice) =>
                              selections.every(({ line }) => line.variant !== choice.value),
                            );
                            return (
                              <div
                                className="booking-line"
                                key={costumeId}
                                role="group"
                                aria-label={name}
                              >
                                <div className="booking-line-title">
                                  <strong>{name}</strong>
                                  {choices.length > 1 && unusedChoices.length > 0 && (
                                    <button
                                      type="button"
                                      className="text-button booking-add-size"
                                      aria-label={`Thêm size/màu cho ${name}`}
                                      disabled={
                                        totalQuantity >= 50 ||
                                        selections.some(({ line }) => !line.variant)
                                      }
                                      onClick={() =>
                                        addSize(
                                          costumeId,
                                          unusedChoices.length === 1 ? unusedChoices[0].value : '',
                                        )
                                      }
                                    >
                                      + Thêm size/màu
                                    </button>
                                  )}
                                </div>
                                {selections.map(({ line, index }) => {
                                  const variant = costume?.apiVariants?.find(
                                    (entry) => entry.code === line.variant,
                                  );
                                  const quotedLine = quote?.lines?.find(
                                    (entry) =>
                                      entry.variantId ===
                                      (variant?.id ?? `${costumeId}:${line.variant}`),
                                  );
                                  const isShortage =
                                    quote?.available === false &&
                                    quotedLine &&
                                    quotedLine.availableUnits < quotedLine.quantity;
                                  const variantLabel = choices.find(
                                    ({ value }) => value === line.variant,
                                  )?.label;
                                  return (
                                    <div
                                      className="booking-variant-row"
                                      key={index}
                                      data-booking-line={index}
                                      data-stock-shortage={isShortage ? '' : undefined}
                                    >
                                      <div className="booking-line-fields">
                                        <SelectField
                                          label="Size / màu"
                                          aria-label={`Size / màu · dòng ${index + 1}`}
                                          selectedText={variantLabel ?? 'Chọn size / màu'}
                                          value={line.variant}
                                          error={
                                            issue && !line.variant ? 'Chọn size và màu.' : undefined
                                          }
                                          onChange={(event) =>
                                            updateLines(
                                              lines.map((entry, row) =>
                                                row === index
                                                  ? { ...entry, variant: event.target.value }
                                                  : entry,
                                              ),
                                            )
                                          }
                                        >
                                          {(apiMode || !line.variant) && (
                                            <option value="" disabled hidden>
                                              Chọn size / màu
                                            </option>
                                          )}
                                          {choices
                                            .filter(
                                              ({ value }) =>
                                                value === line.variant ||
                                                selections.every(
                                                  ({ line: selected }) =>
                                                    selected.variant !== value,
                                                ),
                                            )
                                            .map((choice) => (
                                              <option key={choice.value} value={choice.value}>
                                                {choice.label}
                                              </option>
                                            ))}
                                        </SelectField>
                                        <Field
                                          label="Số bộ"
                                          type="number"
                                          min="1"
                                          max={String(50 - totalQuantity + line.quantity)}
                                          step="1"
                                          value={line.quantity || ''}
                                          error={
                                            issue && line.quantity < 1 ? 'Nhập số bộ.' : undefined
                                          }
                                          onChange={(event) =>
                                            updateLines(
                                              lines.map((entry, row) =>
                                                row === index
                                                  ? {
                                                      ...entry,
                                                      quantity: Number(event.target.value),
                                                    }
                                                  : entry,
                                              ),
                                            )
                                          }
                                        />
                                        <button
                                          type="button"
                                          className="text-button booking-remove-size"
                                          aria-label={`Xóa ${variantLabel ?? 'dòng size/màu'} của ${name}`}
                                          onClick={() =>
                                            updateLines(lines.filter((_, row) => row !== index))
                                          }
                                        >
                                          Xóa
                                        </button>
                                      </div>
                                      {isShortage && (
                                        <p className="field-error" role="status">
                                          Cần {quotedLine.quantity} bộ, hiện còn{' '}
                                          {quotedLine.availableUnits} bộ cho kỳ thuê này.
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="inline-note">
                          Chưa chọn mẫu. Thêm trang phục để xem báo giá.
                        </p>
                      )}
                      {lines.length > 0 && (
                        <p className="inline-note">
                          Giỏ chưa giữ đồ. Studio kiểm tra lại số bộ khi bạn gửi yêu cầu.
                          {!cartUsable &&
                            ' Hiện chưa kết nối được giỏ, nên lựa chọn chỉ có trên trang này.'}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
              {step === 0 &&
                (Boolean(quoteIssue) || Boolean(quote) || (apiMode && customerAuthenticated)) && (
                  <div className="form-stack booking-selection-extras">
                    {quoteIssue && (
                      <div
                        className="booking-quote-status"
                        ref={quoteErrorRef}
                        tabIndex={-1}
                        aria-live="polite"
                      >
                        <Feedback
                          tone="danger"
                          className="booking-quote-error"
                          title={
                            quoteIssueCode === 'RENTAL_START_IN_PAST'
                              ? 'Giờ nhận không còn hợp lệ'
                              : requiresAuthentication
                                ? 'Phiên đăng nhập cần được làm mới'
                                : 'Chưa tải được báo giá'
                          }
                          action={
                            quoteIssueCode === 'RENTAL_START_IN_PAST' ? (
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setStep(0);
                                  setIssue(
                                    'Giờ nhận đã qua. Hãy chọn thời điểm nhận trong tương lai.',
                                  );
                                  setQuoteIssue('');
                                  setQuoteIssueCode('');
                                }}
                              >
                                Chọn lại giờ nhận
                              </Button>
                            ) : requiresAuthentication ? (
                              <Button variant="secondary" onClick={() => continueToAuth('login')}>
                                Đăng nhập lại
                              </Button>
                            ) : (
                              <Button
                                variant="secondary"
                                loading={busy}
                                onClick={loadQuoteAndReveal}
                              >
                                Thử tải lại
                              </Button>
                            )
                          }
                        >
                          {quoteIssue}
                        </Feedback>
                      </div>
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
                              (promotionCode.trim().toUpperCase() === appliedPromotionCode &&
                                !promotionIssue)
                            }
                            onClick={() => void loadQuote(promotionCode.trim().toUpperCase())}
                          >
                            Áp dụng
                          </Button>
                        </div>
                      </details>
                    )}
                    {quote?.available === false && !shortageShownAtField && (
                      <div ref={quoteErrorRef} tabIndex={-1}>
                        <Feedback tone="danger" title="Không đủ bộ trong kỳ thuê này">
                          Hãy đổi size, mẫu, chi nhánh hoặc thời gian.
                        </Feedback>
                      </div>
                    )}
                    {quote && quote.available !== false && (
                      <>
                        <div className="quote-card">
                          <div className="booking-quote-heading">
                            <h3 className="booking-subheading" ref={quoteHeadingRef} tabIndex={-1}>
                              Báo giá
                            </h3>
                            <Button variant="secondary" onClick={loadQuoteAndReveal} loading={busy}>
                              <Icon name="refresh" size={17} /> Cập nhật báo giá
                            </Button>
                          </div>
                          <div>
                            <span>Thời gian tính thuê</span>
                            <strong>{quote.daysLabel}</strong>
                          </div>
                          {quote.lines?.map((line) => (
                            <div key={line.variantId}>
                              <span>
                                {line.variantLabel} · {line.quantity} bộ
                              </span>
                              <strong>{money(line.pricePerDay)}/ngày mỗi bộ</strong>
                            </div>
                          )) ?? (
                            <div>
                              <span>Giá/ngày × số bộ</span>
                              <strong>
                                {money(quote.pricePerDay)} × {quote.quantity}
                              </strong>
                            </div>
                          )}
                          <div>
                            <span>Tiền thuê</span>
                            <strong>{money(quote.rental)}</strong>
                          </div>
                          <div>
                            <span>Tiền cọc</span>
                            <strong>{money(quote.deposit)}</strong>
                          </div>
                          {quote.promotionCode && (
                            <div>
                              <span>Mã ưu đãi</span>
                              <strong>{quote.promotionCode}</strong>
                            </div>
                          )}
                          {quote.discount > 0 && (
                            <div>
                              <span>Giảm giá</span>
                              <strong>{money(quote.discount)}</strong>
                            </div>
                          )}
                          <div className="quote-total">
                            <span>Tổng dự kiến (gồm cọc hoàn lại)</span>
                            <strong>{money(quote.amountDueAtPickup)}</strong>
                          </div>
                          <small>
                            Giá giữ đến {quote.expiresAt} · {quote.policy}
                          </small>
                        </div>
                        <PolicyDetails title="Chính sách trả trễ, cọc và hủy đơn">
                          <p className="inline-note">{lateReturnPolicyText(quote, apiMode)}</p>
                          <p className="inline-note">{cancellationPolicyText(quote, apiMode)}</p>
                        </PolicyDetails>
                      </>
                    )}
                  </div>
                )}
              {step === 1 && (
                <div className="form-stack">
                  {apiMode && !customerAuthenticated && (
                    <Feedback
                      tone="info"
                      title="Đăng nhập để gửi yêu cầu"
                      action={
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => continueToAuth('register')}
                        >
                          Tạo tài khoản
                        </button>
                      }
                    >
                      Lựa chọn và thông tin đã nhập được giữ lại. Giá sẽ được xác nhận lại sau khi
                      đăng nhập.
                    </Feedback>
                  )}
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
                          issue && !isValidPhone(draft.phone)
                            ? 'Nhập số điện thoại hợp lệ.'
                            : undefined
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
                </div>
              )}
              {step === 1 && (
                <div className="confirm-summary">
                  <h3>Phiếu tạm tính</h3>
                  <div>
                    <span>Trang phục · {totalQuantity} bộ</span>
                    <strong>
                      {summaryLines
                        .map((line) => `${line.name} · ${line.variant} × ${line.quantity}`)
                        .join('; ')}
                    </strong>
                  </div>
                  <div>
                    <span>Chi nhánh</span>
                    <strong>{draft.branch}</strong>
                  </div>
                  <div>
                    <span>Nhận / trả</span>
                    <strong>
                      {formatLocalDateTime(draft.pickup)} → {formatLocalDateTime(draft.returnAt)}
                    </strong>
                  </div>
                  <div>
                    <span>Liên hệ</span>
                    <strong>
                      {draft.name || draft.phone
                        ? [draft.name, displayPhone(draft.phone)].filter(Boolean).join(' · ')
                        : 'Chưa nhập'}
                    </strong>
                  </div>
                  <div>
                    <span>Tiền thuê</span>
                    <strong>{money(quote?.rental ?? 0)}</strong>
                  </div>
                  <div>
                    <span>Tiền cọc</span>
                    <strong>{money(quote?.deposit ?? 0)}</strong>
                  </div>
                  {quote?.promotionCode && (
                    <div>
                      <span>Mã ưu đãi / tiền giảm</span>
                      <strong>
                        {quote.promotionCode} · {money(quote.discount)}
                      </strong>
                    </div>
                  )}
                  <div>
                    <span>Tổng dự kiến (gồm cọc hoàn lại)</span>
                    <strong>{money(quote?.amountDueAtPickup ?? 0)}</strong>
                  </div>
                  {advanceDeposit !== undefined && advanceDeposit > 0 && quote && (
                    <>
                      <div>
                        <span>Cọc trước để giữ lịch</span>
                        <strong>{money(advanceDeposit)}</strong>
                      </div>
                      <div>
                        <span>Còn trả khi nhận đồ</span>
                        <strong>{money(quote.amountDueAtPickup - advanceDeposit)}</strong>
                      </div>
                      <p className="inline-note">Cọc trước được trừ vào tiền cọc khi nhận đồ.</p>
                    </>
                  )}
                  <PolicyDetails title="Chính sách trả trễ, cọc và hủy đơn">
                    <p className="inline-note">{lateReturnPolicyText(quote, apiMode)}</p>
                    <p className="inline-note">{cancellationPolicyText(quote, apiMode)}</p>
                  </PolicyDetails>
                  {apiMode && advanceDeposit === undefined && (
                    <Feedback tone="info" title="Chưa cần thanh toán">
                      Bạn có thể thanh toán trong chi tiết đơn sau khi Studio xác nhận.
                    </Feedback>
                  )}
                </div>
              )}
            </>
          )}
          {issue && !issueShownAtField && (
            <div ref={issueRef} tabIndex={-1} className="booking-issue">
              <Feedback tone="danger" title="Chưa thể tiếp tục">
                {issue}
              </Feedback>
            </div>
          )}
          <div className="step-actions">
            {step > 0 && (
              <Button
                variant="secondary"
                onClick={() => {
                  setIssue('');
                  setStep(step - 1);
                }}
              >
                Quay lại
              </Button>
            )}
            {step === 1 && customerAuthenticated && (advanceDeposit ?? 0) > 0 && (
              <Button variant="quiet" disabled={busy} onClick={() => void submit()}>
                Gửi yêu cầu, trả tại quầy
              </Button>
            )}
            {step === 0 ? (
              <Button
                onClick={next}
                loading={busy}
                disabled={
                  loading ||
                  !!error ||
                  scenario === 'empty' ||
                  !lines.length ||
                  quote?.available === false
                }
              >
                {quote && quote.available !== false ? 'Liên hệ & gửi' : 'Xem báo giá'}
              </Button>
            ) : (
              <Button
                onClick={() => {
                  if (apiMode && !customerAuthenticated) continueToAuth('login');
                  else void submit(advanceDeposit !== undefined);
                }}
                loading={busy}
                disabled={!quote}
              >
                {apiMode && !customerAuthenticated
                  ? 'Đăng nhập để tiếp tục'
                  : advanceDeposit === undefined
                    ? 'Gửi yêu cầu thuê'
                    : advanceDeposit > 0
                      ? `Đặt cọc ${money(advanceDeposit)}`
                      : 'Đặt thuê'}{' '}
                <Icon name="arrow" size={18} />
              </Button>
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

function BookingSummaryContent({
  lines,
  branch,
  pickup,
  returnAt,
  quote,
  apiMode,
}: {
  lines: { name: string; variant: string; quantity: number }[];
  branch: string;
  pickup: string;
  returnAt: string;
  quote?: QuoteSnapshot;
  apiMode: boolean;
}) {
  return (
    <div className="sidebar-note">
      <span className="eyebrow">TÓM TẮT YÊU CẦU</span>
      <h3>
        {lines.length
          ? `${lines.reduce((sum, line) => sum + line.quantity, 0)} bộ đã chọn`
          : 'Chưa chọn mẫu'}
      </h3>
      {lines.map((line, index) => (
        <p key={`${line.name}-${index}`}>
          {line.name} · {line.variant} × {line.quantity}
        </p>
      ))}
      <div className="sidebar-divider" />
      <p>
        <Icon name="pin" size={16} /> {branch || 'Chưa chọn chi nhánh'}
      </p>
      <p>
        <Icon name="calendar" size={16} /> Nhận:{' '}
        {pickup ? formatLocalDateTime(pickup) : 'Chưa chọn'}
      </p>
      <p>
        <Icon name="calendar" size={16} /> Trả:{' '}
        {returnAt ? formatLocalDateTime(returnAt) : 'Chưa chọn'}
      </p>
      {quote ? (
        <>
          <div className="sidebar-divider" />
          <div className="sidebar-money">
            <span>Tiền thuê</span>
            <strong>{money(quote.rental)}</strong>
          </div>
          <div className="sidebar-money">
            <span>Tiền cọc</span>
            <strong>{money(quote.deposit)}</strong>
          </div>
          {quote.promotionCode && (
            <div className="sidebar-money">
              <span>Giảm giá · {quote.promotionCode}</span>
              <strong>−{money(quote.discount)}</strong>
            </div>
          )}
          <div className="sidebar-money">
            <span>Tổng dự kiến (gồm cọc hoàn lại)</span>
            <strong>{money(quote.amountDueAtPickup)}</strong>
          </div>
          <small>Chưa thu tiền · Báo giá {apiMode ? 'từ hệ thống' : 'xem thử'}</small>
        </>
      ) : (
        <small>Chưa có báo giá cho lựa chọn hiện tại.</small>
      )}
    </div>
  );
}
