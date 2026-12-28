import {
  formatLocalDateTime,
  minimumRentalDateTime,
  minimumRentalReturnDateTime,
} from '../utils/date-format';
import { useEffect, useRef, useState } from 'react';
import type { Navigate } from '../App';
import { DataTable } from '../components/DataTable';
import {
  Button,
  DateTimeField,
  ConfirmDialog,
  DetailDialog,
  EmptyState,
  Feedback,
  Field,
  Icon,
  MoneyBreakdown,
  SelectField,
  StatusLabel,
  TextAreaField,
} from '../components/ui';
import { toDateTimeLocal } from '../utils/rental-period';
import { money, overdueDays, staffOrderStatus as orderStatus } from '../components/support';
import { useFixtureResource } from '../components/useFixtureResource';
import { branches, fixtureAdapter, fixtureCatalog } from '../fixtures/adapter';
import { studioAdapter } from '../fixtures/studio';
import type { DemoScenario, Order, OrderStatus } from '../fixtures/types';
import type { Unit } from '../fixtures/studio';
import {
  apiEnabled,
  hasAccessToken,
  prepareAndReadyOrder,
  listRentalAvailability,
  reallocateOrder as reallocateApiOrder,
  readyOrder as readyApiOrder,
  rejectOrder as rejectApiOrder,
  refreshAdvanceDeposit,
  reschedulePendingOrder,
} from '../api/client';
import { OrderCancelDialog } from './OrderCancelDialog';
import { OrderExtensionDialog } from './OrderExtensionDialog';
import { displayPhone } from '../utils/phone';
import { OrderHistory } from '../components/OrderHistory';

const loadOrders = (scenario: DemoScenario) => fixtureAdapter.listOrders(scenario);
const missedPickupStatuses: OrderStatus[] = [
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
];
const groupDefs: { label: string; statuses: OrderStatus[] }[] = [
  { label: 'Chờ xác nhận', statuses: ['PENDING_CONFIRMATION'] },
  { label: 'Chờ đặt cọc', statuses: ['PENDING_DEPOSIT'] },
  { label: 'Sắp giao', statuses: ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'] },
  { label: 'Không đến nhận', statuses: missedPickupStatuses },
  { label: 'Đang thuê', statuses: ['ACTIVE'] },
  { label: 'Quá hạn', statuses: ['ACTIVE'] },
  { label: 'Cần kiểm tra', statuses: ['RETURN_INSPECTION'] },
  { label: 'Khác', statuses: ['DRAFT', 'COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW'] },
];
type OrderSort =
  'upcoming' | 'pickup-asc' | 'pickup-desc' | 'return-asc' | 'return-desc' | 'code-asc';
const closedOrderStatuses = ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW'];
const orderPageSize = 15;
function orderTimestamp(value: string | undefined, fallback: string) {
  if (value) return new Date(value).getTime();
  const match = /(\d{2})\/(\d{2})\/(\d{4}).*?(\d{2}):(\d{2})/.exec(fallback);
  return match
    ? new Date(
        Number(match[3]),
        Number(match[2]) - 1,
        Number(match[1]),
        Number(match[4]),
        Number(match[5]),
      ).getTime()
    : Number.POSITIVE_INFINITY;
}
function compareOrders(left: Order, right: Order, sort: OrderSort, now = Date.now()) {
  if (sort === 'code-asc') return left.id.localeCompare(right.id, 'vi');
  if (sort === 'upcoming') {
    // Đơn còn việc lên trước; trong đó đơn có mốc (nhận hoặc trả) gần hiện tại nhất lên đầu.
    const leftClosed = closedOrderStatuses.includes(left.status);
    const rightClosed = closedOrderStatuses.includes(right.status);
    if (leftClosed !== rightClosed) return leftClosed ? 1 : -1;
    const nextMark = (order: Order) =>
      ['ACTIVE', 'RETURN_INSPECTION'].includes(order.status)
        ? orderTimestamp(order.apiPlannedDueAt, order.returnAt)
        : orderTimestamp(order.apiPlannedStartAt, order.pickup);
    return (
      Math.abs(nextMark(left) - now) - Math.abs(nextMark(right) - now) ||
      left.id.localeCompare(right.id, 'vi')
    );
  }
  const pickup = sort.startsWith('pickup');
  const leftTime = orderTimestamp(
    pickup ? left.apiPlannedStartAt : left.apiPlannedDueAt,
    pickup ? left.pickup : left.returnAt,
  );
  const rightTime = orderTimestamp(
    pickup ? right.apiPlannedStartAt : right.apiPlannedDueAt,
    pickup ? right.pickup : right.returnAt,
  );
  return (
    (sort.endsWith('asc') ? leftTime - rightTime : rightTime - leftTime) ||
    left.id.localeCompare(right.id, 'vi')
  );
}
function isOverdueRental(order: Order) {
  return (
    order.status === 'ACTIVE' && orderTimestamp(order.apiPlannedDueAt, order.returnAt) < Date.now()
  );
}
function hasMissedPickup(order: Order, now: number) {
  return (
    missedPickupStatuses.includes(order.status) &&
    orderTimestamp(order.apiPlannedStartAt, order.pickup) <= now
  );
}

export function OrdersPage({
  scenario,
  go,
  initialOrderId,
  initialFilter,
  initialBranch,
  canManage = true,
  canConfirm,
  canPrepare,
  canHandover,
  canReturn,
  canReadPayments = false,
  canReconcilePayments = false,
}: {
  scenario: DemoScenario;
  go: Navigate;
  initialOrderId?: string;
  initialFilter?: string;
  initialBranch: string;
  canManage?: boolean;
  canConfirm?: boolean;
  canPrepare?: boolean;
  canHandover?: boolean;
  canReturn?: boolean;
  canReadPayments?: boolean;
  canReconcilePayments?: boolean;
}) {
  const realApiMode = apiEnabled && hasAccessToken();
  const adminRoute = window.location.pathname.startsWith('/quan-tri/');
  const canConfirmAction = canConfirm ?? canManage;
  const canPrepareAction = canPrepare ?? canManage;
  const canHandoverAction = canHandover ?? canManage;
  const canReturnAction = canReturn ?? canManage;
  const [branch, setBranch] = useState(initialBranch);
  const [selectedId, setSelectedId] = useState(initialOrderId ?? '');
  const [group, setGroup] = useState(initialFilter ?? 'Tất cả');
  const [search, setSearch] = useState(
    () => new URLSearchParams(window.location.search).get('q') ?? '',
  );
  const [sort, setSort] = useState<OrderSort>(() => {
    const value = new URLSearchParams(window.location.search).get('sort');
    return [
      'upcoming',
      'pickup-asc',
      'pickup-desc',
      'return-asc',
      'return-desc',
      'code-asc',
    ].includes(value ?? '')
      ? (value as OrderSort)
      : 'upcoming';
  });
  const [page, setPage] = useState(() => {
    const value = new URLSearchParams(window.location.search).get('page');
    return value ? Math.max(1, Number(value) || 1) : initialOrderId ? 0 : 1;
  });
  const [detailOpen, setDetailOpen] = useState(!!initialOrderId);
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [unavailableUnits, setUnavailableUnits] = useState<string[]>([]);
  const [replacementOptions, setReplacementOptions] = useState<Record<string, Unit[]>>({});
  const [replacementSelection, setReplacementSelection] = useState<Record<string, string>>({});
  const [replacementBusy, setReplacementBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<
    'confirm' | 'reject' | 'cancel' | 'extend' | 'schedule' | null
  >(null);
  const [reason, setReason] = useState('');
  const [localConfirmed, setLocalConfirmed] = useState(false);
  const [localCancelled, setLocalCancelled] = useState(false);
  const [proposedDue, setProposedDue] = useState('');
  const [proposedStart, setProposedStart] = useState('');
  const [scheduleIssue, setScheduleIssue] = useState('');
  const [observedAt, setObservedAt] = useState(Date.now);
  const [proposedVariant, setProposedVariant] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [preparedCodes, setPreparedCodes] = useState<string[]>([]);
  const [accessoryCodes, setAccessoryCodes] = useState<string[]>([]);
  const { loading, data, error, retry } = useFixtureResource(scenario, loadOrders);
  const noticeRef = useRef<HTMLDivElement>(null);
  const unitSelectionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setObservedAt(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const syncDetailRoute = () => {
      const match = /^\/(?:quan-tri|van-hanh)\/don-thue\/([^/]+)\/?$/.exec(
        window.location.pathname,
      );
      if (match) {
        setSelectedId(decodeURIComponent(match[1]));
        setDetailOpen(true);
      } else {
        setDetailOpen(false);
      }
    };
    window.addEventListener('popstate', syncDetailRoute);
    return () => window.removeEventListener('popstate', syncDetailRoute);
  }, []);
  useEffect(() => {
    if (!notice) return;
    noticeRef.current?.focus();
    noticeRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [notice]);
  const scoped = (data ?? []).filter((order) => order.branch === branch);
  const visible = scoped
    .filter(
      (order) =>
        (group === 'Tất cả' ||
          (group === 'Quá hạn'
            ? isOverdueRental(order)
            : group === 'Không đến nhận'
              ? hasMissedPickup(order, observedAt)
              : groupDefs
                  .find((entry) => entry.label === group)
                  ?.statuses.includes(order.status))) &&
        `${order.id} ${order.customer} ${order.phone} ${order.items.map((item) => item.unitCode).join(' ')}`
          .toLocaleLowerCase('vi')
          .includes(search.toLocaleLowerCase('vi')),
    )
    .sort((left, right) => compareOrders(left, right, sort, observedAt));
  const pageCount = Math.max(1, Math.ceil(visible.length / orderPageSize));
  const deepLinkIndex = initialOrderId
    ? visible.findIndex((entry) => entry.id === initialOrderId)
    : -1;
  const currentPage =
    page === 0 && deepLinkIndex >= 0
      ? Math.floor(deepLinkIndex / orderPageSize) + 1
      : Math.min(Math.max(page, 1), pageCount);
  const pageItems = visible.slice((currentPage - 1) * orderPageSize, currentPage * orderPageSize);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (search) params.set('q', search);
    else params.delete('q');
    if (group !== 'Tất cả') params.set('filter', group);
    else params.delete('filter');
    if (sort !== 'upcoming') params.set('sort', sort);
    else params.delete('sort');
    if (currentPage > 1) params.set('page', String(currentPage));
    else params.delete('page');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [search, group, sort, currentPage]);
  const rawOrder =
    pageItems.find((entry) => entry.id === selectedId) ??
    (initialOrderId && !search && group === 'Tất cả'
      ? scoped.find((entry) => entry.id === initialOrderId)
      : pageItems[0]);
  const order: Order | undefined =
    rawOrder && localCancelled && scenario === 'cancelled' && rawOrder.id === 'RT-1024'
      ? {
          ...rawOrder,
          status: 'CANCELLED',
          history: [...rawOrder.history, 'Phiên demo · Khách vừa hủy khi nhân viên đang duyệt'],
        }
      : !realApiMode &&
          rawOrder &&
          localConfirmed &&
          rawOrder.status === 'PENDING_CONFIRMATION' &&
          rawOrder.id === 'RT-1024'
        ? {
            ...rawOrder,
            status: 'CONFIRMED',
            items: rawOrder.items.map((item, index) => ({
              ...item,
              unitCode: selectedUnits[index],
              unitStatus: 'Sẵn sàng',
            })),
            history: [...rawOrder.history, 'Phiên demo · Đã chọn bộ và xem trước xác nhận'],
          }
        : rawOrder;
  const firstItem = order?.items[0];
  const relatedCostume = fixtureCatalog.find((item) => item.name === firstItem?.costume);
  const variantChoices =
    relatedCostume?.sizes.map((size) => `${size} / ${relatedCostume.colors[0]}`) ?? [];
  const currentDue = order?.returnAt.match(/(\d{2})\/(\d{2})\/(\d{4})\s*·\s*(\d{2}):(\d{2})/);
  const dueValue = order?.apiPlannedDueAt
    ? toDateTimeLocal(order.apiPlannedDueAt)
    : currentDue
      ? `${currentDue[3]}-${currentDue[2]}-${currentDue[1]}T${currentDue[4]}:${currentDue[5]}`
      : '';
  // An overdue order must move to a time that is still ahead, not just past the old due date.
  const nowValue = toDateTimeLocal(new Date(observedAt).toISOString());
  const earliestDue = dueValue && dueValue < nowValue && realApiMode ? nowValue : dueValue;
  const extensionValid = !!proposedDue && !!earliestDue && proposedDue > earliestDue;
  const variantValid = !!proposedVariant && proposedVariant !== firstItem?.variant;
  const assignedCodes =
    order?.items.map((item) => item.unitCode).filter((code): code is string => !!code) ?? [];
  const preparationComplete =
    !!order &&
    assignedCodes.length === order.items.length &&
    assignedCodes.every((code) => preparedCodes.includes(code) && accessoryCodes.includes(code));
  const closeOrderDetail = () => {
    setDetailOpen(false);
    window.history.replaceState(
      null,
      '',
      `${adminRoute ? '/quan-tri' : '/van-hanh'}/don-thue${window.location.search}`,
    );
  };
  const chooseOrder = (id: string) => {
    setSelectedId(id);
    setDetailOpen(true);
    setSelectedUnits([]);
    setReplacementOptions({});
    setReplacementSelection({});
    setReplacementBusy('');
    setNotice('');
    setLocalConfirmed(false);
    setLocalCancelled(false);
    setProposedDue('');
    setProposedVariant('');
    setChangeNote('');
    setPreparedCodes([]);
    setAccessoryCodes([]);
    window.history.pushState(
      null,
      '',
      `${adminRoute ? '/quan-tri' : '/van-hanh'}/don-thue/${encodeURIComponent(id)}${window.location.search}`,
    );
  };
  const changePage = (nextPage: number) => {
    const next = Math.max(1, Math.min(nextPage, pageCount));
    setPage(next);
    setSelectedId(visible[(next - 1) * orderPageSize]?.id ?? '');
    setDetailOpen(false);
    window.history.pushState(
      null,
      '',
      `${adminRoute ? '/quan-tri' : '/van-hanh'}/don-thue${window.location.search}`,
    );
  };
  const toggleUnit = (code: string) => {
    if (selectedUnits.includes(code)) {
      setSelectedUnits((current) => current.filter((entry) => entry !== code));
      return;
    }
    if (realApiMode && order) {
      const unit = order.eligibleUnits.find((candidate) => candidate.code === code);
      const required = order.items.filter(
        (item) => item.apiVariantId === unit?.apiVariantId,
      ).length;
      const alreadySelected = selectedUnits.filter(
        (selectedCode) =>
          order.eligibleUnits.find((candidate) => candidate.code === selectedCode)?.apiVariantId ===
          unit?.apiVariantId,
      ).length;
      if (!unit?.apiVariantId || required === 0 || alreadySelected >= required) {
        setNotice('Chọn đúng số bộ theo từng biến thể của đơn.');
        return;
      }
    }
    setSelectedUnits((current) => [...current, code]);
  };
  const requiredVariantCounts = new Map<string, number>();
  order?.items.forEach((item) => {
    if (item.apiVariantId)
      requiredVariantCounts.set(
        item.apiVariantId,
        (requiredVariantCounts.get(item.apiVariantId) ?? 0) + 1,
      );
  });
  const selectedVariantCounts = new Map<string, number>();
  selectedUnits.forEach((code) => {
    const variantId = order?.eligibleUnits.find((unit) => unit.code === code)?.apiVariantId;
    if (variantId)
      selectedVariantCounts.set(variantId, (selectedVariantCounts.get(variantId) ?? 0) + 1);
  });
  const canSelectForRequiredVariant = (unit: Order['eligibleUnits'][number]) =>
    !realApiMode ||
    (!!unit.apiVariantId &&
      (selectedVariantCounts.get(unit.apiVariantId) ?? 0) <
        (requiredVariantCounts.get(unit.apiVariantId) ?? 0));
  const selectionMatchesOrder =
    !!order &&
    selectedUnits.length === order.items.length &&
    (!realApiMode ||
      (order.items.every((item) => !!item.apiVariantId) &&
        [...requiredVariantCounts].every(
          ([variantId, count]) => selectedVariantCounts.get(variantId) === count,
        )));
  const apiVariantSummary = order
    ? Array.from(
        order.items
          .reduce((summary, item) => {
            const key = item.apiVariantId ?? `missing:${item.id}`;
            const current = summary.get(key);
            summary.set(key, {
              label: `${item.costume} · ${item.variant || 'Chưa xác định biến thể'}`,
              count: (current?.count ?? 0) + 1,
            });
            return summary;
          }, new Map<string, { label: string; count: number }>())
          .values(),
        (entry) => `${entry.label} × ${entry.count}`,
      ).join(' · ')
    : '';
  const confirm = async () => {
    if (!order) return;
    setBusy(true);
    setNotice('');
    try {
      await fixtureAdapter.confirmOrder(order.id, order.version, selectedUnits, scenario);
      studioAdapter.reflectConfirmation(order.id, selectedUnits);
      setLocalConfirmed(true);
      if (apiEnabled && hasAccessToken()) retry();
      setDialog(null);
      setNotice(
        apiEnabled && hasAccessToken()
          ? 'Đã xác nhận đơn và gán bộ.'
          : 'Đã xem trước xác nhận và gán bộ trong phiên demo. Dữ liệu không được lưu lên máy chủ.',
      );
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Chưa lưu được thay đổi.';
      setNotice(message);
      if (scenario === 'conflict') {
        setUnavailableUnits((current) => [...current, 'BC-001']);
        setSelectedUnits((current) => current.filter((code) => code !== 'BC-001'));
      }
      if (scenario === 'cancelled') setLocalCancelled(true);
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };
  const decideOrder = async () => {
    if (!reason.trim()) {
      setNotice('Cần nhập lý do trước khi từ chối hoặc hủy.');
      setDialog(null);
      return;
    }
    if (!order || (dialog !== 'reject' && dialog !== 'cancel')) return;
    setBusy(true);
    try {
      if (realApiMode) {
        await rejectApiOrder(order.id, order.version, reason.trim());
      } else {
        await studioAdapter.decideOrder(
          order.id,
          dialog === 'reject' ? 'REJECTED' : 'CANCELLED',
          reason.trim(),
          scenario,
        );
      }
      setNotice(
        realApiMode
          ? `Đã ${dialog === 'reject' ? 'từ chối' : 'hủy'} đơn.`
          : `Đã ${dialog === 'reject' ? 'từ chối' : 'hủy'} đơn trong fixture; lý do hiển thị cho khách.`,
      );
      setDialog(null);
      retry();
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : 'Không cập nhật được đơn.');
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };
  const scheduleValid =
    Date.parse(proposedStart) > observedAt && Date.parse(proposedDue) > Date.parse(proposedStart);
  const updateSchedule = async () => {
    if (!order || !scheduleValid || busy) return;
    setBusy(true);
    setScheduleIssue('');
    try {
      await reschedulePendingOrder(order.id, order.version, proposedStart, proposedDue);
      setSelectedUnits([]);
      setDialog(null);
      setNotice('Đã cập nhật lịch và báo giá. Kiểm tra số tiền và chọn lại bộ trước khi xác nhận.');
      retry();
    } catch (error) {
      setScheduleIssue(error instanceof Error ? error.message : 'Chưa cập nhật được lịch thuê.');
    } finally {
      setBusy(false);
    }
  };
  const reconcileDeposit = async () => {
    if (!order || busy) return;
    setBusy(true);
    try {
      const updated = await refreshAdvanceDeposit(order.id);
      setNotice(
        updated.advanceDepositIssue ??
          (updated.status === 'CONFIRMED'
            ? 'Đã nhận đủ cọc và xác nhận đơn.'
            : updated.status === 'CANCELLED'
              ? 'Đã đóng phiên cọc và trả bộ về kho.'
              : 'Chưa ghi nhận đủ tiền cọc.'),
      );
      retry();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Chưa kiểm tra được giao dịch cọc.');
    } finally {
      setBusy(false);
    }
  };
  const loadReplacementOptions = async (item: Order['items'][number]) => {
    if (!order || !item.apiVariantId || !order.apiPlannedStartAt || !order.apiPlannedDueAt) {
      setNotice('Chưa tải đủ lịch và biến thể của đơn để tìm bộ thay thế.');
      return;
    }
    setReplacementBusy(item.id);
    setNotice('');
    try {
      const options = await listRentalAvailability(
        item.apiVariantId,
        order.branch,
        order.apiPlannedStartAt,
        order.apiPlannedDueAt,
      );
      setReplacementOptions((current) => ({ ...current, [item.id]: options }));
      setReplacementSelection((current) => ({
        ...current,
        [item.id]: current[item.id] ?? options[0]?.barcode ?? '',
      }));
      if (!options.length)
        setNotice(
          'Không còn bộ Sẵn sàng phù hợp trong khoảng thuê này. Hãy đề xuất lịch khác hoặc xử lý đơn theo chính sách đã duyệt.',
        );
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : 'Không tải được bộ thay thế.');
    } finally {
      setReplacementBusy('');
    }
  };
  const reallocateReadyItem = async (item: Order['items'][number]) => {
    if (!order || !realApiMode) return;
    const candidate = replacementOptions[item.id]?.find(
      (unit) => unit.barcode === replacementSelection[item.id],
    );
    if (!candidate?.apiId) {
      setNotice('Chọn một bộ Sẵn sàng phù hợp trước khi phân công.');
      return;
    }
    setReplacementBusy(item.id);
    setNotice('');
    try {
      await reallocateApiOrder(
        order.id,
        order.version,
        item.id,
        candidate.apiId,
        'Thay bộ dự phòng trước khi bàn giao',
      );
      setNotice(
        `Đã gán ${candidate.barcode} cho ${item.costume}. Quét lại barcode mới trước khi giao.`,
      );
      setReplacementOptions({});
      setReplacementSelection({});
      retry();
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : 'Chưa phân công được bộ thay thế.');
    } finally {
      setReplacementBusy('');
    }
  };
  const markPrepared = async () => {
    if (!order || !preparationComplete || busy) return;
    setBusy(true);
    setNotice('');
    try {
      if (apiEnabled && hasAccessToken()) {
        if (order.status === 'CONFIRMED') await prepareAndReadyOrder(order.id, order.version);
        else await readyApiOrder(order.id, order.version);
      } else await studioAdapter.markReadyForPickup(order.id, scenario);
      setNotice(
        apiEnabled && hasAccessToken()
          ? 'Đã chuyển đơn sang Sẵn sàng giao. Tiền thuê và cọc sẽ thu khi khách đến nhận.'
          : 'Đã kiểm đủ bộ và phụ kiện trong fixture; đơn sẵn sàng giao. Tiền thuê và cọc vẫn chưa thu.',
      );
      retry();
    } catch (caught) {
      setNotice(
        caught instanceof Error ? caught.message : 'Chưa chuyển được đơn sang sẵn sàng giao.',
      );
    } finally {
      setBusy(false);
    }
  };
  // Hộp chi tiết che cả trang, nên thông báo phải nằm trong hộp khi hộp đang mở.
  const orderDetailShown = detailOpen && !!order;
  const noticeView = notice && (
    <div ref={noticeRef} tabIndex={-1} className="notice-focus-target">
      <Feedback
        tone={notice.startsWith('Đã ') ? 'success' : 'warning'}
        title={
          notice.startsWith('Đã ')
            ? apiEnabled && hasAccessToken()
              ? 'Đã lưu'
              : 'Thao tác fixture hoàn tất'
            : 'Cần kiểm tra lại'
        }
        action={
          notice.includes('Đơn đã thay đổi') ? (
            <Button variant="secondary" onClick={retry}>
              Làm mới đơn
            </Button>
          ) : notice.includes('vừa hết khả dụng') ? (
            <Button
              variant="secondary"
              onClick={() => {
                unitSelectionRef.current?.focus();
                unitSelectionRef.current?.scrollIntoView({
                  block: 'start',
                  behavior: 'instant',
                });
              }}
            >
              Xem bộ còn trống
            </Button>
          ) : undefined
        }
      >
        {notice}
      </Feedback>
    </div>
  );
  return (
    <div className="page staff-page orders-page">
      <div className="staff-page-heading">
        <div>
          <h1>Đơn thuê</h1>
        </div>
        <StatusLabel
          text={
            loading
              ? 'Đang tải đơn'
              : branch
                ? `${scoped.length} đơn tại ${branch}`
                : `${scoped.length} đơn`
          }
          tone="neutral"
        />
      </div>
      <div className={`staff-toolbar orders-toolbar ${realApiMode ? '' : 'with-branch'}`}>
        {!realApiMode && (
          <SelectField
            label="Chi nhánh"
            value={branch}
            onChange={(event) => {
              setBranch(event.target.value);
              setSelectedUnits([]);
            }}
          >
            {branches.map((entry) => (
              <option key={entry}>{entry}</option>
            ))}
          </SelectField>
        )}
        <Field
          label="Tìm mã đơn, khách hoặc barcode"
          placeholder="Nhập mã đơn, tên khách hoặc barcode"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
        <SelectField
          label="Nhóm trạng thái"
          value={group}
          onChange={(event) => {
            setGroup(event.target.value);
            setPage(1);
          }}
        >
          <option>Tất cả</option>
          {groupDefs.map((entry) => (
            <option key={entry.label}>{entry.label}</option>
          ))}
        </SelectField>
        <SelectField
          label="Sắp xếp"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as OrderSort);
            setPage(1);
          }}
        >
          <option value="upcoming">Việc gần nhất</option>
          <option value="pickup-asc">Nhận sớm nhất</option>
          <option value="pickup-desc">Nhận muộn nhất</option>
          <option value="return-asc">Trả sớm nhất</option>
          <option value="return-desc">Trả muộn nhất</option>
          <option value="code-asc">Mã đơn A–Z</option>
        </SelectField>
      </div>
      {!orderDetailShown && noticeView}
      {!loading &&
        !error &&
        initialOrderId &&
        data &&
        !data.some((entry) => entry.id === initialOrderId) && (
          <Feedback tone="warning" title={`Không tìm thấy đơn ${initialOrderId}`}>
            Mã đơn không tồn tại hoặc thuộc chi nhánh bạn chưa được phân công. Kiểm tra lại mã, hoặc
            tìm trong danh sách bên dưới.
          </Feedback>
        )}
      {scenario === 'permission' && (
        <Feedback tone="danger" title="Bạn không còn quyền xử lý đơn tại chi nhánh này">
          Không gửi thao tác cũ. Hãy chuyển chi nhánh có quyền hoặc về bảng việc.
        </Feedback>
      )}
      {error && (
        <Feedback
          tone="danger"
          title="Không tải được danh sách đơn"
          action={
            <Button variant="secondary" onClick={retry}>
              Thử lại
            </Button>
          }
        >
          {error}
        </Feedback>
      )}
      {loading && (
        <div className="workspace-skeleton">
          <div className="shimmer" />
          <div className="shimmer" />
          <div className="shimmer" />
        </div>
      )}
      {!loading && !error && scoped.length === 0 && (
        <EmptyState
          title="Chưa có đơn tại chi nhánh này"
          action={
            <Button variant="secondary" onClick={() => go(adminRoute ? 'reports' : 'dashboard')}>
              Về bảng việc
            </Button>
          }
        />
      )}
      {!loading && !error && scoped.length > 0 && (
        <div className="orders-workspace">
          <section className="order-list" aria-label="Danh sách đơn">
            <div className="order-list-head">
              <h2>{group === 'Tất cả' ? 'Tất cả đơn' : group}</h2>
              <span>
                {visible.length} đơn · trang {currentPage}/{pageCount}
              </span>
            </div>
            {visible.length === 0 ? (
              <EmptyState title="Không có đơn phù hợp bộ lọc">
                <Button
                  variant="quiet"
                  onClick={() => {
                    setGroup('Tất cả');
                    setSearch('');
                    setPage(1);
                  }}
                >
                  Xóa bộ lọc
                </Button>
              </EmptyState>
            ) : (
              <>
                <div className="order-mobile-list" aria-label="Danh sách đơn thuê">
                  {pageItems.map((entry) => (
                    <article
                      className={`order-mobile-card ${detailOpen && order?.id === entry.id ? 'selected' : ''}`}
                      key={entry.id}
                    >
                      <div className="order-mobile-card__head">
                        <strong>{entry.id}</strong>
                        <StatusLabel
                          text={isOverdueRental(entry) ? 'Quá hạn' : orderStatus[entry.status].text}
                          tone={isOverdueRental(entry) ? 'warning' : orderStatus[entry.status].tone}
                        />
                      </div>
                      <div className="order-mobile-card__customer">
                        <strong>{entry.customer}</strong>
                        <small>{displayPhone(entry.phone)}</small>
                      </div>
                      <dl className="order-mobile-card__facts">
                        <div>
                          <dt>Chi nhánh</dt>
                          <dd>{entry.branch}</dd>
                        </div>
                        <div>
                          <dt>Số bộ</dt>
                          <dd>{entry.items.length}</dd>
                        </div>
                        <div>
                          <dt>Nhận đồ</dt>
                          <dd>{entry.pickup}</dd>
                        </div>
                        <div>
                          <dt>Trả đồ</dt>
                          <dd>{entry.returnAt}</dd>
                        </div>
                      </dl>
                      <Button
                        variant="secondary"
                        className="order-detail-action"
                        aria-label={`Chi tiết đơn ${entry.id}`}
                        onClick={() => chooseOrder(entry.id)}
                      >
                        Chi tiết đơn
                      </Button>
                    </article>
                  ))}
                </div>
                <p className="table-scroll-hint">Trên điện thoại, vuốt ngang để xem đủ cột.</p>
                <div
                  className="order-table-scroll"
                  role="region"
                  aria-label="Bảng đơn thuê, kéo ngang để xem thêm cột"
                  tabIndex={0}
                >
                  <table className="order-table">
                    <thead>
                      <tr>
                        <th scope="col">Mã đơn</th>
                        <th scope="col">Khách hàng</th>
                        <th scope="col">Số bộ</th>
                        <th scope="col">Nhận đồ</th>
                        <th scope="col">Trả đồ</th>
                        <th scope="col">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageItems.map((entry) => (
                        <tr
                          key={entry.id}
                          className={`row-clickable ${detailOpen && order?.id === entry.id ? 'selected' : ''}`}
                          onClick={() => chooseOrder(entry.id)}
                        >
                          <td>
                            <button
                              type="button"
                              className="row-open"
                              aria-label={`Chi tiết đơn ${entry.id}`}
                            >
                              {entry.id}
                            </button>
                          </td>
                          <td className="order-customer-cell">
                            <strong>{entry.customer}</strong>
                            <small>{displayPhone(entry.phone)}</small>
                          </td>
                          <td>{entry.items.length} bộ</td>
                          <td>{entry.pickup}</td>
                          <td>{entry.returnAt}</td>
                          <td>
                            <StatusLabel
                              text={
                                isOverdueRental(entry) ? 'Quá hạn' : orderStatus[entry.status].text
                              }
                              tone={
                                isOverdueRental(entry) ? 'warning' : orderStatus[entry.status].tone
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {pageCount > 1 && (
                  <nav className="order-pagination" aria-label="Trang danh sách đơn">
                    <span>
                      {(currentPage - 1) * orderPageSize + 1}–
                      {Math.min(currentPage * orderPageSize, visible.length)} / {visible.length}
                    </span>
                    <div>
                      <Button
                        variant="secondary"
                        disabled={currentPage === 1}
                        onClick={() => changePage(currentPage - 1)}
                      >
                        Trước
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={currentPage === pageCount}
                        onClick={() => changePage(currentPage + 1)}
                      >
                        Tiếp
                      </Button>
                    </div>
                  </nav>
                )}
              </>
            )}
          </section>
          {detailOpen && order && (
            <DetailDialog
              title={`Chi tiết đơn ${order.id}`}
              closeLabel={`Đóng chi tiết đơn ${order.id}`}
              onClose={closeOrderDetail}
              className="order-detail-dialog"
              titleExtra={
                <StatusLabel
                  text={
                    isOverdueRental(order)
                      ? `Đang thuê · Quá hạn ${overdueDays(orderTimestamp(order.apiPlannedDueAt, order.returnAt))} ngày`
                      : orderStatus[order.status].text
                  }
                  tone={isOverdueRental(order) ? 'warning' : orderStatus[order.status].tone}
                />
              }
            >
              {noticeView}
              <section className="order-detail" aria-label={`Chi tiết đơn ${order.id}`}>
                {canConfirmAction &&
                  order.status === 'PENDING_CONFIRMATION' &&
                  !order.pickupExpired && (
                    <a className="text-link" href="#unit-selection">
                      Chọn bộ và xác nhận ↓
                    </a>
                  )}
                {order.note.trim() && (
                  <Feedback tone="info" title="Ghi chú của khách">
                    {order.note}
                  </Feedback>
                )}
                <div className="detail-section">
                  <h3>Khách và lịch thuê</h3>
                  <dl className="detail-grid">
                    <div>
                      <dt>Người thuê</dt>
                      <dd>{order.customer}</dd>
                    </div>
                    <div>
                      <dt>Liên hệ</dt>
                      <dd>{displayPhone(order.phone)}</dd>
                    </div>
                    <div>
                      <dt>Chi nhánh</dt>
                      <dd>{order.branch}</dd>
                    </div>
                    <div>
                      <dt>Nhận đồ</dt>
                      <dd>{order.pickup}</dd>
                    </div>
                    <div>
                      <dt>Trả đồ</dt>
                      <dd>{order.returnAt}</dd>
                    </div>
                    <div>
                      <dt>Cách tính ngày</dt>
                      <dd>{order.dayPolicy}</dd>
                    </div>
                  </dl>
                </div>
                <div className="detail-section">
                  <h3>Trang phục và mã bộ</h3>
                  <div className="item-lines">
                    {order.items.map((item, index) => (
                      <div key={item.id} className="item-line">
                        <span className="item-index">{String(index + 1).padStart(2, '0')}</span>
                        <span>
                          <strong>{item.costume}</strong>
                          <small>{item.variant}</small>
                        </span>
                        <span className="unit-code">{item.unitCode ?? 'Chưa gán bộ'}</span>
                        {item.unitStatus && (
                          <StatusLabel
                            text={item.unitStatus}
                            tone={item.unitStatus === 'Đang ở khách' ? 'info' : 'success'}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                {realApiMode &&
                  canManage &&
                  ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(order.status) && (
                    <div className="detail-section unit-selection">
                      <h3>Đổi bộ dự phòng trước khi giao</h3>
                      <p>
                        Dùng khi bộ đã phân công chưa về, bị hỏng hoặc chưa Sẵn sàng. Bộ thay thế
                        phải cùng biến thể, chi nhánh và còn trống trong cả kỳ thuê.
                      </p>
                      {order.items.map((item) => {
                        const options = replacementOptions[item.id] ?? [];
                        return (
                          <div className="check-unit" key={item.id}>
                            <div className="check-unit-head">
                              <strong>
                                {item.costume} · {item.variant}
                              </strong>
                              <span>Hiện gán: {item.unitCode ?? 'Chưa có bộ'}</span>
                            </div>
                            {!options.length ? (
                              <Button
                                variant="secondary"
                                loading={replacementBusy === item.id}
                                disabled={!item.apiVariantId || replacementBusy !== ''}
                                onClick={() => void loadReplacementOptions(item)}
                              >
                                Tìm bộ Sẵn sàng phù hợp
                              </Button>
                            ) : (
                              <div className="feature-filters">
                                <SelectField
                                  label={`Bộ thay thế cho ${item.costume}`}
                                  value={replacementSelection[item.id] ?? ''}
                                  onChange={(event) =>
                                    setReplacementSelection((current) => ({
                                      ...current,
                                      [item.id]: event.target.value,
                                    }))
                                  }
                                >
                                  <option value="">Chọn barcode</option>
                                  {options.map((unit) => (
                                    <option value={unit.barcode} key={unit.apiId}>
                                      {unit.barcode} · {unit.variant}
                                    </option>
                                  ))}
                                </SelectField>
                                <Button
                                  variant="secondary"
                                  loading={replacementBusy === item.id}
                                  disabled={
                                    !replacementSelection[item.id] || replacementBusy !== ''
                                  }
                                  onClick={() => void reallocateReadyItem(item)}
                                >
                                  Phân công bộ thay thế
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                <MoneyBreakdown
                  lines={order.money}
                  footer={
                    <p className="money-note">
                      {order.discountVnd
                        ? `Tiền thuê đã trừ ưu đãi${order.promotionCode ? ` ${order.promotionCode}` : ''} ${money(order.discountVnd)}. `
                        : ''}
                      {order.feeNote ? `${order.feeNote} ` : ''}
                      {realApiMode
                        ? ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW'].includes(order.status)
                          ? 'Đơn đã đóng; đây là số tiền cuối cùng của đơn.'
                          : 'Thu và hoàn tiền ở màn Giao đồ hoặc Nhận trả của đơn này.'
                        : 'Số tiền theo dữ liệu demo; thao tác thu/hoàn không ghi lên máy chủ.'}
                    </p>
                  }
                />
                {order.status === 'PENDING_CONFIRMATION' && (
                  <div
                    className="detail-section unit-selection"
                    id="unit-selection"
                    ref={unitSelectionRef}
                    tabIndex={-1}
                  >
                    {hasMissedPickup(order, observedAt) || order.quoteExpired ? (
                      <Feedback
                        tone="warning"
                        title={
                          hasMissedPickup(order, observedAt)
                            ? 'Đã qua giờ nhận đồ'
                            : 'Báo giá đã hết hạn'
                        }
                        action={
                          realApiMode &&
                          canManage && (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                const missedPickup = hasMissedPickup(order, observedAt);
                                setProposedStart(
                                  missedPickup ? '' : toDateTimeLocal(order.apiPlannedStartAt),
                                );
                                setProposedDue(
                                  missedPickup ? '' : toDateTimeLocal(order.apiPlannedDueAt),
                                );
                                setScheduleIssue('');
                                setDialog('schedule');
                              }}
                            >
                              Cập nhật lịch và giá
                            </Button>
                          )
                        }
                      >
                        Chọn giờ nhận và trả trước khi xác nhận.
                      </Feedback>
                    ) : (
                      <>
                        <div className="section-row">
                          <div>
                            <h3>Chọn bộ khả dụng</h3>
                            <p>
                              {realApiMode
                                ? 'Chọn đủ số bộ theo từng size và màu.'
                                : `Chọn đúng ${order.items.length} mã khác nhau. Chỉ bộ READY và không vướng lịch trong dữ liệu demo mới chọn được.`}
                            </p>
                            {realApiMode && <p className="small-note">Cần: {apiVariantSummary}</p>}
                          </div>
                          <span className="selection-count">
                            {selectedUnits.length}/{order.items.length}
                          </span>
                        </div>
                        {order.availabilityError && (
                          <Feedback
                            tone="danger"
                            title="Không tải được bộ khả dụng"
                            action={
                              <Button variant="secondary" onClick={retry}>
                                Thử lại
                              </Button>
                            }
                          >
                            {order.availabilityError}
                          </Feedback>
                        )}
                        <DataTable
                          filterDisplay={(value) =>
                            value === 'READY'
                              ? 'Sẵn sàng'
                              : value === 'CLEANING'
                                ? 'Đang vệ sinh'
                                : 'Đang sửa chữa'
                          }
                          filterKey={(unit) => unit.status}
                          filterLabel="Trạng thái bộ"
                          searchKey={(unit) => `${unit.code} ${unit.variant}`}
                          searchLabel="Tìm barcode hoặc biến thể"
                          searchPlaceholder="Nhập barcode hoặc size/màu"
                          rows={order.eligibleUnits.map((unit) => ({ ...unit, id: unit.code }))}
                          columns={[
                            {
                              key: 'choose',
                              title: 'Chọn',
                              render: (unit) => (
                                <input
                                  type="checkbox"
                                  aria-label={`Chọn bộ ${unit.code}`}
                                  checked={selectedUnits.includes(unit.code)}
                                  disabled={
                                    !canConfirmAction ||
                                    unit.status !== 'READY' ||
                                    !unit.availableAtFixturePeriod ||
                                    unavailableUnits.includes(unit.code) ||
                                    (!selectedUnits.includes(unit.code) &&
                                      !canSelectForRequiredVariant(unit)) ||
                                    (selectedUnits.length >= order.items.length &&
                                      !selectedUnits.includes(unit.code))
                                  }
                                  onChange={() => toggleUnit(unit.code)}
                                  onClick={(event) => event.stopPropagation()}
                                />
                              ),
                            },
                            {
                              key: 'code',
                              title: 'Barcode',
                              render: (unit) => <strong>{unit.code}</strong>,
                              sortValue: (unit) => unit.code,
                            },
                            { key: 'variant', title: 'Biến thể', render: (unit) => unit.variant },
                            {
                              key: 'status',
                              title: 'Trạng thái / khả dụng',
                              render: (unit) => (
                                <StatusLabel
                                  text={
                                    unavailableUnits.includes(unit.code)
                                      ? 'Vừa hết khả dụng'
                                      : unit.status === 'READY' && unit.availableAtFixturePeriod
                                        ? 'Sẵn sàng · còn trống trong kỳ thuê'
                                        : unit.status === 'CLEANING'
                                          ? 'Đang vệ sinh'
                                          : 'Đang sửa chữa'
                                  }
                                  tone={
                                    unit.status === 'READY' &&
                                    unit.availableAtFixturePeriod &&
                                    !unavailableUnits.includes(unit.code)
                                      ? 'success'
                                      : 'warning'
                                  }
                                />
                              ),
                            },
                          ]}
                          emptyText={
                            order.availabilityError
                              ? 'Chưa tải được bộ để xác nhận đơn.'
                              : 'Không có bộ phù hợp trong kỳ thuê này.'
                          }
                        />
                        {unavailableUnits.length > 0 && (
                          <Button variant="secondary" className="refresh-units" onClick={retry}>
                            <Icon name="refresh" size={17} /> Tải lại bộ còn trống
                          </Button>
                        )}
                        {scenario === 'unitBlocked' && (
                          <Feedback tone="warning" title="Bộ đang vệ sinh hoặc sửa chữa">
                            BC-018 và BC-019 không thể gán. Chọn bộ READY khác hoặc một kỳ thuê
                            khác.
                          </Feedback>
                        )}
                      </>
                    )}
                    {(canManage || canConfirmAction) && (
                      <div className="detail-actions">
                        {canConfirmAction &&
                          !hasMissedPickup(order, observedAt) &&
                          !order.quoteExpired && (
                            <Button
                              onClick={() => setDialog('confirm')}
                              disabled={
                                !selectionMatchesOrder ||
                                scenario === 'permission' ||
                                !!order.availabilityError
                              }
                            >
                              Xác nhận và gán {order.items.length} bộ
                            </Button>
                          )}
                        {canManage && (
                          <>
                            <Button
                              variant="quiet"
                              disabled={scenario === 'permission'}
                              onClick={() => {
                                setReason('');
                                setDialog('reject');
                              }}
                            >
                              Từ chối
                            </Button>
                            <Button
                              variant="quiet"
                              disabled={scenario === 'permission'}
                              onClick={() => {
                                setReason('');
                                setDialog('cancel');
                              }}
                            >
                              Hủy đơn
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {realApiMode &&
                  order.status !== 'PENDING_CONFIRMATION' &&
                  hasMissedPickup(order, observedAt) && (
                    <Feedback tone="warning" title="Đã qua lịch nhận">
                      Liên hệ với khách để xác nhận họ còn đến nhận.
                    </Feedback>
                  )}
                {realApiMode &&
                  canManage &&
                  ['PENDING_DEPOSIT', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(
                    order.status,
                  ) && (
                    <div className="detail-actions">
                      {order.status === 'PENDING_DEPOSIT' && canReconcilePayments && (
                        <Button
                          variant="secondary"
                          loading={busy}
                          onClick={() => void reconcileDeposit()}
                        >
                          Kiểm tra giao dịch cọc
                        </Button>
                      )}
                      <Button variant="quiet" onClick={() => setDialog('cancel')}>
                        Hủy đơn
                      </Button>
                    </div>
                  )}
                {realApiMode &&
                  canReadPayments &&
                  ['CANCELLED', 'NO_SHOW'].includes(order.status) &&
                  order.apiPayments?.some((payment) => payment.status === 'SUCCEEDED') && (
                    <div className="detail-actions">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          go(adminRoute ? 'adminReturn' : 'return', { order: order.id })
                        }
                      >
                        Hoàn tiền
                      </Button>
                    </div>
                  )}
                {canHandoverAction && order.status === 'READY_FOR_PICKUP' && (
                  <div className="detail-actions">
                    <Button
                      onClick={() =>
                        go(adminRoute ? 'adminHandover' : 'handover', { order: order.id })
                      }
                    >
                      Mở luồng giao đồ <Icon name="arrow" size={18} />
                    </Button>
                  </div>
                )}
                {canPrepareAction && ['CONFIRMED', 'PREPARING'].includes(order.status) && (
                  <div className="detail-section order-preparation" id="order-preparation">
                    <h3>Chuẩn bị từng bộ để giao</h3>
                    <p>
                      Kiểm đúng barcode và phụ kiện thực tế. Chỉ sau khi hoàn tất, đơn mới chuyển
                      sang Sẵn sàng giao.
                    </p>
                    {order.items.map((item) => (
                      <div className="check-unit" key={item.id}>
                        <div className="check-unit-head">
                          <strong>
                            {item.costume} · {item.variant}
                          </strong>
                          <span>{item.unitCode ?? 'Chưa gán bộ'}</span>
                        </div>
                        <label className="check-row">
                          <input
                            type="checkbox"
                            aria-label={`Đã kiểm bộ sạch và đúng barcode ${item.unitCode ?? item.costume}`}
                            disabled={!item.unitCode || busy}
                            checked={!!item.unitCode && preparedCodes.includes(item.unitCode)}
                            onChange={(event) =>
                              setPreparedCodes((current) =>
                                event.target.checked
                                  ? [...current, item.unitCode!]
                                  : current.filter((code) => code !== item.unitCode),
                              )
                            }
                          />
                          <span>Đã kiểm bộ sạch và đúng barcode</span>
                        </label>
                        <label className="check-row">
                          <input
                            type="checkbox"
                            aria-label={`Đã đủ phụ kiện đi kèm ${item.unitCode ?? item.costume}`}
                            disabled={!item.unitCode || busy}
                            checked={!!item.unitCode && accessoryCodes.includes(item.unitCode)}
                            onChange={(event) =>
                              setAccessoryCodes((current) =>
                                event.target.checked
                                  ? [...current, item.unitCode!]
                                  : current.filter((code) => code !== item.unitCode),
                              )
                            }
                          />
                          <span>Đã đủ phụ kiện đi kèm</span>
                        </label>
                      </div>
                    ))}
                    <Button
                      disabled={!preparationComplete || busy || scenario === 'permission'}
                      loading={busy}
                      onClick={() => void markPrepared()}
                    >
                      Đánh dấu sẵn sàng giao
                    </Button>
                    <p className="section-help prepare-note">
                      Sau khi đánh dấu, khách thấy đơn ở trạng thái sẵn sàng nhận trong mục Đơn của
                      tôi.
                    </p>
                    {!preparationComplete && (
                      <p role="status">
                        Tick đủ hai mục cho mỗi bộ để tiếp tục. Bộ bẩn, hỏng hoặc thiếu đồ: đổi bộ
                        khác ở mục Đổi bộ dự phòng.
                      </p>
                    )}
                  </div>
                )}
                {canReturnAction &&
                  (order.status === 'ACTIVE' || order.status === 'RETURN_INSPECTION') && (
                    <div className="detail-actions">
                      <Button
                        onClick={() =>
                          go(adminRoute ? 'adminReturn' : 'return', { order: order.id })
                        }
                      >
                        Mở luồng nhận trả <Icon name="arrow" size={18} />
                      </Button>
                    </div>
                  )}
                {canManage && order.status === 'ACTIVE' && (
                  <div className="detail-section order-change-panel" id="order-change">
                    <h3>Yêu cầu gia hạn</h3>
                    <p>
                      Hạn hiện tại: <strong>{order.returnAt}</strong>
                      {isOverdueRental(order) && (
                        <>
                          {' '}
                          <StatusLabel text="Quá hạn" tone="warning" />
                        </>
                      )}
                    </p>
                    <p className="field-hint">
                      Đơn và bộ đang ở khách được giữ nguyên trong lúc kiểm tra yêu cầu.
                    </p>
                    <DateTimeField
                      label="Hạn trả khách muốn đổi sang"
                      value={proposedDue}
                      min={earliestDue || undefined}
                      onChange={setProposedDue}
                    />
                    <TextAreaField
                      label="Lý do khách yêu cầu gia hạn"
                      required
                      rows={2}
                      value={changeNote}
                      onChange={(event) => setChangeNote(event.target.value)}
                    />
                    {proposedDue && !extensionValid && (
                      <Feedback
                        tone="warning"
                        title={
                          earliestDue === dueValue
                            ? 'Chọn hạn mới sau hạn hiện tại'
                            : 'Chọn hạn mới sau thời điểm hiện tại'
                        }
                      >
                        Hạn trả của đơn chưa thay đổi. Kiểm tra lại ngày giờ khách yêu cầu.
                      </Feedback>
                    )}
                    {extensionValid && !realApiMode && (
                      <Feedback tone="info" title="Cần kiểm tra trước khi gia hạn">
                        Yêu cầu đến {formatLocalDateTime(proposedDue)} đang là bản nháp trong phiên
                        demo, hạn trả chưa thay đổi.
                      </Feedback>
                    )}
                    {realApiMode && (!proposedDue || !changeNote.trim()) && (
                      <p className="field-hint">Chọn hạn mới và nhập lý do để xem phí.</p>
                    )}
                    {realApiMode && (
                      <Button
                        disabled={!extensionValid || !changeNote.trim() || busy}
                        loading={busy}
                        onClick={() => setDialog('extend')}
                      >
                        Xem phí gia hạn
                      </Button>
                    )}
                  </div>
                )}
                {canManage &&
                  ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(order.status) && (
                    <div className="detail-section order-change-panel" id="order-change">
                      <h3>Khách muốn đổi size trước khi nhận</h3>
                      <p>
                        Biến thể đang giữ: <strong>{firstItem?.variant}</strong>. Mã bộ hiện tại chỉ
                        được thay sau khi kiểm tra lịch và báo giá lại.
                      </p>
                      {realApiMode ? (
                        <Feedback tone="neutral" title="Chưa hỗ trợ đổi size cho đơn đã gán bộ">
                          Để đổi size, hủy đơn này (không mất phí nếu chưa thu tiền) rồi tạo đơn mới
                          với size khách muốn, hoặc liên hệ quản lý chi nhánh. Đơn và bộ đang giữ
                          không thay đổi.
                        </Feedback>
                      ) : (
                        <>
                          <SelectField
                            label="Biến thể khách muốn đổi sang"
                            value={proposedVariant}
                            onChange={(event) => setProposedVariant(event.target.value)}
                          >
                            <option value="">Chọn biến thể cần kiểm tra</option>
                            {variantChoices
                              .filter((value) => value !== firstItem?.variant)
                              .map((value) => (
                                <option key={value}>{value}</option>
                              ))}
                          </SelectField>
                          {variantValid && (
                            <Feedback tone="info" title="Chưa đổi bộ hoặc giá của đơn">
                              Cần kiểm tra bộ đúng size tại {order.branch}, xung đột lịch và chênh
                              lệch giá/cọc trước khi xác nhận. Đây là lựa chọn xem trước, chưa được
                              lưu.
                            </Feedback>
                          )}
                        </>
                      )}
                    </div>
                  )}
                <div className="detail-section history">
                  <h3>Lịch sử đơn</h3>
                  <OrderHistory orderCode={order.id} fallback={order.history}>
                    {(items) =>
                      items.length ? (
                        <ol>
                          {items.map((entry, index) => (
                            <li key={`${index}-${entry}`}>{entry}</li>
                          ))}
                        </ol>
                      ) : (
                        <p className="muted">Chưa có hoạt động nào.</p>
                      )
                    }
                  </OrderHistory>
                </div>
              </section>
            </DetailDialog>
          )}
        </div>
      )}
      {dialog === 'confirm' && order && (
        <ConfirmDialog
          title={`Xác nhận ${order.id}`}
          confirmText={`Xác nhận và gán ${order.items.length} bộ`}
          onConfirm={() => {
            void confirm();
          }}
          onClose={() => setDialog(null)}
          loading={busy}
        >
          <p>
            Kiểm tra trước khi lưu: {order.items.length} bộ · {selectedUnits.join(', ')} · nhận{' '}
            {order.pickup}.
          </p>
          <p>
            Giá thuê và tiền cọc giữ nguyên như lúc khách đặt. Nếu bộ vừa bị đơn khác giữ, hệ thống
            sẽ báo ngay để bạn chọn bộ khác.
          </p>
        </ConfirmDialog>
      )}
      {dialog === 'cancel' && order && realApiMode && (
        <OrderCancelDialog
          key={order.id}
          orderCode={order.id}
          staff
          onClose={() => setDialog(null)}
          onCancelled={() => {
            setDialog(null);
            setNotice('Đã hủy đơn.');
            retry();
          }}
        />
      )}
      {(dialog === 'reject' || (dialog === 'cancel' && !realApiMode)) && (
        <ConfirmDialog
          title={dialog === 'reject' ? 'Từ chối yêu cầu' : 'Hủy đơn'}
          confirmText={realApiMode ? 'Từ chối đơn trên hệ thống' : 'Lưu xem trước trong phiên demo'}
          confirmDisabled={!reason.trim()}
          loading={busy}
          onConfirm={() => {
            void decideOrder();
          }}
          onClose={() => setDialog(null)}
          danger
        >
          <p>
            {realApiMode
              ? 'Đây là thao tác thật trên đơn thuê. Trạng thái sẽ đổi và bộ đã gán (nếu có) được giải phóng. ' +
                'Hành động này không tự hoàn tiền; hãy đối chiếu khoản đã thu theo luồng tài chính nếu cần.'
              : 'Thao tác chỉ thay đổi dữ liệu trong phiên demo trên màn hình này, chưa lưu lên máy chủ.'}
          </p>
          <TextAreaField
            label="Lý do bắt buộc"
            hint="Nút xác nhận chỉ bấm được sau khi nhập lý do."
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
          />
        </ConfirmDialog>
      )}
      {dialog === 'schedule' && order && realApiMode && (
        <ConfirmDialog
          title="Cập nhật lịch và báo giá"
          confirmText="Lưu lịch"
          confirmDisabled={!scheduleValid}
          onConfirm={() => void updateSchedule()}
          onClose={() => setDialog(null)}
          loading={busy}
        >
          <div className="two-fields">
            <DateTimeField
              label="Nhận đồ"
              value={proposedStart}
              min={minimumRentalDateTime(observedAt)}
              onChange={setProposedStart}
            />
            <DateTimeField
              label="Trả đồ"
              value={proposedDue}
              min={minimumRentalReturnDateTime(proposedStart, observedAt)}
              onChange={setProposedDue}
            />
          </div>
          {scheduleIssue && (
            <Feedback tone="danger" title="Chưa cập nhật được lịch">
              {scheduleIssue}
            </Feedback>
          )}
        </ConfirmDialog>
      )}
      {dialog === 'extend' && order && realApiMode && (
        <OrderExtensionDialog
          key={`${order.id}:${proposedDue}`}
          orderCode={order.id}
          newDueAt={proposedDue}
          reason={changeNote.trim()}
          onClose={() => setDialog(null)}
          onExtended={() => {
            setDialog(null);
            setProposedDue('');
            setChangeNote('');
            setNotice('Đã cập nhật hạn trả và phí gia hạn.');
            retry();
          }}
        />
      )}
    </div>
  );
}
