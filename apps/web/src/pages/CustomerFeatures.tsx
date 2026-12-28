import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Navigate } from '../App';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { BrandLogoMark } from '../components/BrandLogoMark';
import {
  Button,
  ConfirmDialog,
  DetailDialog,
  EmptyState,
  Feedback,
  Field,
  Icon,
  SelectField,
  StatusLabel,
  Skeleton,
} from '../components/ui';
import {
  compareSizes,
  defaultRentalDate,
  groupCostumeNames,
  money,
  orderStatus,
} from '../components/support';
import {
  BranchSelector,
  DateTimeField,
  FilterBar,
  InlineIssue,
  KeyFacts,
  MoneySummary,
  PageHeading,
  Panel,
  StateGate,
  Timeline,
} from '../components/studio';
import { useFixtureResource } from '../components/useFixtureResource';
import { branches, fixturePeriod } from '../fixtures/adapter';
import { studioAdapter, type CostumeDetail, type CustomerOrder } from '../fixtures/studio';
import { customerOrderBadge, customerOrderNextStep, isPickupMissed } from './customerOrderHints';
import type { DemoScenario } from '../fixtures/types';
import {
  ApiClientError,
  apiEnabled,
  checkPublicAvailability,
  checkPublicAvailabilityBatch,
  createPaymentCheckout,
  getCustomerOrderEndReason,
  getOrderSettlement,
  getOwnCustomerProfile,
  getPublicModelVariants,
  listCustomerOrders,
  listOrderPayments,
  hasAccessToken,
  paymentCheckoutUrl,
  reconcileOnlineCheckouts,
  type SettlementSnapshot,
  updateOwnCustomerProfile,
} from '../api/client';
import { useBranchOptions } from '../components/useBranchOptions';
import { BranchAddressNote } from '../components/BranchAddressNote';
import { NearestBranchButton } from '../components/NearestBranchButton';
import { SizeGuide } from '../components/SizeGuide';
import { customerMoneyStatus } from '../utils/money-lines';
import { isValidPhone } from '../utils/phone';
import { CartActions } from '../cart/CartActions';
import type { CartSnapshot } from '../cart/cartStore';
import { rentalPeriodIssues } from '../utils/rental-period';
import {
  formatLocalDateTime,
  minimumRentalDateTime,
  minimumRentalReturnDateTime,
} from '../utils/date-format';
import { CustomerOrderReviews, ProductReviews } from './ReviewFeatures';
import { AdvanceDepositPanel } from './AdvanceDepositPanel';
import { OrderCancelDialog } from './OrderCancelDialog';
import { displayPhone } from '../utils/phone';
import { colorLabel } from '../components/statusLabels';
import { OrderHistory } from '../components/OrderHistory';

const loadCostumeDetails =
  (id: string) =>
  async (scenario: DemoScenario): Promise<CostumeDetail[]> => {
    if (!apiEnabled || (!hasAccessToken() && import.meta.env.DEV))
      return studioAdapter.details(scenario);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
      return [];
    const variants = await getPublicModelVariants(id);
    const first = variants[0];
    if (!first) return [];
    const modelImages = (first.model?.media ?? []).flatMap((media) =>
      media.mediaUrl ? [{ url: media.mediaUrl, alt: media.altText ?? undefined }] : [],
    );
    const description = [first.model?.description, first.model?.shortDescription]
      .find((text) => text?.trim())
      ?.trim();
    return [
      {
        id,
        name: first.model?.name ?? first.variantCode,
        category: first.model?.category?.name ?? 'Trang phục',
        description: description ?? '',
        material: first.model?.material ?? '',
        accessories: [],
        imagePosition: modelImages.length ? 'center' : 'missing',
        imageUrl: modelImages[0]?.url,
        imageAlt: modelImages[0]?.alt,
        images: modelImages,
        variants: [...variants]
          .sort((left, right) => compareSizes(left.sizeCode, right.sizeCode))
          .map((variant) => ({
            apiId: variant.id,
            code: variant.variantCode,
            modelId: variant.modelId,
            size: variant.sizeCode,
            color: variant.colorCode,
            edition: variant.editionLabel ?? undefined,
            fit: variant.fitNotes ?? '',
            images: (variant.media ?? []).flatMap((media) =>
              media.mediaUrl ? [{ url: media.mediaUrl, alt: media.altText ?? undefined }] : [],
            ),
            price: Number(variant.dailyRentalPriceVnd),
            deposit: Number(variant.depositAmountVnd),
          })),
      },
    ];
  };

const loadCustomerOrders = (scenario: DemoScenario) =>
  apiEnabled && (hasAccessToken() || !import.meta.env.DEV)
    ? listCustomerOrders()
    : studioAdapter.customerOrders(scenario);
const customerOrderPageSize = 8;

function readDetailPeriod(key: string) {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as {
      pickup?: unknown;
      due?: unknown;
    } | null;
    if (typeof saved?.pickup === 'string' && typeof saved?.due === 'string') {
      return { pickup: saved.pickup, due: saved.due };
    }
  } catch {
    // Detail still works when session storage is unavailable.
  }
  return undefined;
}

export function CostumeDetailPage({
  id,
  scenario,
  go,
  initialContext,
  cart,
}: {
  id: string;
  scenario: DemoScenario;
  go: Navigate;
  initialContext: URLSearchParams;
  cart: CartSnapshot;
}) {
  const loadDetails = useMemo(() => loadCostumeDetails(id), [id]);
  const { loading, error, data, retry } = useFixtureResource(scenario, loadDetails);
  const requestedPickup = initialContext.get('pickup');
  const requestedReturn = initialContext.get('returnAt');
  const requestedBranch = initialContext.get('branch');
  const usePublicApi = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  const {
    options: branchOptions,
    addresses: branchAddresses,
    ready: branchOptionsReady,
    error: branchOptionsError,
    retry: retryBranches,
  } = useBranchOptions();
  const defaultPickup = usePublicApi ? defaultRentalDate(1) : fixturePeriod.pickup;
  const defaultReturn = usePublicApi ? defaultRentalDate(3) : fixturePeriod.returnAt;
  const [variantCode, setVariantCode] = useState(initialContext.get('variantCode') ?? '');
  const [branchSelection, setBranchSelection] = useState(
    requestedBranch ?? (usePublicApi ? '' : branches[0]),
  );
  const branch = branchOptions.includes(branchSelection)
    ? branchSelection
    : (branchOptions[0] ?? (usePublicApi ? '' : branchSelection));
  const periodKey = 'costume-rental.detail-period:' + id;
  const [period, setPeriod] = useState(() => {
    const fromCatalog = requestedPickup !== null || requestedReturn !== null;
    const saved = fromCatalog ? undefined : readDetailPeriod(periodKey);
    return {
      pickup: requestedPickup ?? saved?.pickup ?? defaultPickup,
      due: requestedReturn ?? saved?.due ?? defaultReturn,
    };
  });
  // The catalog already asked for branch and time; only ask again when they are missing.
  const [scheduleOpen, setScheduleOpen] = useState(!requestedPickup || !requestedReturn);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  useEffect(() => {
    const updateTime = () => setCurrentTime(Date.now());
    const interval = window.setInterval(updateTime, 60_000);
    return () => window.clearInterval(interval);
  }, []);
  const { pickup, due } = period;
  const [photo, setPhoto] = useState(0);
  const detailItem = data?.find((value) => value.id === id);
  const autoVariantKey = JSON.stringify([id, branch, pickup, due]);
  const requestedVariantCode = initialContext.get('variantCode') ?? '';
  const hasRequestedVariant =
    !!requestedVariantCode &&
    !!detailItem?.variants.some((value) => value.code === requestedVariantCode);
  const variantManuallyChosen = useRef(false);
  const [autoVariantResolvedKey, setAutoVariantResolvedKey] = useState('');
  const selectedVariant =
    detailItem?.variants.find((value) => value.code === variantCode) ?? detailItem?.variants[0];
  const selectedVariantCode = selectedVariant?.code;
  const { pickupIssue, returnIssue } = rentalPeriodIssues(pickup, due);
  const dateRangeIssue = pickupIssue ?? returnIssue;
  const hasVariantsWithApiIds = !!detailItem?.variants.some((value) => value.apiId);
  const autoVariantResolutionPending =
    usePublicApi &&
    !hasRequestedVariant &&
    !!branch &&
    !!pickup &&
    !!due &&
    !dateRangeIssue &&
    hasVariantsWithApiIds &&
    autoVariantResolvedKey !== autoVariantKey;
  useEffect(() => {
    if (!selectedVariantCode) return;
    if (autoVariantResolutionPending) return;
    const url = new URL(window.location.href);
    const detailPath = '/trang-phuc/' + encodeURIComponent(id);
    if (url.pathname.replace(/\/$/, '') !== detailPath) return;
    const before = url.href;
    url.searchParams.set('variantCode', selectedVariantCode);
    if (branch) url.searchParams.set('branch', branch);
    url.searchParams.set('pickup', pickup);
    url.searchParams.set('returnAt', due);
    if (url.href !== before) window.history.replaceState(window.history.state, '', url);
  }, [
    autoVariantKey,
    autoVariantResolutionPending,
    branch,
    due,
    hasRequestedVariant,
    id,
    pickup,
    selectedVariantCode,
    usePublicApi,
  ]);

  useEffect(() => {
    if (!detailItem || hasRequestedVariant || variantManuallyChosen.current) return;
    const firstVariant = detailItem.variants[0];
    if (!firstVariant) return;
    if (!usePublicApi || !branch || !pickup || !due || dateRangeIssue) return;

    const variantsWithIds = detailItem.variants.filter((value) => value.apiId);
    if (!variantsWithIds.length) return;

    let active = true;
    void checkPublicAvailabilityBatch(
      variantsWithIds.map((value) => value.apiId!),
      branch,
      pickup,
      due,
    )
      .then((results) => {
        if (!active || variantManuallyChosen.current) return;
        const availableVariantIds = new Set(
          results.filter((result) => result.available).map((result) => result.variantId),
        );
        const preferred =
          variantsWithIds.find((value) => availableVariantIds.has(value.apiId!)) ?? firstVariant;
        setVariantCode(preferred.code);
      })
      .catch(() => {
        if (active && !variantManuallyChosen.current) setVariantCode(firstVariant.code);
      })
      .finally(() => {
        if (active) setAutoVariantResolvedKey(autoVariantKey);
      });
    return () => {
      active = false;
    };
  }, [
    autoVariantKey,
    branch,
    dateRangeIssue,
    detailItem,
    due,
    hasRequestedVariant,
    pickup,
    usePublicApi,
  ]);
  const apiVariantId = selectedVariant?.apiId;
  const [availabilityResult, setAvailabilityResult] = useState<{
    key: string;
    status: 'available' | 'unavailable' | 'error';
  }>();
  const [availabilityRetry, setAvailabilityRetry] = useState(0);
  const availabilityKey = JSON.stringify([apiVariantId, branch, pickup, due]);
  const hasAvailabilityInputs =
    usePublicApi && !!apiVariantId && !!branch && !!pickup && !!due && !dateRangeIssue;
  useEffect(() => {
    if (!hasAvailabilityInputs || !apiVariantId) return;
    let active = true;
    void checkPublicAvailability(apiVariantId, branch, pickup, due)
      .then(
        (result) =>
          active &&
          setAvailabilityResult({
            key: availabilityKey,
            status: result.available ? 'available' : 'unavailable',
          }),
      )
      .catch(() => active && setAvailabilityResult({ key: availabilityKey, status: 'error' }));
    return () => {
      active = false;
    };
  }, [
    availabilityKey,
    apiVariantId,
    availabilityRetry,
    branch,
    due,
    hasAvailabilityInputs,
    pickup,
  ]);
  const availability = hasAvailabilityInputs
    ? availabilityResult?.key === availabilityKey
      ? availabilityResult.status
      : 'loading'
    : 'idle';
  const catalogContext = Object.fromEntries(
    [...initialContext.entries()].filter(([key]) => key !== 'id' && key !== 'variantCode'),
  );
  return (
    <StateGate loading={loading} error={error} data={data} retry={retry} allowEmpty>
      {(items) => {
        const item = items.find((value) => value.id === id);
        if (!item)
          return (
            <div className="page">
              <EmptyState title="Không tìm thấy trang phục">
                <Button onClick={() => go('catalog', catalogContext)}>Về bộ sưu tập</Button>
              </EmptyState>
            </div>
          );
        const variant =
          item.variants.find((value) => value.code === variantCode) ?? item.variants[0];
        if (!variant) return <EmptyState title="Mẫu này chưa có biến thể để đặt thuê" />;
        const gallery = variant.images?.length ? variant.images : (item.images ?? []);
        const activeImage = gallery[photo];
        const fixtureKnown =
          !dateRangeIssue &&
          branch === 'Chi nhánh Quận 1' &&
          pickup === fixturePeriod.pickup &&
          due === fixturePeriod.returnAt;
        const known = usePublicApi
          ? availability !== 'idle' && availability !== 'loading'
          : fixtureKnown;
        const available = usePublicApi
          ? availability === 'available'
          : fixtureKnown && item.id !== 'dam-rouge' && scenario !== 'conflict';
        const fit = variant.fit.trim();
        const description = item.description?.trim();
        const showSchedule = scheduleOpen || !!dateRangeIssue || !branch;
        const hasExtraDetails = Boolean(
          description || item.material || fit || item.accessories.length || variant.replacement,
        );
        return (
          <div className="page">
            <button
              className="text-link"
              onClick={() => go('catalog', { ...catalogContext, branch, pickup, returnAt: due })}
            >
              ← Bộ sưu tập
            </button>
            <div className="costume-detail-grid">
              <div>
                <div className={`detail-photo costume-${item.imagePosition}`}>
                  <ImageWithFallback
                    src={activeImage?.url ?? item.imageUrl}
                    alt={activeImage?.alt ?? item.imageAlt ?? item.name}
                    loading="eager"
                  />
                </div>
                {gallery.length > 1 && (
                  <div className="photo-thumbs" role="group" aria-label="Ảnh của biến thể đã chọn">
                    {gallery.map((image, n) => (
                      <button
                        type="button"
                        key={`${image.url}-${n}`}
                        onClick={() => setPhoto(n)}
                        aria-pressed={photo === n}
                        aria-label={image.alt?.trim() ? image.alt : `Xem ảnh ${n + 1}`}
                        className={photo === n ? 'selected' : ''}
                      >
                        <img src={image.url} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
                {gallery.length === 0 && !item.imageUrl && (
                  <p className="muted small-note">Ảnh minh họa.</p>
                )}
              </div>
              <div>
                <p className="eyebrow">{item.category}</p>
                <h1>{item.name}</h1>
                <Panel
                  title="Chọn size / màu"
                  className="costume-choice-panel"
                  action={<SizeGuide selectedSize={variant.size} />}
                >
                  <div className="variant-pills">
                    {item.variants.map((value) => (
                      <button
                        key={value.code}
                        className={variant.code === value.code ? 'active' : ''}
                        onClick={() => {
                          variantManuallyChosen.current = true;
                          setAutoVariantResolvedKey(autoVariantKey);
                          setVariantCode(value.code);
                          setPhoto(0);
                        }}
                        aria-pressed={variant.code === value.code}
                      >
                        {value.size} · {colorLabel(value.color)}
                      </button>
                    ))}
                  </div>
                  <KeyFacts
                    rows={[
                      { label: 'Giá thuê / ngày', value: money(variant.price) },
                      { label: 'Tiền cọc', value: money(variant.deposit) },
                    ]}
                  />
                </Panel>
                <Panel
                  title="Lịch thuê"
                  className="costume-choice-panel"
                  action={
                    showSchedule ? undefined : (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setScheduleOpen(true)}
                      >
                        Đổi lịch
                      </button>
                    )
                  }
                >
                  {showSchedule ? (
                    <div className="stack-form">
                      <div className="branch-picker-field">
                        <BranchSelector
                          value={branch}
                          options={branchOptions}
                          disabled={!branchOptionsReady || branchOptions.length === 0}
                          onChange={(next) => {
                            setScheduleOpen(true);
                            setBranchSelection(next);
                          }}
                        />
                        <BranchAddressNote branchName={branch} address={branchAddresses[branch]} />
                        <NearestBranchButton
                          value={branch}
                          onSelect={(next) => {
                            setScheduleOpen(true);
                            setBranchSelection(next);
                          }}
                        />
                      </div>
                      <div className="two-fields">
                        <DateTimeField
                          label="Nhận"
                          value={pickup}
                          min={minimumRentalDateTime(currentTime)}
                          error={pickupIssue}
                          onChange={(next) => {
                            setScheduleOpen(true);
                            setPeriod((current) => ({ ...current, pickup: next }));
                          }}
                        />
                        <DateTimeField
                          label="Trả"
                          value={due}
                          min={minimumRentalReturnDateTime(pickup, currentTime)}
                          error={returnIssue}
                          onChange={(next) => {
                            setScheduleOpen(true);
                            setPeriod((current) => ({ ...current, due: next }));
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="detail-schedule">
                      <strong>{branch}</strong>
                      <span>
                        {formatLocalDateTime(pickup)} → {formatLocalDateTime(due)}
                      </span>
                      <BranchAddressNote branchName={branch} address={branchAddresses[branch]} />
                    </div>
                  )}
                  {branchOptionsError && (
                    <Feedback tone="danger" title="Chưa tải được danh sách chi nhánh">
                      Hãy thử lại trước khi kiểm tra lịch thuê.{' '}
                      <button type="button" className="text-button" onClick={retryBranches}>
                        Thử lại
                      </button>
                    </Feedback>
                  )}
                  <Feedback
                    tone={
                      dateRangeIssue
                        ? 'warning'
                        : known
                          ? available
                            ? 'success'
                            : 'warning'
                          : 'info'
                    }
                    action={
                      availability === 'error' ? (
                        <Button
                          variant="secondary"
                          onClick={() => setAvailabilityRetry((value) => value + 1)}
                        >
                          Thử lại
                        </Button>
                      ) : undefined
                    }
                    title={
                      dateRangeIssue
                        ? 'Khoảng thuê chưa hợp lệ'
                        : availability === 'loading'
                          ? 'Đang kiểm tra khả dụng'
                          : availability === 'error'
                            ? 'Chưa kiểm tra được khả dụng'
                            : known
                              ? available
                                ? 'Có sẵn theo lịch đã chọn'
                                : 'Không có bộ phù hợp theo kỳ đã chọn'
                              : 'Chưa có dữ liệu khả dụng cho kỳ này'
                    }
                  >
                    {dateRangeIssue ??
                      (availability === 'error'
                        ? 'Thử tải lại hoặc gửi yêu cầu để studio kiểm tra.'
                        : known && !available
                          ? 'Thử đổi size, màu hoặc lịch thuê.'
                          : null)}
                  </Feedback>
                </Panel>
                <CartActions
                  cart={cart}
                  line={{
                    variantId: variant.apiId ?? `${item.id}|${variant.size} / ${variant.color}`,
                    costumeId: item.id,
                    variant: variant.apiId ? variant.code : `${variant.size} / ${variant.color}`,
                    quantity: 1,
                    name: item.name,
                    label: `${variant.size} / ${colorLabel(variant.color)}`,
                    active: true,
                  }}
                  rentNowDisabled={!!dateRangeIssue}
                  onOpenCart={() => go('cart')}
                  onRentNow={() =>
                    go('booking', {
                      ...catalogContext,
                      costume: item.id,
                      variant: variant.apiId ? variant.code : `${variant.size} / ${variant.color}`,
                      branch,
                      pickup,
                      returnAt: due,
                    })
                  }
                />
                {hasExtraDetails && (
                  <details className="costume-detail-extra" open>
                    <summary>Chi tiết trang phục</summary>
                    {description && <p>{description}</p>}
                    {item.material && (
                      <p>
                        <strong>Chất liệu:</strong> {item.material}
                      </p>
                    )}
                    {fit && (
                      <p>
                        <strong>Phom dáng:</strong> {fit}
                      </p>
                    )}
                    {item.accessories.length > 0 && (
                      <p>
                        <strong>Phụ kiện:</strong> {item.accessories.join(' · ')}
                      </p>
                    )}
                    {variant.replacement ? (
                      <p>
                        <strong>Giá thay thế:</strong> {money(variant.replacement)}
                      </p>
                    ) : null}
                  </details>
                )}
              </div>
            </div>
            <ProductReviews modelId={id} enabled={usePublicApi} />
          </div>
        );
      }}
    </StateGate>
  );
}

export function MyRentalsPage({
  id,
  scenario,
  go,
  customerCode,
  checkoutState,
}: {
  id?: string;
  scenario: DemoScenario;
  go: Navigate;
  customerCode: string;
  checkoutState?: string | null;
}) {
  const { loading, error, data, retry } = useFixtureResource(scenario, loadCustomerOrders);
  const [filter, setFilter] = useState('Tất cả');
  const [listPage, setListPage] = useState(1);
  const [dialog, setDialog] = useState(false);
  const [reason, setReason] = useState('');
  const [issue, setIssue] = useState('');
  const [cancelNotice, setCancelNotice] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<CustomerOrder>();
  const [endReason, setEndReason] = useState<{ orderId: string; text?: string; error?: boolean }>();
  const [reasonRetry, setReasonRetry] = useState(0);
  const reasonOrder = useMemo(
    () => (id ? (local?.id === id ? local : data?.find((order) => order.id === id)) : undefined),
    [id, local, data],
  );
  useEffect(() => {
    if (!id || !reasonOrder || reasonOrder.reason || !apiEnabled || !hasAccessToken()) return;
    if (!['REJECTED', 'CANCELLED', 'NO_SHOW'].includes(reasonOrder.status)) return;
    let active = true;
    void getCustomerOrderEndReason(id)
      .then((text) => {
        if (active) setEndReason({ orderId: id, text });
      })
      .catch(() => {
        if (active) setEndReason({ orderId: id, error: true });
      });
    return () => {
      active = false;
    };
  }, [id, reasonOrder, reasonRetry]);
  return (
    <StateGate loading={loading} error={error} data={data} retry={retry} allowEmpty>
      {(orders) => {
        // The authenticated API already scopes this collection to the current customer.
        // Keep the fixture filter for the offline/demo adapter, where multiple customers
        // intentionally exist in the same in-memory collection.
        const realApiMode = apiEnabled && hasAccessToken();
        const ownOrders = realApiMode
          ? orders
          : orders.filter((order) => order.customerCode === customerCode);
        if (!id && !ownOrders.length) {
          return (
            <div className="page">
              <PageHeading title="Đơn của tôi" />
              <EmptyState
                title="Bạn chưa có đơn thuê"
                action={<Button onClick={() => go('catalog')}>Xem bộ sưu tập</Button>}
              />
            </div>
          );
        }
        const visible = ownOrders.filter((order) => filter === 'Tất cả' || order.status === filter);
        const pageCount = Math.max(1, Math.ceil(visible.length / customerOrderPageSize));
        const currentPage = Math.min(listPage, pageCount);
        const pageOrders = visible.slice(
          (currentPage - 1) * customerOrderPageSize,
          currentPage * customerOrderPageSize,
        );
        const selected = id
          ? local?.id === id
            ? local
            : ownOrders.find((order) => order.id === id)
          : undefined;
        const nextStepText = selected ? customerOrderNextStep(selected) : undefined;
        const nextStep =
          selected &&
          !(
            realApiMode &&
            selected.status === 'PENDING_CONFIRMATION' &&
            nextStepText === 'Chờ Studio xác nhận; chưa cần thanh toán.'
          )
            ? nextStepText
            : undefined;
        const advanceReceived =
          checkoutState === 'return' &&
          selected?.status === 'CONFIRMED' &&
          selected?.advanceDepositVnd &&
          selected.apiPayments?.some(
            (payment) =>
              payment.purpose === 'DEPOSIT' &&
              payment.status === 'SUCCEEDED' &&
              payment.amount === selected.advanceDepositVnd,
          );
        const confirm = async () => {
          if (!selected || !reason.trim()) {
            setIssue('Nhập lý do hủy trước khi xác nhận.');
            return;
          }
          setBusy(true);
          setIssue('');
          try {
            setLocal(await studioAdapter.cancelCustomerOrder(selected.id, reason, scenario));
            setEndReason({ orderId: selected.id, text: reason.trim() });
            setDialog(false);
            setCancelNotice(`Đã hủy đơn ${selected.id}.`);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            retry();
          } catch (e) {
            setIssue(e instanceof Error ? e.message : 'Không thể hủy đơn.');
          } finally {
            setBusy(false);
          }
        };
        if (id && !selected)
          return (
            <div className="page">
              <EmptyState
                title="Không tìm thấy đơn của bạn"
                action={<Button onClick={() => go('myRentals')}>Về danh sách</Button>}
              />
            </div>
          );
        const copyOrderCode = async (code: string) => {
          try {
            await navigator.clipboard.writeText(code);
            setCopyNotice('Đã sao chép');
          } catch {
            setCopyNotice('Chưa sao chép được');
          }
        };
        return (
          <div className="page">
            {selected && (
              <button type="button" className="text-link" onClick={() => go('myRentals')}>
                ← Tất cả đơn
              </button>
            )}
            <PageHeading
              title={
                selected
                  ? groupCostumeNames(
                      selected.items?.length
                        ? selected.items.map((item) => item.costume)
                        : [selected.costume],
                    )
                  : 'Đơn của tôi'
              }
              action={
                selected ? (
                  <p className="order-code">
                    <span>Mã đơn</span> <strong>{selected.id}</strong>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Sao chép mã đơn ${selected.id}`}
                      title="Sao chép mã đơn"
                      onClick={() => void copyOrderCode(selected.id)}
                    >
                      <Icon name="copy" size={18} />
                    </button>
                    <span role="status">{copyNotice}</span>
                  </p>
                ) : undefined
              }
            />
            {cancelNotice && selected && (
              <div role="status">
                <Feedback tone="success" title={cancelNotice}>
                  Studio đã nhận yêu cầu hủy. Nếu bạn đã thanh toán, khoản hoàn sẽ hiện ở mục Hoàn
                  tiền bên dưới.
                </Feedback>
              </div>
            )}
            {selected ? (
              <>
                <div className="feature-two-column">
                  <div>
                    {advanceReceived ? (
                      <Feedback tone="success" title="Đã đặt cọc">
                        Studio đã nhận cọc giữ chỗ {money(selected.advanceDepositVnd ?? 0)} và xác
                        nhận đơn.
                      </Feedback>
                    ) : (
                      nextStep && (
                        <p className="customer-next-step">
                          <strong>Tiếp theo:</strong> {nextStep}
                        </p>
                      )
                    )}
                    <Panel title="Thông tin thuê">
                      <div className="feature-status-row">
                        <StatusLabel {...orderStatus[selected.status]} />
                        <StatusLabel
                          text={`Tiền thuê: ${customerMoneyStatus(selected.rentalStatus)}`}
                          tone={
                            selected.rentalStatus === 'Đã thu đủ'
                              ? 'success'
                              : selected.rentalStatus === 'Chưa thu'
                                ? 'neutral'
                                : 'warning'
                          }
                        />
                        <StatusLabel
                          text={`Cọc: ${customerMoneyStatus(selected.depositStatus)}`}
                          tone="info"
                        />
                        {selected.returnStatus && (
                          <StatusLabel
                            text={`Tình trạng đồ: ${selected.returnStatus}`}
                            tone="neutral"
                          />
                        )}
                      </div>
                      <KeyFacts
                        rows={[
                          {
                            label: 'Trang phục',
                            value: selected.items?.length ? (
                              <span className="item-lines">
                                {selected.items.map((item, index) => (
                                  <span key={`${index}-${item.variantId ?? item.variant}`}>
                                    {item.costume} · {item.variant}
                                  </span>
                                ))}
                              </span>
                            ) : (
                              `${selected.costume} · ${selected.variant}`
                            ),
                          },
                          {
                            label: 'Chi nhánh nhận và trả',
                            value: (
                              <>
                                {selected.branch}
                                <BranchAddressNote branchName={selected.branch} />
                              </>
                            ),
                          },
                          { label: 'Nhận', value: selected.pickup },
                          { label: 'Hạn trả', value: selected.due },
                          ...(selected.note?.trim()
                            ? [{ label: 'Ghi chú của bạn', value: selected.note }]
                            : []),
                        ]}
                      />
                      {(selected.reason ??
                        (endReason?.orderId === selected.id ? endReason.text : undefined)) && (
                        <Feedback tone="warning" title="Lý do kết thúc đơn">
                          {selected.reason ?? endReason?.text}
                        </Feedback>
                      )}
                      {endReason?.orderId === selected.id && endReason.error && (
                        <Feedback
                          tone="warning"
                          title="Chưa tải được lý do"
                          action={
                            <Button
                              variant="secondary"
                              onClick={() => setReasonRetry((value) => value + 1)}
                            >
                              Thử lại
                            </Button>
                          }
                        />
                      )}
                      {selected.canCancel && (
                        <div className="destructive-area">
                          <Button
                            variant="danger"
                            onClick={() => {
                              setReason('');
                              setIssue('');
                              setDialog(true);
                            }}
                          >
                            {selected.status === 'PENDING_CONFIRMATION' ? 'Hủy yêu cầu' : 'Hủy đơn'}
                          </Button>
                        </div>
                      )}
                    </Panel>
                    <details className="customer-order-history">
                      <summary>Lịch sử đơn</summary>
                      <OrderHistory orderCode={selected.id} fallback={selected.history}>
                        {(items) => <Timeline items={items} />}
                      </OrderHistory>
                    </details>
                  </div>
                  <div className="order-side">
                    {realApiMode && selected.status === 'PENDING_DEPOSIT' ? (
                      <AdvanceDepositPanel
                        key={selected.id}
                        order={selected}
                        checkoutState={checkoutState}
                        onOrderChanged={retry}
                      />
                    ) : (
                      <CustomerPaymentPanel
                        orderId={selected.id}
                        orderStatus={selected.status}
                        payments={selected.apiPayments ?? []}
                        expectedRental={selected.rental}
                        expectedDeposit={selected.deposit}
                        advanceDeposit={selected.advanceDepositVnd}
                        pickupMissed={isPickupMissed(selected)}
                        realApiMode={realApiMode}
                        onOrdersRefresh={retry}
                      />
                    )}
                    <MoneySummary
                      rental={selected.rental}
                      discount={selected.discountVnd}
                      promotionCode={selected.promotionCode}
                      showTotal={[
                        'PENDING_CONFIRMATION',
                        'PENDING_DEPOSIT',
                        'CONFIRMED',
                        'PREPARING',
                        'READY_FOR_PICKUP',
                      ].includes(selected.status)}
                      deposit={selected.deposit}
                      extra={selected.extra}
                      extraLabel={selected.status === 'CANCELLED' ? 'Phí hủy' : undefined}
                      extraStatus={
                        selected.status === 'CANCELLED' || !selected.extraStatus
                          ? undefined
                          : customerMoneyStatus(selected.extraStatus)
                      }
                      extraNote={selected.extraNote}
                      note={
                        ['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(selected.status)
                          ? [selected.rentalStatus, selected.depositStatus].every((status) =>
                              ['Chưa thu', 'Không có'].includes(status),
                            )
                            ? 'Đơn đã đóng và bạn chưa thanh toán khoản nào, nên không phải trả các số tiền trên.'
                            : 'Đơn đã đóng. Các số trên là giá của đơn; số đã trả và đã hoàn xem ở mục Hoàn tiền.'
                          : undefined
                      }
                    />
                    {selected.refundStatus !== 'Chưa có' &&
                      selected.refundStatus !== 'Chưa có dữ liệu' && (
                        <Panel title="Hoàn tiền">
                          <KeyFacts
                            rows={[
                              ...(selected.refund > 0
                                ? [{ label: 'Đã hoàn', value: money(selected.refund) }]
                                : []),
                              ...(selected.refundPendingAmount
                                ? [
                                    {
                                      label: 'Đang chờ hoàn',
                                      value: money(selected.refundPendingAmount),
                                    },
                                  ]
                                : []),
                              { label: 'Trạng thái', value: selected.refundStatus },
                              ...(selected.refundUpdatedAt
                                ? [{ label: 'Cập nhật', value: selected.refundUpdatedAt }]
                                : []),
                            ]}
                          />
                        </Panel>
                      )}
                  </div>
                </div>
                <CustomerOrderReviews order={selected} onSaved={retry} />
              </>
            ) : (
              <>
                <FilterBar>
                  <SelectField
                    label="Lọc trạng thái"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setListPage(1);
                    }}
                  >
                    <option>Tất cả</option>
                    {Array.from(
                      new Set(
                        ownOrders
                          .map((order) => order.status)
                          .filter((status) => status !== 'DRAFT'),
                      ),
                    ).map((status) => (
                      <option key={status} value={status}>
                        {orderStatus[status].text}
                      </option>
                    ))}
                  </SelectField>
                </FilterBar>
                {visible.length ? (
                  <div className="customer-order-list">
                    <div className="order-table-scroll customer-order-table">
                      <table className="order-table">
                        <thead>
                          <tr>
                            <th scope="col">Mã đơn</th>
                            <th scope="col">Trang phục</th>
                            <th scope="col">Nhận</th>
                            <th scope="col">Hạn trả</th>
                            <th scope="col">Trạng thái</th>
                            <th scope="col">Tiền thuê</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageOrders.map((order) => (
                            <tr
                              key={order.id}
                              onClick={() => go('myRentalDetail', { order: order.id })}
                            >
                              <td>
                                {/* The row handles the click; the button keeps it reachable by keyboard. */}
                                <button type="button" className="order-table-link">
                                  {order.id}
                                </button>
                              </td>
                              <td>
                                {order.items?.length
                                  ? groupCostumeNames(order.items.map((item) => item.costume))
                                  : order.costume}
                                {customerOrderBadge(order) && (
                                  <span className="order-action-badge">
                                    {customerOrderBadge(order)}
                                  </span>
                                )}
                              </td>
                              <td>{order.pickup}</td>
                              <td>{order.due}</td>
                              <td>
                                <StatusLabel {...orderStatus[order.status]} />
                              </td>
                              <td>{money(order.rental)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="customer-order-mobile-list">
                      {pageOrders.map((order) => (
                        <button
                          key={order.id}
                          type="button"
                          className="customer-order-card"
                          onClick={() => go('myRentalDetail', { order: order.id })}
                        >
                          <span>
                            <strong>{order.id}</strong>
                            <StatusLabel {...orderStatus[order.status]} />
                          </span>
                          <span>
                            {order.items?.length
                              ? groupCostumeNames(order.items.map((item) => item.costume))
                              : order.costume}
                            {customerOrderBadge(order) && (
                              <span className="order-action-badge">
                                {customerOrderBadge(order)}
                              </span>
                            )}
                          </span>
                          <small>
                            Nhận {order.pickup} · Trả {order.due}
                          </small>
                        </button>
                      ))}
                    </div>
                    {pageCount > 1 && (
                      <nav className="customer-order-pagination" aria-label="Trang đơn thuê">
                        <span aria-live="polite">
                          {(currentPage - 1) * customerOrderPageSize + 1}–
                          {Math.min(currentPage * customerOrderPageSize, visible.length)} /{' '}
                          {visible.length}
                        </span>
                        <div>
                          <Button
                            variant="secondary"
                            disabled={currentPage === 1}
                            onClick={() => setListPage(currentPage - 1)}
                          >
                            Trước
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={currentPage === pageCount}
                            onClick={() => setListPage(currentPage + 1)}
                          >
                            Tiếp
                          </Button>
                        </div>
                      </nav>
                    )}
                  </div>
                ) : (
                  <EmptyState
                    title="Không có đơn ở trạng thái này"
                    action={
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setFilter('Tất cả');
                          setListPage(1);
                        }}
                      >
                        Xem tất cả đơn
                      </Button>
                    }
                  />
                )}
              </>
            )}
            {!dialog && (
              <InlineIssue
                text={issue}
                conflict={scenario === 'version' || scenario === 'cancelled'}
              />
            )}
            {dialog && selected && realApiMode && (
              <OrderCancelDialog
                key={selected.id}
                orderCode={selected.id}
                title={
                  selected.status === 'PENDING_CONFIRMATION' ? 'Hủy yêu cầu thuê' : 'Hủy đơn thuê'
                }
                onClose={() => setDialog(false)}
                onCancelled={(cancelReason) => {
                  setEndReason({ orderId: selected.id, text: cancelReason });
                  setDialog(false);
                  setCancelNotice(`Đã hủy đơn ${selected.id}.`);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  retry();
                }}
              />
            )}
            {dialog && selected && !realApiMode && (
              <ConfirmDialog
                title="Hủy yêu cầu thuê"
                confirmText="Xác nhận hủy"
                danger
                loading={busy}
                onClose={() => {
                  setDialog(false);
                  setIssue('');
                }}
                onConfirm={() => void confirm()}
              >
                <p>
                  Yêu cầu {selected.id} sẽ kết thúc ngay khi hủy. Nếu đã trả tiền tại chi nhánh, hãy
                  nhắn Studio để được hoàn.
                </p>
                <Field
                  label="Lý do hủy (bắt buộc)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  error={issue && !reason.trim() ? issue : undefined}
                />
                {issue && reason.trim() && <InlineIssue text={issue} />}
              </ConfirmDialog>
            )}
          </div>
        );
      }}
    </StateGate>
  );
}

function CustomerPaymentPanel({
  orderId,
  orderStatus,
  payments,
  expectedRental,
  expectedDeposit,
  advanceDeposit = 0,
  pickupMissed = false,
  realApiMode,
  onOrdersRefresh,
}: {
  orderId: string;
  orderStatus: string;
  payments: NonNullable<CustomerOrder['apiPayments']>;
  expectedRental: number;
  expectedDeposit: number;
  /** Phần cọc khách trả trước để giữ chỗ, nằm trong tổng tiền cọc. */
  advanceDeposit?: number;
  /** Đã qua giờ nhận mà chưa nhận đồ: không mời khách trả tiền cho lịch không còn dùng được. */
  pickupMissed?: boolean;
  realApiMode: boolean;
  onOrdersRefresh: () => void;
}) {
  const [settlement, setSettlement] = useState<SettlementSnapshot>();
  const [paymentRecords, setPaymentRecords] = useState<
    {
      purpose: string;
      amount: number | string;
      status: string;
      method?: string;
      checkoutUrl?: string | null;
    }[]
  >(payments);
  const [loading, setLoading] = useState(true);
  const [busyPurpose, setBusyPurpose] = useState<'RENTAL' | 'DEPOSIT' | 'EXTRA' | ''>('');
  const [closing, setClosing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [checkout, setCheckout] = useState<{
    purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA';
    url: string;
    amount: number;
    expiresAt?: string | null;
  }>();
  const paymentReadyStatuses = [
    'CONFIRMED',
    'PREPARING',
    'READY_FOR_PICKUP',
    'ACTIVE',
    'RETURN_INSPECTION',
  ];
  const paymentPendingConfirmation = orderStatus === 'PENDING_CONFIRMATION';
  const canPay = paymentReadyStatuses.includes(orderStatus);
  const retryPaymentState = () => {
    setLoading(true);
    setLoadError('');
    setReloadKey((value) => value + 1);
  };

  useEffect(() => {
    if (!realApiMode || !canPay) return;
    let active = true;
    const load = async () => {
      const current = await Promise.all([getOrderSettlement(orderId), listOrderPayments(orderId)]);
      if (!current[0].onlineCheckouts?.length) return current;
      try {
        // Hỏi payOS để trạng thái đúng cả khi thông báo tự động bị lỡ.
        const checked = await reconcileOnlineCheckouts(orderId, 'REFRESH');
        return [checked, await listOrderPayments(orderId)] as const;
      } catch {
        return current;
      }
    };
    void load()
      .then(([result, records]) => {
        if (!active) return;
        setSettlement(result);
        setPaymentRecords(
          records.map((payment) => ({
            purpose: payment.purpose,
            amount: Number(payment.amountVnd),
            status: payment.status,
            method: payment.method,
            checkoutUrl: payment.checkoutUrl,
          })),
        );
      })
      .catch((caught: unknown) => {
        if (active)
          setLoadError(
            caught instanceof Error
              ? caught.message
              : 'Chưa tải được trạng thái thanh toán. Hãy thử lại.',
          );
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [canPay, orderId, realApiMode, reloadKey]);

  if (!realApiMode || (!canPay && !paymentPendingConfirmation)) return null;
  const moneyValue = (value?: string | number) => Number(value ?? 0);
  const rows = settlement
    ? [
        {
          purpose: 'DEPOSIT' as const,
          label: 'Tiền cọc',
          actionLabel: 'Đặt cọc online',
          due: moneyValue(settlement.deposit.dueVnd),
          paid: moneyValue(settlement.deposit.paidVnd),
          remaining: Math.max(
            0,
            moneyValue(settlement.deposit.dueVnd) - moneyValue(settlement.deposit.paidVnd),
          ),
        },
        {
          purpose: 'RENTAL' as const,
          label: 'Tiền thuê',
          actionLabel: 'Thanh toán tiền thuê',
          due: moneyValue(settlement.rental.dueVnd),
          paid: moneyValue(settlement.rental.paidVnd),
          remaining: moneyValue(settlement.rental.remainingVnd),
        },
        {
          purpose: 'EXTRA' as const,
          label: 'Phụ phí',
          actionLabel: 'Thanh toán phụ phí',
          due: moneyValue(settlement.extra.dueVnd),
          paid: moneyValue(settlement.extra.paidVnd),
          remaining: moneyValue(settlement.extra.remainingVnd),
        },
      ]
    : [];
  const settlementMismatch =
    !!settlement &&
    (moneyValue(settlement.rental.dueVnd) !== Math.round(expectedRental) ||
      moneyValue(settlement.deposit.dueVnd) !== Math.round(expectedDeposit));
  const pendingPayment = (purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA') =>
    paymentRecords.find(
      (payment) =>
        payment.purpose === purpose &&
        payment.method === 'PAYMENT_GATEWAY' &&
        ['PENDING', 'PROCESSING'].includes(payment.status),
    );
  const closeCheckout = async () => {
    if (busyPurpose || closing) return;
    setClosing(true);
    setCheckoutError('');
    try {
      await reconcileOnlineCheckouts(orderId, 'CANCEL');
      setCheckout(undefined);
      retryPaymentState();
    } catch (caught) {
      setCheckoutError(
        caught instanceof Error ? caught.message : 'Chưa đóng được link thanh toán. Hãy thử lại.',
      );
    } finally {
      setClosing(false);
    }
  };
  const startCheckout = async (purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA', amount: number) => {
    if (busyPurpose || amount <= 0) return;
    setBusyPurpose(purpose);
    setCheckoutError('');
    setCheckout(undefined);
    try {
      const result = await createPaymentCheckout(orderId, purpose, amount);
      if (result.payment.status === 'SUCCEEDED') {
        retryPaymentState();
        return;
      }
      const url = paymentCheckoutUrl(result.checkoutUrl);
      if (!url) {
        setCheckoutError(
          'Máy chủ chưa trả về liên kết thanh toán an toàn. Hãy tải lại quyết toán.',
        );
        return;
      }
      setCheckout({ purpose, url, amount, expiresAt: result.expiresAt });
      setPaymentRecords((current) => [
        {
          purpose,
          amount,
          status: result.payment.status,
          method: result.payment.method,
          checkoutUrl: url,
        },
        ...current.filter(
          (payment) =>
            payment.purpose !== purpose || !['PENDING', 'PROCESSING'].includes(payment.status),
        ),
      ]);
    } catch (caught) {
      setCheckoutError(
        caught instanceof Error
          ? caught.message
          : 'Chưa tạo được phiên thanh toán. Hãy kiểm tra trạng thái rồi thử lại.',
      );
    } finally {
      setBusyPurpose('');
    }
  };

  return (
    <Panel
      title="Thanh toán"
      action={
        <Button
          type="button"
          variant="quiet"
          disabled={(canPay && loading) || !!busyPurpose}
          onClick={onOrdersRefresh}
        >
          Cập nhật trạng thái
        </Button>
      }
    >
      {paymentPendingConfirmation && pickupMissed ? (
        <Feedback tone="warning" title="Lịch thuê đã qua, chưa cần thanh toán">
          Nhắn Studio để dời lịch, hoặc hủy yêu cầu và đặt lại với giờ nhận mới.
        </Feedback>
      ) : paymentPendingConfirmation ? (
        <Feedback tone="info" title="Thanh toán sau khi Studio xác nhận">
          Studio đang kiểm tra lịch thuê. Bạn có thể thanh toán online hoặc tại chi nhánh khi đơn
          được duyệt.
        </Feedback>
      ) : loading && !settlement ? (
        <Skeleton label="Đang tải trạng thái thanh toán…" />
      ) : loadError && !settlement ? (
        <Feedback
          tone="danger"
          title="Chưa tải được trạng thái thanh toán"
          action={
            <Button variant="secondary" onClick={retryPaymentState}>
              Thử lại
            </Button>
          }
        >
          {loadError}
        </Feedback>
      ) : (
        <div className="customer-payment-list">
          {pickupMissed && rows.some((row) => row.purpose !== 'EXTRA' && row.remaining > 0) && (
            <Feedback tone="warning" title="Tạm khóa thanh toán vì đã qua giờ nhận">
              Hủy đơn này và đặt lại với giờ nhận mới, hoặc nhắn Studio nếu bạn vẫn muốn nhận đồ.
            </Feedback>
          )}
          {settlementMismatch && (
            <Feedback
              tone="danger"
              title="Số tiền trong đơn chưa khớp"
              action={
                <Button
                  variant="secondary"
                  disabled={loading || !!busyPurpose}
                  onClick={onOrdersRefresh}
                >
                  Tải lại số tiền
                </Button>
              }
            >
              Chi tiết đơn và quyết toán đang hiển thị số tiền khác nhau. Tạm thời chưa thể mở thanh
              toán để tránh thu sai; nếu tải lại vẫn còn, vui lòng liên hệ Studio.
            </Feedback>
          )}
          {checkoutError && (
            <Feedback
              tone="danger"
              title="Chưa cập nhật được thanh toán"
              action={
                <Button variant="secondary" onClick={retryPaymentState}>
                  Cập nhật trạng thái
                </Button>
              }
            >
              {checkoutError} Bấm “Cập nhật trạng thái” trước khi thử lại để tránh trả hai lần.
            </Feedback>
          )}
          {rows.map((row) => {
            const activeCheckout = checkout?.purpose === row.purpose ? checkout : undefined;
            const pending =
              pendingPayment(row.purpose) ??
              (activeCheckout
                ? { amount: activeCheckout.amount, checkoutUrl: activeCheckout.url }
                : undefined);
            if (row.due <= 0 && row.paid <= 0 && row.remaining <= 0 && !pending) return null;
            const pendingUrl = paymentCheckoutUrl(pending?.checkoutUrl);
            const paymentStatus = pending
              ? 'Chờ thanh toán'
              : row.due <= 0
                ? 'Chưa có'
                : row.remaining <= 0
                  ? 'Đã thanh toán đủ'
                  : row.paid > 0
                    ? `Còn trả ${money(row.remaining)}`
                    : 'Chưa thanh toán';
            return (
              <div className="customer-payment-row" key={row.purpose}>
                <div className="customer-payment-row__summary">
                  <strong>{row.label}</strong>
                  <span>{money(row.due)}</span>
                  <small>
                    {pending
                      ? 'Link đang mở: ' + money(Number(pending.amount))
                      : `Đã thanh toán ${money(row.paid)} · Còn lại ${money(row.remaining)}`}
                  </small>
                  {row.purpose === 'DEPOSIT' &&
                    advanceDeposit > 0 &&
                    advanceDeposit < row.due &&
                    row.paid >= advanceDeposit && (
                      <small>
                        Cọc giữ chỗ {money(advanceDeposit)}: đã trả. Cọc còn lại{' '}
                        {money(row.due - advanceDeposit)}:{' '}
                        {row.remaining <= 0 ? 'đã trả' : 'trả online hoặc khi nhận đồ'}.
                      </small>
                    )}
                </div>
                <div className="customer-payment-row__actions">
                  <StatusLabel
                    text={paymentStatus}
                    tone={
                      pending
                        ? 'warning'
                        : row.due <= 0
                          ? 'neutral'
                          : row.remaining <= 0
                            ? 'success'
                            : row.paid > 0
                              ? 'info'
                              : 'neutral'
                    }
                  />
                  {pendingUrl && !activeCheckout && !settlementMismatch && (
                    <a
                      className="button button-secondary"
                      href={pendingUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {row.purpose === 'DEPOSIT' ? 'Tiếp tục đặt cọc' : 'Tiếp tục thanh toán'}
                    </a>
                  )}
                  {!pending &&
                    row.remaining > 0 &&
                    !settlementMismatch &&
                    !(pickupMissed && row.purpose !== 'EXTRA') && (
                      <Button
                        type="button"
                        variant={row.purpose === 'DEPOSIT' ? 'primary' : 'secondary'}
                        loading={busyPurpose === row.purpose}
                        disabled={!!busyPurpose || loading || settlementMismatch}
                        onClick={() => void startCheckout(row.purpose, row.remaining)}
                      >
                        {row.actionLabel}
                      </Button>
                    )}
                  {activeCheckout && !settlementMismatch && (
                    <a
                      className="button button-primary"
                      href={activeCheckout.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Mở cổng thanh toán
                    </a>
                  )}
                  {settlement?.onlineCheckouts && pending && (
                    <Button
                      type="button"
                      variant="quiet"
                      loading={closing}
                      disabled={closing || loading || !!busyPurpose}
                      onClick={() => void closeCheckout()}
                    >
                      Hủy link này
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {loadError && settlement && (
            <Feedback
              tone="danger"
              title="Chưa làm mới được trạng thái thanh toán"
              action={
                <Button variant="secondary" onClick={retryPaymentState}>
                  Thử lại
                </Button>
              }
            >
              {loadError} Trạng thái đang hiển thị có thể chưa phải dữ liệu mới nhất.
            </Feedback>
          )}
          {rows.some((row) => {
            const pending = pendingPayment(row.purpose);
            return !!pending && !paymentCheckoutUrl(pending.checkoutUrl);
          }) && (
            <p className="muted small-note" role="status">
              Giao dịch đang chờ cổng xác nhận và chưa có liên kết tiếp tục. Hãy tải lại trạng thái;
              đừng tạo khoản thanh toán khác.
            </p>
          )}
          {checkout?.expiresAt && (
            <p className="field-hint">
              Liên kết hết hạn lúc{' '}
              {new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(
                new Date(checkout.expiresAt),
              )}
              .
            </p>
          )}
          {rows.some((row) => pendingPayment(row.purpose)) && (
            <p className="muted small-note">
              Đã chuyển khoản? Chọn “Cập nhật trạng thái” để kiểm tra. Muốn trả tại chi nhánh? Hủy
              link rồi thanh toán tại quầy.
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

export function AccountPage({
  scenario,
  go,
  onRoleChange,
  apiIdentity,
  realApiMode = false,
}: {
  scenario: DemoScenario;
  go: Navigate;
  onRoleChange: (role: 'CUSTOMER' | 'SALES_STAFF' | 'INVENTORY_STAFF' | 'ADMIN') => void;
  apiIdentity?: {
    displayName: string;
    email: string;
    roles: { name: string; branchId: string | null; actorGroup?: string }[];
  };
  realApiMode?: boolean;
}) {
  const [state, setState] = useState<
    'entry' | 'profile' | 'PENDING' | 'LOCKED' | 'INACTIVE' | 'unauthorized' | 'ready'
  >('entry');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'CUSTOMER' | 'SALES_STAFF' | 'INVENTORY_STAFF' | 'ADMIN'>(
    'CUSTOMER',
  );
  const [attempted, setAttempted] = useState(false);
  const [accountName, setAccountName] = useState(apiIdentity?.displayName ?? '');
  const [accountPhone, setAccountPhone] = useState('');
  const [savedAccountProfile, setSavedAccountProfile] = useState({
    name: apiIdentity?.displayName ?? '',
    phone: '',
  });
  const [accountEditing, setAccountEditing] = useState(false);
  const [profileRetry, setProfileRetry] = useState(0);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileIssue, setProfileIssue] = useState('');
  const [profileFieldIssue, setProfileFieldIssue] = useState<{
    name: 'displayName' | 'phone';
    message: string;
  }>();
  const [profileNotice, setProfileNotice] = useState('');
  const [profileAvailable, setProfileAvailable] = useState(false);
  const isApiCustomer = Boolean(
    realApiMode &&
    apiIdentity?.roles.some((assignedRole) => assignedRole.actorGroup === 'CUSTOMER'),
  );
  // Tài khoản nhân viên có thể kèm vai trò khách, nhưng không vào được trang của khách.
  const isWorkAccount = Boolean(
    realApiMode && apiIdentity?.roles.some(({ actorGroup }) => actorGroup !== 'CUSTOMER'),
  );
  const profileRef = useRef<HTMLDivElement>(null);
  const accountFormRef = useRef<HTMLFormElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state === 'profile') profileRef.current?.querySelector('input')?.focus();
    if (state === 'ready') successRef.current?.focus();
  }, [state]);
  useEffect(() => {
    if (attempted) profileRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempted]);
  useEffect(() => {
    if (!profileFieldIssue || profileSaving) return;
    const input = accountFormRef.current?.elements.namedItem(profileFieldIssue.name);
    if (input instanceof HTMLInputElement) input.focus();
  }, [profileFieldIssue, profileSaving]);
  useEffect(() => {
    if (!isApiCustomer) return;
    let active = true;
    void getOwnCustomerProfile()
      .then((profile) => {
        if (!active) return;
        setAccountName(profile.displayName);
        setAccountPhone(displayPhone(profile.phone));
        setSavedAccountProfile({ name: profile.displayName, phone: profile.phone ?? '' });
        setProfileIssue('');
        setProfileAvailable(true);
      })
      .catch(() => {
        if (active) setProfileIssue('Chưa tải được thông tin liên hệ. Hãy thử tải lại.');
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiIdentity?.email, isApiCustomer, profileRetry]);

  const saveAccountProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileIssue('');
    setProfileFieldIssue(undefined);
    setProfileNotice('');
    const phoneIsValid = !accountPhone.trim() || isValidPhone(accountPhone);
    if (!accountName.trim()) {
      setProfileFieldIssue({ name: 'displayName', message: 'Nhập họ và tên.' });
      return;
    }
    if (!phoneIsValid) {
      setProfileFieldIssue({
        name: 'phone',
        message: 'Số điện thoại chưa đúng. Nhập 10 số, ví dụ 0912 345 678.',
      });
      return;
    }
    setProfileSaving(true);
    try {
      const updated = await updateOwnCustomerProfile({
        displayName: accountName.trim(),
        phone: accountPhone.trim() || null,
      });
      setAccountName(updated.displayName);
      setAccountPhone(displayPhone(updated.phone));
      setSavedAccountProfile({ name: updated.displayName, phone: updated.phone ?? '' });
      setAccountEditing(false);
      setProfileNotice('Đã lưu thông tin liên hệ.');
      setProfileAvailable(true);
      window.dispatchEvent(new Event('api-session-changed'));
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'CONTACT_CONFLICT') {
        setProfileFieldIssue({
          name: 'phone',
          message: 'Số điện thoại này đã được dùng cho tài khoản khác.',
        });
      } else {
        setProfileIssue('Chưa lưu được thông tin. Hãy kiểm tra kết nối rồi thử lại.');
      }
    } finally {
      setProfileSaving(false);
    }
  };
  const closeAccountEditor = () => {
    if (profileSaving) return;
    setAccountName(savedAccountProfile.name);
    setAccountPhone(displayPhone(savedAccountProfile.phone));
    setProfileIssue('');
    setProfileFieldIssue(undefined);
    setAccountEditing(false);
  };
  if (realApiMode) {
    return (
      <div className="page account-page account-page--profile">
        <PageHeading title="Tài khoản" />
        <div className="account-layout">
          <Panel title={apiIdentity ? 'Hồ sơ' : 'Đăng nhập'}>
            {apiIdentity ? (
              <>
                <span className="account-avatar" aria-hidden="true">
                  {(savedAccountProfile.name || apiIdentity.displayName || apiIdentity.email)
                    .trim()
                    .split(/\s+/)
                    .at(-1)
                    ?.charAt(0)
                    .toUpperCase()}
                </span>
                <KeyFacts
                  rows={[
                    {
                      label: 'Họ tên',
                      value: profileAvailable ? savedAccountProfile.name : apiIdentity.displayName,
                    },
                    {
                      label: 'Email',
                      value: <span className="account-email">{apiIdentity.email}</span>,
                    },
                    ...(isApiCustomer
                      ? [
                          {
                            label: 'Điện thoại',
                            value: profileAvailable
                              ? displayPhone(savedAccountProfile.phone) || 'Chưa thêm'
                              : profileLoading
                                ? 'Đang tải'
                                : 'Chưa tải được',
                          },
                        ]
                      : []),
                    ...(isApiCustomer
                      ? []
                      : [
                          {
                            label: 'Vai trò',
                            value:
                              apiIdentity.roles.map((role) => role.name).join(', ') ||
                              'Chưa được gán',
                          },
                        ]),
                  ]}
                />
                {isApiCustomer && (
                  <>
                    {profileLoading && <Skeleton label="Đang tải thông tin liên hệ…" />}
                    {profileIssue && !accountEditing && (
                      <Feedback
                        tone="danger"
                        title="Chưa cập nhật được hồ sơ"
                        action={
                          !profileAvailable ? (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setProfileLoading(true);
                                setProfileRetry((value) => value + 1);
                              }}
                            >
                              Thử lại
                            </Button>
                          ) : undefined
                        }
                      >
                        {profileIssue}
                      </Feedback>
                    )}
                    {profileNotice && <Feedback tone="success" title={profileNotice} />}
                    <div className="feature-actions">
                      {!isWorkAccount && (
                        <Button variant="secondary" onClick={() => go('myRentals')}>
                          Đơn của tôi
                        </Button>
                      )}
                      {profileAvailable && (
                        <Button
                          onClick={() => {
                            setAccountEditing(true);
                            setProfileNotice('');
                            setProfileIssue('');
                          }}
                        >
                          Chỉnh sửa liên hệ
                        </Button>
                      )}
                    </div>
                    {profileAvailable && accountEditing && (
                      <DetailDialog
                        title="Chỉnh sửa liên hệ"
                        className="account-edit-dialog"
                        onClose={closeAccountEditor}
                      >
                        {profileIssue && (
                          <Feedback tone="danger" title="Chưa cập nhật được hồ sơ">
                            {profileIssue}
                          </Feedback>
                        )}
                        <form
                          ref={accountFormRef}
                          className="stack-form"
                          onSubmit={(event) => void saveAccountProfile(event)}
                        >
                          <Field
                            label="Họ và tên"
                            name="displayName"
                            autoComplete="name"
                            maxLength={255}
                            value={accountName}
                            onChange={(event) => {
                              setAccountName(event.target.value);
                              if (profileFieldIssue?.name === 'displayName')
                                setProfileFieldIssue(undefined);
                            }}
                            error={
                              profileFieldIssue?.name === 'displayName'
                                ? profileFieldIssue.message
                                : undefined
                            }
                            disabled={profileSaving}
                          />
                          <Field
                            label="Số điện thoại liên hệ (không bắt buộc)"
                            name="phone"
                            type="tel"
                            autoComplete="tel"
                            inputMode="tel"
                            placeholder="09xx xxx xxx"
                            value={accountPhone}
                            onChange={(event) => {
                              setAccountPhone(event.target.value);
                              if (profileFieldIssue?.name === 'phone')
                                setProfileFieldIssue(undefined);
                            }}
                            error={
                              profileFieldIssue?.name === 'phone'
                                ? profileFieldIssue.message
                                : undefined
                            }
                            disabled={profileSaving}
                          />
                          <div className="feature-actions">
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={profileSaving}
                              onClick={closeAccountEditor}
                            >
                              Hủy
                            </Button>
                            <Button type="submit" loading={profileSaving} disabled={profileLoading}>
                              Lưu
                            </Button>
                          </div>
                        </form>
                      </DetailDialog>
                    )}
                  </>
                )}
              </>
            ) : (
              <div className="account-entry">
                <BrandLogoMark className="brand-mark" />
                <h2>Đăng nhập vào tài khoản</h2>
                <div className="account-entry-actions">
                  <Button onClick={() => go('login')}>Đăng nhập</Button>
                  <Button variant="secondary" onClick={() => go('register')}>
                    Tạo tài khoản
                  </Button>
                </div>
              </div>
            )}
          </Panel>
        </div>
      </div>
    );
  }
  const demoStateLabels = {
    entry: 'Chưa đăng nhập',
    PENDING: 'Chờ kích hoạt',
    LOCKED: 'Đã khóa',
    INACTIVE: 'Ngừng hoạt động',
    unauthorized: 'Không có quyền',
    ready: 'Đã hoàn thiện hồ sơ',
  } as const;
  return (
    <div className="page account-page">
      <PageHeading
        eyebrow="TÀI KHOẢN"
        title="Đăng nhập & hồ sơ"
        description="Bản xem thử; thông tin và thay đổi tại đây chưa được lưu trên hệ thống."
      />
      <div className="feature-two-column">
        <Panel title="Truy cập Studio">
          <div className="account-entry">
            <BrandLogoMark className="brand-mark" />
            <h2>Rất vui được gặp bạn</h2>
            <p>
              Đăng nhập để theo dõi đơn thuê và hồ sơ. Đây là trạng thái mô phỏng, không tạo phiên
              đăng nhập thật.
            </p>
            <Button variant="secondary" onClick={() => setState('profile')}>
              Xem trạng thái hồ sơ mẫu
            </Button>
          </div>
          {state === 'profile' && (
            <div className="stack-form" ref={profileRef}>
              <Field
                label="Họ tên liên hệ"
                value={name}
                onChange={(e) => setName(e.target.value)}
                error={attempted && !name.trim() ? 'Nhập họ tên liên hệ.' : undefined}
              />
              <Field
                label="Số điện thoại"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                error={attempted && !isValidPhone(phone) ? 'Nhập số điện thoại hợp lệ.' : undefined}
              />
              <Button
                onClick={() => {
                  setAttempted(true);
                  if (!name.trim() || !isValidPhone(phone)) {
                    return;
                  }
                  setAttempted(false);
                  setState('ready');
                }}
              >
                Hoàn thiện hồ sơ mẫu
              </Button>
            </div>
          )}
          {state === 'ready' && (
            <div ref={successRef} tabIndex={-1}>
              <Feedback tone="success" title="Hồ sơ mẫu đã hoàn thiện">
                Tài khoản nhân viên chỉ hoạt động sau khi studio xác minh và cấp quyền theo chi
                nhánh.
              </Feedback>
            </div>
          )}
          {state === 'PENDING' && (
            <Feedback tone="warning" title="Chờ kích hoạt">
              Tài khoản nhân viên cần được quản trị xác minh và gán role tại chi nhánh.
            </Feedback>
          )}
          {(state === 'LOCKED' || state === 'INACTIVE') && (
            <Feedback
              tone="danger"
              title={state === 'LOCKED' ? 'Tài khoản đã khóa' : 'Tài khoản ngừng hoạt động'}
            >
              Liên hệ quản trị studio để được hỗ trợ.
            </Feedback>
          )}
          {state === 'unauthorized' && (
            <Feedback tone="danger" title="Không có quyền">
              Vai trò hiện tại không được truy cập khu vực này.
            </Feedback>
          )}
        </Panel>
        <Panel title="Xem thử quyền truy cập">
          <SelectField
            label="Vai trò hiệu lực mẫu"
            value={role}
            onChange={(e) => setRole(e.target.value as typeof role)}
          >
            <option value="CUSTOMER">Khách hàng</option>
            <option value="SALES_STAFF">Nhân viên bán hàng</option>
            <option value="INVENTORY_STAFF">Nhân viên kho</option>
            <option value="ADMIN">Quản trị chuỗi</option>
          </SelectField>
          <div className="variant-pills">
            {(['entry', 'PENDING', 'LOCKED', 'INACTIVE', 'unauthorized', 'ready'] as const).map(
              (value) => (
                <button
                  key={value}
                  className={state === value ? 'active' : ''}
                  onClick={() => setState(value)}
                  aria-pressed={state === value}
                >
                  {demoStateLabels[value]}
                </button>
              ),
            )}
          </div>
          <Button
            disabled={state !== 'ready' || scenario === 'permission'}
            onClick={() => {
              onRoleChange(role);
              go(
                role === 'CUSTOMER' ? 'myRentals' : role === 'ADMIN' ? 'adminCatalog' : 'dashboard',
              );
            }}
          >
            Mở khu vực xem thử
          </Button>
          <p className="muted small-note">
            Lựa chọn này chỉ dùng để xem thử giao diện. Quyền thật do studio cấp theo chi nhánh.
          </p>
        </Panel>
      </div>
    </div>
  );
}
