import { compareSizes, money } from '../components/support';
import { colorLabel, unitStatusLabels } from '../components/statusLabels';
import type { CartLine, CartSchedule, CartState } from '../cart/cartModel';
import type { CartApi } from '../cart/cartStore';
import type { BookingDraft, CatalogItem, Order, QueueTask, QuoteSnapshot } from '../fixtures/types';
import { bookingItems } from '../fixtures/types';
import type {
  ActiveUnit,
  Branch,
  Case,
  Customer,
  CustomerOrder,
  CostumeDetail,
  Employee,
  Permission,
  Policy,
  ReportRange,
  ReportSnapshot,
  Role,
  Transfer,
  TransferStatus,
  Unit,
  UnitBlock,
  Variant,
} from '../fixtures/studio';
import { formatCalendarDate, formatVietnamDateTime as formatDate } from '../utils/date-format';
import { caseHistoryText, interactionText } from '../utils/crm-labels';
import { collectionLine } from '../utils/money-lines';
import { toDateTimeLocal } from '../utils/rental-period';

function optionalText(value: string | null | undefined): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return value;
}

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
}
interface Page<T> {
  items: T[];
  pagination?: { page: number; pageSize: number; totalItems: number; totalPages: number };
}
interface ApiModel {
  id: string;
  name: string;
  shortDescription?: string | null;
  description?: string | null;
  material?: string | null;
  category?: { name?: string | null } | null;
  rentalCount?: number;
  reviewSummary?: { average: number; count: number };
  media?: { mediaUrl?: string | null; altText?: string | null }[];
}
type ApiAdminModel = ApiModel & {
  modelCode: string;
  categoryId: string;
  status?: string;
  category?: { id?: string; name?: string | null } | null;
};
interface ApiCategory {
  id: string;
  name: string;
  status?: string;
}
interface ApiVariant {
  id: string;
  modelId: string;
  variantCode: string;
  sizeCode: string;
  colorCode: string;
  dailyRentalPriceVnd: string | number | bigint;
  depositAmountVnd: string | number | bigint;
  replacementValueVnd?: string | number | bigint;
  status?: string;
  editionLabel?: string | null;
  fitNotes?: string | null;
  media?: { mediaUrl?: string | null; altText?: string | null }[];
  model?: ApiModel | null;
}
interface ApiBranch {
  id: string;
  name: string;
  branchCode?: string;
  status?: string;
  address?: string | null;
  phone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  timezone?: string;
}
interface ApiQuote {
  quoteExpiresAt: string;
  policy: {
    id?: string;
    versionCode?: string;
    billingDayMode?: string;
    quoteValidHours?: number;
    lateGraceMinutes?: number;
    lateFeePercentPerDay?: number | string;
    freeCancelBeforeHours?: number;
    lateCancelFeePercent?: number | string;
  };
  period: { billableDays: number; plannedStartAt: string; plannedDueAt: string };
  items: {
    variantId: string;
    quantity?: number;
    dailyRentalPriceVnd: string | number | bigint;
    depositAmountVnd: string | number | bigint;
    rentalAmountVnd: string | number | bigint;
    availableUnits: number;
  }[];
  promotion?: { id?: string; code?: string; discountVnd: string | number | bigint } | null;
  subtotalVnd: string | number | bigint;
  discountVnd: string | number | bigint;
  rentalAmountVnd: string | number | bigint;
  depositVnd: string | number | bigint;
  advanceDepositVnd?: string | number | bigint;
  totalDueVnd: string | number | bigint;
  available: boolean;
}
interface ApiOrder {
  id: string;
  orderCode: string;
  status: Order['status'];
  version: number;
  plannedStartAt: string;
  plannedDueAt: string;
  quoteExpiresAt?: string | null;
  advanceDepositVnd?: string | number | null;
  depositHoldUntil?: string | null;
  returnedAt?: string | null;
  customerNote?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  policyVersion?: { versionCode: string; billingDayMode: Policy['billingMode'] } | null;
  promotionDiscountVnd?: string | number | bigint;
  promotion?: { code?: string } | null;
  additionalRentalFeeVnd?: string | number | bigint;
  customer?: { user?: { displayName?: string; phone?: string | null } };
  pickupBranch?: { id?: string; name?: string };
  items?: {
    id: string;
    variantId?: string;
    allocationStatus?: string;
    returnConditionGrade?: string | null;
    isMissing?: boolean;
    variant?: { sizeCode?: string; colorCode?: string; model?: { name?: string } };
    unit?: { id?: string; unitCode?: string; operationalStatus?: string };
    unitDailyPriceVnd?: string | number | bigint;
    unitDepositVnd?: string | number | bigint;
    billableDays?: number;
    damageNotes?: string | null;
    damageFeeVnd?: string | number | bigint;
    missingFeeVnd?: string | number | bigint;
    accessories?: {
      id: string;
      modelAccessoryId?: string | null;
      accessoryName?: string;
      quantityOut: number;
      quantityReturned?: number | null;
    }[];
  }[];
  payments?: {
    purpose: string;
    amountVnd: string | number | bigint;
    status: string;
    method?: string;
    transactionReference?: string | null;
    checkoutUrl?: string | null;
    qrCode?: string | null;
    expiresAt?: string | null;
    refunds?: {
      amountVnd: string | number | bigint;
      status: string;
      createdAt?: string;
      updatedAt?: string;
      completedAt?: string | null;
    }[];
  }[];
  lateFeeVnd?: string | number | bigint;
  otherFeeVnd?: string | number | bigint;
  depositDeductionVnd?: string | number | bigint;
  returnNotes?: string | null;
  settlementNote?: string | null;
  events?: { occurredAt?: string; eventType?: string }[];
}
interface ApiUnit {
  id: string;
  unitCode: string;
  conditionGrade?: string;
}
interface AvailableOrderUnit extends ApiUnit {
  variantId: string;
  variantLabel: string;
}
interface ApiActiveRental {
  id: string;
  unit?: {
    unitCode?: string;
    variant?: {
      sizeCode?: string;
      colorCode?: string;
      model?: { name?: string };
    };
  } | null;
  order: {
    orderCode: string;
    contactName?: string | null;
    contactPhone?: string | null;
    plannedStartAt: string;
    plannedDueAt: string;
    pickupBranch?: { name?: string } | null;
    customer?: { user?: { displayName?: string; phone?: string | null } | null } | null;
  };
}
interface ApiInventoryUnit {
  id: string;
  unitCode: string;
  operationalStatus: Unit['status'];
  conditionGrade?: string;
  conditionNotes?: string | null;
  acquiredAt?: string | null;
  acquisitionCostVnd?: string | number | bigint | null;
  variant?: {
    id?: string;
    variantCode?: string;
    sizeCode?: string;
    colorCode?: string;
    model?: { name?: string };
  } | null;
  currentBranch?: { name?: string } | null;
  orderItems?: {
    allocationStatus?: string;
    order?: { orderCode?: string; plannedStartAt?: string; plannedDueAt?: string } | null;
  }[];
}
interface ApiUnitBlock {
  id: string;
  unitId: string;
  capacityWindowId?: string | null;
  blockType: UnitBlock['type'];
  status: UnitBlock['status'];
  blockedFrom: string;
  blockedUntil: string;
  reason: string;
  estimatedEffortMinutes?: number | null;
  costVnd?: string | number | bigint | null;
  notes?: string | null;
  updatedAt: string;
  unit?: { unitCode?: string };
}
interface ApiCapacityWindow {
  id: string;
  startsAt: string;
  endsAt: string;
  availableMinutes: number;
  notes?: string | null;
  updatedAt: string;
}
interface ApiAccessory {
  id: string;
  modelId: string;
  name: string;
  defaultQuantity: number;
  replacementValueVnd: string | number | bigint;
  isActive: boolean;
}
export interface CatalogAccessory {
  id: string;
  modelId: string;
  name: string;
  defaultQuantity: number;
  replacementValueVnd: number;
  isActive: boolean;
}
interface ApiCustomer {
  userId: string;
  customerCode: string;
  displayName: string;
  phone?: string | null;
  email?: string | null;
  preferredBranchId?: string | null;
}
interface ApiCrmCase {
  id: string;
  caseCode: string;
  customerUserId: string;
  branchId: string;
  orderId?: string | null;
  subject: string;
  description?: string | null;
  caseType?: string | null;
  priority: Case['priority'];
  status: Case['status'];
  ownerUserId?: string | null;
  dueAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  customer?: {
    customerCode?: string;
    user?: { id?: string; displayName?: string; phone?: string | null; email?: string | null };
  } | null;
  branch?: { id?: string; name?: string } | null;
  order?: { id?: string; orderCode?: string } | null;
  owner?: { user?: { id?: string; displayName?: string } | null } | null;
}
interface ApiCaseHistory {
  occurredAt?: string;
  eventType?: string;
  note?: string | null;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorUserId?: string | null;
}
interface ApiInteraction {
  occurredAt?: string;
  interactionType?: string;
  channel?: string;
  summary?: string;
  staff?: { user?: { displayName?: string | null } | null } | null;
}
interface ApiTransfer {
  id: string;
  transferCode: string;
  status: TransferStatus;
  version: number;
  requestNote?: string | null;
  endReason?: string | null;
  createdAt?: string;
  approvedAt?: string | null;
  shippedAt?: string | null;
  receivedAt?: string | null;
  endedAt?: string | null;
  fromBranch: { id: string; name: string };
  toBranch: { id: string; name: string };
  unitEvents?: {
    occurredAt: string;
    eventType: string;
    unit?: { unitCode?: string } | null;
    recorder?: { user?: { displayName?: string } | null } | null;
  }[];
  items: {
    unitId: string;
    conditionOut?: string | null;
    conditionIn?: string | null;
    unit?: { unitCode?: string } | null;
  }[];
}
interface ApiPolicy {
  id: string;
  versionCode: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  billingDayMode: Policy['billingMode'];
  minRentalDays: number;
  maxRentalDays?: number | null;
  quoteValidHours: number;
  freeCancelBeforeHours: number;
  noShowGraceMinutes?: number;
  lateCancelFeePercent?: number | string;
  refundSlaBusinessDays?: number | null;
  lateGraceMinutes?: number;
  lateFeePercentPerDay?: number | string;
  lateReturnBufferMinutes?: number;
  defaultCleaningBufferMinutes?: number;
  lateFeeFormulaVersion?: number;
  changeReason: string;
}
interface ApiPromotion {
  id: string;
  code: string;
  name: string;
  discountType: 'PERCENT' | 'FIXED_AMOUNT';
  discountValue: string | number | bigint;
  maxDiscountVnd?: string | number | bigint | null;
  minOrderAmountVnd: string | number | bigint;
  startAt: string;
  endAt: string;
  totalUsageLimit?: number | null;
  perCustomerLimit: number;
  isActive: boolean;
  createdAt?: string;
}
export interface PromotionRecord {
  id: string;
  code: string;
  name: string;
  discountType: 'PERCENT' | 'FIXED_AMOUNT';
  discountValue: number;
  maxDiscountVnd: number | null;
  minOrderAmountVnd: number;
  startAt: string;
  endAt: string;
  totalUsageLimit: number | null;
  perCustomerLimit: number;
  isActive: boolean;
  createdAt?: string;
}
export interface PromotionMutation {
  code: string;
  name: string;
  discountType: 'PERCENT' | 'FIXED_AMOUNT';
  discountValue: string;
  maxDiscountVnd: string | null;
  minOrderAmountVnd: string;
  startAt: string;
  endAt: string;
  totalUsageLimit: number | null;
  perCustomerLimit: number;
}
interface ApiOverviewReport {
  from: string;
  to: string;
  branchId?: string | null;
  ordersCreated: number;
  overdueOrders: number;
  rentalRevenueVnd: string | number | bigint;
  depositsHeldVnd: string | number | bigint;
  completedRefundVnd?: string | number | bigint;
  completedDepositRefundVnd?: string | number | bigint;
}
interface ApiRentalReport {
  totalOrders: number;
  overdueOrders: number;
}
interface ApiPaymentReport {
  byStatus: { status: string; count: number }[];
  byMethod: { method: string; count: number }[];
}
interface ApiRevenueReport {
  totalRevenueVnd: string | number | bigint;
  periods: {
    period: string;
    rentalVnd: string | number | bigint;
    extraVnd: string | number | bigint;
    totalVnd: string | number | bigint;
  }[];
}

export interface RentalEvidence {
  uploadKey: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  size: number;
  capturedAt?: string;
}

interface RefundBalance {
  refundedVnd: string;
  refundRemainingVnd: string;
  refundAvailableVnd?: string;
  refundInProgressVnd?: string;
}

export interface SettlementSnapshot {
  orderId: string;
  status: string;
  rental: { dueVnd: string; paidVnd: string; remainingVnd: string } & Partial<RefundBalance>;
  deposit: {
    dueVnd: string;
    paidVnd: string;
    remainingVnd?: string;
    deductionVnd: string;
  } & RefundBalance;
  extra: { dueVnd: string; paidVnd: string; remainingVnd: string };
  outstandingVnd: string;
  canPickup: boolean;
  canComplete: boolean;
  pendingPickupCollection?: boolean;
  onlineCheckouts?: OnlineCheckout[];
  pickupQrAvailable?: boolean;
  pickupCheckout?: PickupQrCheckout | null;
  advanceDepositIssue?: string | null;
}

/** Link payOS khách đã mở cho một khoản nhưng chưa có kết quả. */
export interface OnlineCheckout {
  id: string;
  purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA';
  amountVnd: string | number;
  expiresAt: string | null;
  issue: string | null;
}

export interface PickupQrCheckout {
  id: string;
  status: 'PENDING' | 'SUCCEEDED' | 'CANCELLED' | 'FAILED';
  providerStatus: string | null;
  amountVnd: string | number;
  qrCode: string | null;
  checkoutUrl: string | null;
  expiresAt: string | null;
  issue: string | null;
}

export interface ReturnSettlementOrderDetails {
  id: string;
  orderCode: string;
  status: string;
  version: number;
  inspectionStatus?: string | null;
  depositDeductionVnd: string | number | bigint;
  otherFeeVnd: string | number | bigint;
  settlementNote?: string | null;
  returnNotes?: string | null;
  items: {
    id: string;
    returnConditionGrade?: string | null;
    isMissing?: boolean;
    damageFeeVnd?: string | number | bigint;
    missingFeeVnd?: string | number | bigint;
    accessories: {
      id: string;
      accessoryName?: string;
      quantityOut: number;
      quantityReturned?: number | null;
      conditionIn?: string | null;
      damageFeeVnd?: string | number | bigint;
      missingFeeVnd?: string | number | bigint;
    }[];
  }[];
}

export type RefundConfirmation =
  { method: 'CASH' } | { method: 'BANK_TRANSFER'; transactionReference: string };

export interface OrderRefundRecord {
  id: string;
  paymentId: string;
  paymentPurpose?: string;
  amountVnd: string | number | bigint;
  status: string;
  reason?: string | null;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string | null;
  method?: RefundConfirmation['method'] | null;
  providerRefundId?: string | null;
}

export interface PaymentRecord {
  id: string;
  purpose: string;
  method: string;
  amountVnd: string | number;
  status: string;
  transactionReference?: string | null;
  checkoutUrl?: string | null;
  qrCode?: string | null;
  expiresAt?: string | null;
}

export interface PaymentCheckout {
  payment: PaymentRecord;
  checkoutUrl: string | null;
  qrCode: string | null;
  expiresAt: string | null;
}

const configuredBaseUrl =
  (import.meta.env.VITE_API_URL as string | undefined) ??
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  '';
export const apiBaseUrl = configuredBaseUrl.replace(/\/$/, '');
export const apiEnabled = apiBaseUrl.length > 0;
const accessTokenKey = 'costume-rental.access-token';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const rejectedAgentActionCodes = new Set([
  'API_NOT_CONFIGURED',
  'AGENT_READINESS_ANALYSIS_DISABLED',
  'AGENT_READINESS_EXECUTION_DISABLED',
  'AGENT_CRM_WRITE_DISABLED',
  'AGENT_RENTAL_WRITE_DISABLED',
  'AGENT_SCHEDULING_WRITE_DISABLED',
  'AGENT_TRANSFER_WRITE_DISABLED',
  'AGENT_FINANCIAL_WRITE_DISABLED',
  'AI_SERVICE_NOT_CONFIGURED',
]);

export function opsAgentActionOutcomeUnknown(error: unknown) {
  if (!(error instanceof ApiClientError)) return false;
  if (rejectedAgentActionCodes.has(error.code)) return false;
  if (error.status === 0) return true;
  return error.status >= 500;
}

function token() {
  return window.sessionStorage.getItem(accessTokenKey);
}
function saveToken(value: string | null) {
  if (value) window.sessionStorage.setItem(accessTokenKey, value);
  else window.sessionStorage.removeItem(accessTokenKey);
}
function numberValue(value: string | number | bigint | null | undefined) {
  return Number(value ?? 0);
}

let refreshing: Promise<boolean> | undefined;
async function refreshAccessToken() {
  if (!apiEnabled) return false;
  refreshing ??= fetch(apiBaseUrl + '/api/v1/auth/refresh', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  })
    .then(async (response) => {
      if (response.status === 429) {
        throw new ApiClientError(
          response.status,
          'RATE_LIMITED',
          apiErrorMessage(response.status, 'RATE_LIMITED'),
        );
      }
      if (!response.ok) return false;
      const body = (await response.json()) as ApiEnvelope<{ accessToken?: string }>;
      if (body.success && body.data.accessToken) {
        saveToken(body.data.accessToken);
        return true;
      }
      return false;
    })
    .catch((error: unknown) => {
      if (error instanceof ApiClientError && error.status === 429) throw error;
      return false;
    })
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
function promotionRejectionMessage(details: unknown) {
  const fallback = apiErrorMessage(409, 'PROMOTION_INVALID');
  if (!details || typeof details !== 'object') return fallback;
  const { reason, startAt, minOrderAmountVnd } = details as Record<string, unknown>;
  if (reason === 'NOT_STARTED' && typeof startAt === 'string') {
    const start = new Date(new Date(startAt).getTime() + 7 * 3600000);
    if (Number.isNaN(start.getTime())) return fallback;
    const pad = (value: number) => String(value).padStart(2, '0');
    return `Mã áp dụng từ ${pad(start.getUTCDate())}/${pad(start.getUTCMonth() + 1)}/${start.getUTCFullYear()}.`;
  }
  if (reason === 'INACTIVE') return 'Mã đã ngừng áp dụng.';
  if (reason === 'EXPIRED') return 'Mã đã hết hạn.';
  if (reason === 'NOT_FOUND') return 'Không tìm thấy mã ưu đãi này.';
  if (reason === 'BELOW_MINIMUM' && minOrderAmountVnd !== undefined) {
    const amount = Number(minOrderAmountVnd);
    if (Number.isFinite(amount))
      return `Đơn cần tối thiểu ${amount.toLocaleString('vi-VN')} đ tiền thuê để dùng mã này.`;
  }
  return fallback;
}
function apiErrorMessage(status: number, code: string) {
  const known: Record<string, string> = {
    ORDER_VERSION_CONFLICT:
      'Đơn vừa được cập nhật. Hãy tải lại dữ liệu và kiểm tra trước khi tiếp tục.',
    UNIT_NOT_FOUND: 'Không tìm thấy bộ trang phục này. Hãy kiểm tra lại barcode.',
    UNIT_CODE_CONFLICT: 'Barcode này đã được dùng cho một bộ khác. Hãy nhập mã khác.',
    UNIT_SCHEDULE_CONFLICT:
      'Bộ đã có lịch xử lý trùng khoảng thời gian. Hãy chọn khung giờ khác hoặc kiểm tra lịch hiện có.',
    UNIT_UNAVAILABLE:
      'Bộ không còn sẵn sàng cho thao tác này. Hãy tải lại tồn kho và chọn bộ khác.',
    UNIT_BLOCK_VERSION_CONFLICT:
      'Lịch xử lý của bộ vừa được thay đổi. Hãy tải lại lịch trước khi chỉnh sửa.',
    TRANSFER_VERSION_CONFLICT:
      'Phiếu điều chuyển vừa được cập nhật. Hãy tải lại phiếu và kiểm tra trạng thái mới.',
    INVALID_UNIT_TRANSITION:
      'Không thể thực hiện bước này với trạng thái hiện tại của bộ. Hãy tải lại thông tin bộ.',
    UNIT_IN_USE:
      'Bộ đang được dùng trong đơn thuê, phiếu điều chuyển hoặc lịch xử lý nên chưa thể thay đổi.',
    CAPACITY_WINDOW_CONFLICT:
      'Khung giờ này bị trùng với lịch xử lý khác. Hãy chọn thời gian khác.',
    CAPACITY_WINDOW_VERSION_CONFLICT:
      'Khung giờ vừa được người khác cập nhật. Hãy tải lại danh sách trước khi sửa.',
    UNIT_STILL_WITH_CUSTOMER:
      'Bộ này chưa được trả từ đơn thuê trước. Đổi sang bộ khác cùng size, hoặc chờ khách trước trả đồ.',
    UNIT_NOT_READY:
      'Bộ được chọn chưa ở trạng thái Sẵn sàng (có thể đang vệ sinh hoặc sửa). Đổi sang bộ khác, hoặc nhờ kho chuyển bộ sang Sẵn sàng.',
    UNIT_BLOCK_NOT_STARTED:
      'Lịch xử lý chưa đến giờ bắt đầu. Bộ vẫn đang ở trạng thái chờ; thử lại khi đến giờ đã hẹn.',
    PAYMENT_AMOUNT_EXCEEDS_BALANCE: 'Số tiền vượt quá khoản còn phải thu. Hãy tải lại quyết toán.',
    PAYMENT_NOT_ALLOWED:
      'Đơn chưa ở trạng thái có thể thanh toán. Hãy tải lại đơn hoặc chờ Studio xác nhận.',
    ONLINE_DEPOSIT_UNAVAILABLE:
      'Hiện chưa thể đặt cọc online cho lịch này. Bạn có thể gửi yêu cầu để Studio xác nhận.',
    DEPOSIT_HOLD_EXPIRED: 'Đã hết thời gian đặt cọc. Hãy cập nhật trạng thái đơn.',
    PAYMENT_GATEWAY_UNAVAILABLE:
      'Cổng thanh toán đang tạm thời chưa sẵn sàng. Bạn có thể thử lại sau hoặc thanh toán tại chi nhánh.',
    PAYMENT_GATEWAY_STATUS_UNKNOWN:
      'Chưa xác minh được trạng thái cổng thanh toán. Hãy tải lại quyết toán trước khi thử lại.',
    PAYMENT_RECONCILIATION_REQUIRED:
      'Đơn đang có link thanh toán online chưa hoàn tất. Hãy kiểm tra hoặc đóng link đó trong mục thanh toán của đơn, rồi làm tiếp.',
    PAYMENT_CANCELLATION_NOT_CONFIRMED:
      'payOS chưa xác nhận đóng link thanh toán. Hãy kiểm tra lại sau ít phút.',
    PROMOTION_INVALID:
      'Mã ưu đãi không hợp lệ, chưa đến hạn, đã hết hạn hoặc đơn chưa đạt mức tối thiểu.',
    PROMOTION_LIMIT_REACHED: 'Mã ưu đãi đã hết lượt sử dụng cho bạn hoặc toàn hệ thống.',
    PROMOTION_CODE_CONFLICT: 'Mã ưu đãi này đã được sử dụng. Hãy chọn mã khác.',
    PROMOTION_EXPIRED: 'Mã ưu đãi đã hết hạn nên không thể bật lại.',
    RENTAL_START_IN_PAST: 'Giờ nhận đã qua. Chọn giờ sau hiện tại rồi tải lại báo giá.',
    PROMOTION_IMMUTABLE:
      'Mã đã được dùng trên đơn thuê; không thể thay đổi mã hoặc điều kiện giảm giá đã chốt.',
    ASSESSMENT_REQUIRED:
      'Cần lưu kết quả kiểm tra toàn bộ trang phục và phụ kiện trước khi quyết toán.',
    ASSESSMENT_LOCKED:
      'Kết quả kiểm đồ không sửa được nữa vì đã có tiền thu hoặc hoàn theo kết quả này. Muốn điều chỉnh, hãy ghi thêm khoản thu hoặc hoàn.',
    SETTLEMENT_LOCKED:
      'Quyết toán không sửa được nữa vì đã có tiền thu hoặc hoàn. Muốn điều chỉnh, hãy ghi thêm khoản thu hoặc hoàn.',
    SETTLEMENT_CONFLICT: 'Số liệu quyết toán vừa thay đổi. Tải lại trang rồi kiểm tra lại số tiền.',
    SETTLEMENT_REQUIRED:
      'Chưa hoàn tất được đơn: còn khoản phải thu hoặc tiền cọc chưa hoàn. Xem dòng "Còn phải thu" và "Còn phải hoàn cọc" ở mục Quyết toán.',
    SETTLEMENT_NOT_READY: 'Chưa đủ điều kiện hoàn tất đơn. Tải lại trang để xem khoản còn thiếu.',

    AI_SERVICE_NOT_CONFIGURED:
      'Ops Agent chưa được cấu hình dịch vụ AI. Hãy giữ nguyên câu hỏi và kiểm tra cấu hình máy chủ.',
    AGENT_READINESS_ANALYSIS_DISABLED:
      'Tính năng phân tích tình huống đang tắt trên hệ thống. Chưa có phân tích nào được tạo; quản trị viên cần bật tính năng này trong cấu hình máy chủ.',
    AGENT_READINESS_EXECUTION_DISABLED:
      'Tính năng thực thi phương án đang tắt trên hệ thống. Chưa có thay đổi nghiệp vụ nào được áp dụng.',
    AGENT_CRM_WRITE_DISABLED:
      'Tính năng ghi nhận liên hệ khách hàng đang tắt trên hệ thống. Chưa có thông tin nào được lưu.',
    AGENT_RENTAL_WRITE_DISABLED:
      'Tính năng cập nhật đơn thuê đang tắt trên hệ thống. Chưa có thay đổi nào được áp dụng.',
    AGENT_SCHEDULING_WRITE_DISABLED:
      'Tính năng cập nhật lịch đang tắt trên hệ thống. Chưa có thay đổi nào được áp dụng.',
    AGENT_TRANSFER_WRITE_DISABLED:
      'Tính năng điều chuyển đang tắt trên hệ thống. Chưa có thay đổi nào được áp dụng.',
    AGENT_FINANCIAL_WRITE_DISABLED:
      'Tính năng cập nhật tài chính đang tắt trên hệ thống. Chưa có thay đổi nào được áp dụng.',
    AI_SERVICE_UNAVAILABLE:
      'Chưa kết nối được dịch vụ Ops Agent. Câu hỏi vẫn được giữ để bạn thử lại sau khi kiểm tra trạng thái máy chủ.',
    AI_SERVICE_TIMEOUT:
      'Ops Agent phản hồi quá thời gian. Kết quả xử lý chưa xác định; hãy kiểm tra trạng thái trước khi gửi lại để tránh tạo lượt trùng.',
    AI_SERVICE_INVALID_RESPONSE:
      'Dịch vụ Ops Agent trả về dữ liệu không đúng hợp đồng. Chưa thể hiển thị câu trả lời.',
    AI_RATE_LIMITED: 'Ops Agent đang nhận quá nhiều yêu cầu. Hãy đợi rồi gửi lại.',
    AGENT_RATE_LIMITED:
      'Bạn đã gửi quá nhiều câu hỏi Ops Agent trong thời gian ngắn. Hãy đợi rồi gửi lại.',
    RATE_LIMITED:
      'Studio đang nhận quá nhiều yêu cầu từ kết nối này. Hãy chờ tối đa 15 phút rồi thử lại; tránh gửi liên tiếp.',
    AUTH_RATE_LIMITED:
      'Có quá nhiều yêu cầu xác thực trong thời gian ngắn. Hãy chờ tối đa 15 phút rồi thử lại.',
    PASSWORD_UNCHANGED: 'Mật khẩu mới cần khác mật khẩu hiện tại.',
    AGENT_CASE_NOT_FOUND: 'Không tìm thấy hồ sơ Agent này hoặc hồ sơ không còn truy cập được.',
    AGENT_CASE_CONFLICT:
      'Dữ liệu của tình huống vừa thay đổi. Kế hoạch cũ đã mất hiệu lực; hãy tải lại và phân tích lại trước khi xác nhận.',

    IDEMPOTENCY_CONFLICT:
      'Thao tác này vừa được gửi trước đó. Tải lại đơn để xem đã được ghi chưa, tránh thu hoặc hoàn hai lần.',
    CART_CHANGED: 'Giỏ vừa được sửa trên thiết bị khác. Hãy xem lại giỏ mới nhất.',
    CART_LIMIT: 'Giỏ chứa tối đa 50 bộ. Hãy bớt đồ trong giỏ trước khi thêm.',
    BRANCH_UNAVAILABLE: 'Chi nhánh này hiện không nhận đặt thuê. Hãy chọn chi nhánh khác.',
    VARIANT_INACTIVE: 'Mẫu hoặc size/màu này đã ngừng cho thuê. Hãy chọn mẫu khác.',
    QUOTE_CHANGED: 'Báo giá đã đổi trước khi tạo yêu cầu. Hãy xem lại giá mới rồi gửi lại.',
    QUOTE_CONTEXT_MISSING: 'Hãy tải lại báo giá trước khi gửi yêu cầu.',
    INVALID_ORDER_TRANSITION: 'Đơn đã chuyển sang trạng thái khác. Hãy tải lại trước khi thao tác.',
    INVALID_EXTENSION_PERIOD: 'Hạn trả mới phải sau hạn trả hiện tại và sau thời điểm này.',
    INVALID_RENTAL_PERIOD:
      'Thời gian thuê không phù hợp với chính sách của đơn. Hãy chọn lại lịch.',
    CONTACT_CONFLICT:
      'Số điện thoại hoặc email này đã được dùng cho tài khoản khác. Hãy tìm hồ sơ khách sẵn có hoặc nhập thông tin khác.',
    CRM_CASE_NOT_FOUND: 'Không tìm thấy yêu cầu hỗ trợ hoặc yêu cầu không còn truy cập được.',
    CRM_CASE_OWNER_UNCHANGED:
      'Yêu cầu hỗ trợ đã được giao cho người này. Hãy chọn người phụ trách khác nếu muốn đổi.',
    INVALID_CRM_CASE_TRANSITION:
      'Yêu cầu hỗ trợ không thể chuyển thẳng sang trạng thái này. Muốn đóng yêu cầu, hãy chuyển sang "Đã giải quyết" trước.',
    POLICY_OVERLAP: 'Thời hạn chính sách bị trùng. Hãy kiểm tra lại thời điểm áp dụng.',
    STAFF_CONFLICT:
      'Không thể liên kết tài khoản này với nhân viên. Kiểm tra trạng thái và xác minh email của tài khoản, hoặc kiểm tra mã nhân viên và số điện thoại có bị trùng không.',
    CUSTOMER_CONFLICT:
      'Email này thuộc tài khoản không thể dùng làm hồ sơ khách. Hãy kiểm tra email hoặc liên hệ quản trị viên.',
    MEDIA_LIMIT_REACHED:
      'Mẫu đã đạt số ảnh tối đa. Hãy xóa ảnh không còn dùng hoặc thay ảnh hiện có.',
    INVALID_UPLOAD:
      'Tệp tải lên không thuộc mẫu này hoặc không phải ảnh được hỗ trợ. Hãy chọn lại tệp.',
    MEDIA_ALREADY_REGISTERED: 'Ảnh này đã được lưu. Tải lại danh sách ảnh để kiểm tra trạng thái.',
    MEDIA_NOT_FOUND: 'Ảnh không còn tồn tại. Tải lại danh sách ảnh trước khi thao tác.',
    FILE_TOO_LARGE: 'Ảnh quá lớn (tối đa 10 MB mỗi ảnh). Hãy chọn tệp nhẹ hơn.',
    INVALID_CATALOG_MEDIA: 'Định dạng ảnh chưa được hỗ trợ. Hãy chọn JPEG, PNG hoặc WebP.',
    CATALOG_MEDIA_UPLOAD_FAILED: 'Không tải được ảnh lên kho lưu trữ. Hãy thử lại.',
  };
  if (known[code]) return known[code];
  if (status === 0) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
  if (status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  if (status === 403) return 'Tài khoản hiện không có quyền thực hiện thao tác này.';
  if (status === 404) return 'Dữ liệu không còn tồn tại. Hãy tải lại danh sách.';
  if (status === 409)
    return 'Chưa thực hiện được vì đơn hoặc bộ vừa thay đổi ở nơi khác. Tải lại trang để xem trạng thái mới rồi thử lại.';
  if (status === 422) return 'Thông tin chưa hợp lệ. Hãy kiểm tra các trường đã nhập.';
  if (status >= 500) return 'Máy chủ đang gặp sự cố. Thử lại sau ít phút.';
  return code
    ? `Không thể hoàn thành thao tác. Hãy thử lại; nếu vẫn lỗi, báo quản trị viên mã ${code}.`
    : 'Không thể hoàn thành thao tác. Hãy thử lại hoặc liên hệ quản trị viên.';
}
async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  if (!apiEnabled) throw new ApiClientError(0, 'API_NOT_CONFIGURED', 'API chưa được cấu hình');
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const accessToken = token();
  if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
  let response: Response;
  try {
    response = await fetch(apiBaseUrl + path, { ...init, headers, credentials: 'include' });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', apiErrorMessage(0, 'NETWORK_ERROR'));
  }
  if (response.status === 401 && retry && (await refreshAccessToken()))
    return request<T>(path, init, false);
  let body: ApiEnvelope<T> | null = null;
  if (response.status !== 204) {
    try {
      const responseText = await response.text();
      if (responseText) body = JSON.parse(responseText) as ApiEnvelope<T>;
    } catch {
      body = null;
    }
  }
  if (response.status === 204) return undefined as T;
  if (!response.ok || !body?.success) {
    const code = body?.error?.code ?? 'API_REQUEST_FAILED';
    let message = apiErrorMessage(response.status, code);
    if (response.status === 429 && path === '/api/v1/auth/login') {
      message = 'Đăng nhập tạm thời bị giới hạn. Vui lòng chờ tối đa 15 phút rồi thử lại.';
    } else if (code === 'PROMOTION_INVALID') {
      message = promotionRejectionMessage(body?.error?.details);
    } else if (code === 'UNIT_UNAVAILABLE') {
      const codes = (body?.error?.details as { unitCodes?: string[] } | undefined)?.unitCodes;
      if (codes?.length)
        message = `Chưa điều chuyển được ${codes.join(', ')}: bộ đang được giữ cho đơn, đang có lịch xử lý, nằm trong phiếu khác hoặc không ở chi nhánh xuất.`;
    }
    throw new ApiClientError(response.status, code, message, body?.error?.details);
  }
  return body.data;
}
async function requestAllPages<T>(path: string, query = new URLSearchParams()): Promise<T[]> {
  const common = new URLSearchParams(query);
  common.delete('page');
  common.set('pageSize', '100');
  const items: T[] = [];
  let pageNumber = 1;
  let totalPages = 1;
  while (pageNumber <= totalPages) {
    const pageQuery = new URLSearchParams(common);
    pageQuery.set('page', String(pageNumber));
    const page = await request<Page<T>>(path + '?' + pageQuery.toString());
    items.push(...page.items);
    if (!page.pagination) break;
    totalPages = Math.max(pageNumber, page.pagination.totalPages);
    pageNumber += 1;
  }
  return items;
}
async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  map: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (cursor < values.length) {
        const index = cursor++;
        results[index] = await map(values[index]);
      }
    }),
  );
  return results;
}
const branchIds = new Map<string, string>();
const branchRefs = new Map<string, string>();
const variants = new Map<string, ApiVariant>();
const modelRefs = new Map<string, { id: string; categoryId: string; modelCode: string }>();
const variantRefs = new Map<string, { id: string; modelId: string }>();
const orderRefs = new Map<
  string,
  { id: string; itemIds: string[]; itemVariantIds: string[]; version?: number }
>();
const unitRefs = new Map<string, Map<string, string>>();
const unitVariantRefs = new Map<string, Map<string, string>>();
const quoteRefs = new Map<
  string,
  {
    variantIds: string[];
    branchId: string;
    customerUserId: string;
    channel: string;
    promotionCode?: string;
    pickup: string;
    returnAt: string;
  }
>();
const roleRefs = new Map<string, string>();
const permissionRefs = new Map<string, string>();
const staffRefs = new Map<string, { userId: string; assignments: Map<string, string> }>();
const crmAssigneeRefs = new Map<string, string>();
const customerRefs = new Map<string, { userId: string; branchId?: string }>();
const caseRefs = new Map<
  string,
  {
    id: string;
    customerUserId: string;
    branchId: string;
    orderId?: string;
    ownerUserId?: string;
    status: Case['status'];
  }
>();
const transferRefs = new Map<
  string,
  { id: string; fromBranchId: string; toBranchId: string; unitIds: Map<string, string> }
>();

export async function login(email: string, password: string) {
  const data = await request<{ accessToken: string; user: { id: string; displayName?: string } }>(
    '/api/v1/auth/login',
    { method: 'POST', body: JSON.stringify({ email, password, deviceName: 'Studio web' }) },
    false,
  );
  saveToken(data.accessToken);
  return data.user;
}
export async function requestRegistrationOtp(email: string) {
  return request<{ challengeId: string; expiresIn: number; retryAfter: number }>(
    '/api/v1/auth/register/otp',
    { method: 'POST', body: JSON.stringify({ email }) },
    false,
  );
}
export async function registerCustomer(input: {
  email: string;
  phone?: string;
  challengeId: string;
  otp: string;
  displayName: string;
  password: string;
}) {
  const data = await request<{
    created: boolean;
    accessToken: string;
    customer: {
      userId: string;
      customerCode: string;
      displayName: string;
      email: string;
      phone?: string | null;
    };
  }>(
    '/api/v1/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({ ...input, deviceName: 'Studio web' }),
    },
    false,
  );
  saveToken(data.accessToken);
  return data;
}
export async function requestPasswordResetOtp(email: string) {
  return request<{ challengeId: string; expiresIn: number; retryAfter: number }>(
    '/api/v1/auth/forgot-password',
    { method: 'POST', body: JSON.stringify({ email }) },
    false,
  );
}
export async function verifyPasswordResetOtp(challengeId: string, otp: string) {
  return request<{ resetToken: string; expiresIn: number }>(
    '/api/v1/auth/verify-reset-otp',
    { method: 'POST', body: JSON.stringify({ challengeId, otp }) },
    false,
  );
}
export async function resetPassword(resetToken: string, newPassword: string) {
  return request<null>(
    '/api/v1/auth/reset-password',
    { method: 'POST', body: JSON.stringify({ resetToken, newPassword }) },
    false,
  );
}
export async function logout() {
  try {
    await request('/api/v1/auth/logout', { method: 'POST' }, false);
  } finally {
    saveToken(null);
  }
}
export function hasAccessToken() {
  return Boolean(token());
}
export function clearAccessToken() {
  saveToken(null);
}
export async function currentUser() {
  return request<{
    id: string;
    displayName: string;
    email: string;
    phone?: string | null;
    roles: {
      roleCode: string;
      name: string;
      actorGroup: string;
      branchId: string | null;
      permissions: { code: string; scope: string }[];
    }[];
  }>('/api/v1/auth/me');
}

export async function getOwnCustomerProfile() {
  return request<ApiCustomer>('/api/v1/customers/me');
}
export async function updateOwnCustomerProfile(input: {
  displayName: string;
  phone: string | null;
}) {
  return request<ApiCustomer>('/api/v1/customers/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function restoreSession() {
  if (!apiEnabled) return undefined;
  if (!hasAccessToken() && !(await refreshAccessToken())) return undefined;
  return currentUser();
}
export function googleLoginUrl() {
  return apiBaseUrl + '/api/v1/auth/google';
}
export const branchDirectoryChanged = 'costume-rental.branch-directory-changed';

export async function listBranches() {
  // Branch discovery is intentionally public so the customer can choose a branch
  // before signing in. Staff screens still use their protected branch APIs.
  const branches = await requestAllPages<ApiBranch>(
    '/api/v1/public/branches',
    new URLSearchParams({ sortBy: 'name', sortOrder: 'asc' }),
  );
  branches.forEach((branch) => branchIds.set(branch.name, branch.id));
  return branches;
}
function branchFromApi(branch: ApiBranch): Branch {
  if (branch.branchCode) branchRefs.set(branch.branchCode, branch.id);
  branchIds.set(branch.name, branch.id);
  return {
    code: branch.branchCode ?? branch.id,
    name: branch.name,
    address: branch.address ?? '',
    phone: branch.phone ?? '',
    latitude: branch.latitude,
    longitude: branch.longitude,
    status: branch.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    timezone: branch.timezone ?? 'Asia/Ho_Chi_Minh',
  };
}
export async function listManagedBranches(): Promise<Branch[]> {
  const page = await requestAllPages<ApiBranch>(
    '/api/v1/branches',
    new URLSearchParams({ sortBy: 'name', sortOrder: 'asc' }),
  );
  return page.map(branchFromApi);
}
export async function listCatalogCategories(): Promise<{ id: string; name: string }[]> {
  const page = await requestAllPages<ApiCategory>(
    '/api/v1/catalog/categories',
    new URLSearchParams({ sortBy: 'name', sortOrder: 'asc' }),
  );
  return page
    .filter((category) => category.status !== 'INACTIVE')
    .map((category) => ({ id: category.id, name: category.name }));
}
export async function saveBranch(branch: Branch): Promise<Branch> {
  const reference = branchRefs.get(branch.code);
  const fields = {
    name: branch.name,
    address: branch.address,
    phone: branch.phone?.trim(),
    latitude: branch.latitude,
    longitude: branch.longitude,
    timezone: branch.timezone,
  };
  const path = reference ? `/api/v1/branches/${encodeURIComponent(reference)}` : '/api/v1/branches';
  const saved = await request<ApiBranch>(path, {
    method: reference ? 'PATCH' : 'POST',
    body: JSON.stringify(
      reference ? fields : { ...fields, branchCode: branch.code, status: branch.status },
    ),
  });
  try {
    if (reference && saved.status !== branch.status) {
      const action = branch.status === 'ACTIVE' ? 'activate' : 'deactivate';
      return branchFromApi(await request<ApiBranch>(`${path}/${action}`, { method: 'POST' }));
    }
    return branchFromApi(saved);
  } finally {
    window.dispatchEvent(new Event(branchDirectoryChanged));
    try {
      window.localStorage.setItem(branchDirectoryChanged, String(Date.now()));
    } catch {
      // The event above refreshes the current tab when storage is unavailable.
    }
  }
}
const sortBySize = (items: ApiVariant[]) =>
  [...items].sort((left, right) => compareSizes(left.sizeCode, right.sizeCode));

export async function listCatalog(): Promise<CatalogItem[]> {
  const variantsPage = await requestAllPages<ApiVariant>(
    '/api/v1/public/catalog/variants',
    new URLSearchParams({ sortBy: 'variantCode', sortOrder: 'asc' }),
  );
  const grouped = new Map<
    string,
    {
      model?: ApiModel | null;
      variants: ApiVariant[];
      sizes: Set<string>;
      colors: Set<string>;
      imageUrl?: string;
      imageAlt?: string;
    }
  >();
  variantsPage.forEach((variant) => {
    variants.set(variant.id, variant);
    const group = grouped.get(variant.modelId) ?? {
      model: variant.model,
      variants: [],
      sizes: new Set<string>(),
      colors: new Set<string>(),
      imageUrl:
        variant.media?.find((media) => media.mediaUrl)?.mediaUrl ??
        variant.model?.media?.find((media) => media.mediaUrl)?.mediaUrl ??
        undefined,
      imageAlt:
        variant.media?.find((media) => media.mediaUrl)?.altText ??
        variant.model?.media?.find((media) => media.mediaUrl)?.altText ??
        undefined,
    };
    group.variants.push(variant);
    group.sizes.add(variant.sizeCode);
    group.colors.add(variant.colorCode);
    if (!group.imageUrl) {
      group.imageUrl =
        variant.media?.find((media) => media.mediaUrl)?.mediaUrl ??
        variant.model?.media?.find((media) => media.mediaUrl)?.mediaUrl ??
        undefined;
      group.imageAlt =
        variant.media?.find((media) => media.mediaUrl)?.altText ??
        variant.model?.media?.find((media) => media.mediaUrl)?.altText ??
        undefined;
    }
    grouped.set(variant.modelId, group);
  });
  return [...grouped.entries()].map(([modelId, group]) => ({
    id: modelId,
    name: group.model?.name ?? group.variants[0]?.variantCode ?? 'Trang phục',
    category: group.model?.category?.name ?? 'Trang phục',
    sizes: [...group.sizes].sort(compareSizes),
    colors: [...group.colors].sort(),
    imagePosition: group.imageUrl ? 'center' : 'missing',
    imageUrl: group.imageUrl,
    imageAlt: group.imageAlt,
    rentalCount: group.model?.rentalCount,
    reviewSummary: group.model?.reviewSummary,
    apiVariants: sortBySize(group.variants).map((variant) => ({
      id: variant.id,
      code: variant.variantCode,
      size: variant.sizeCode,
      color: variant.colorCode,
      edition: variant.editionLabel ?? undefined,
      price: numberValue(variant.dailyRentalPriceVnd),
      deposit: numberValue(variant.depositAmountVnd),
    })),
    priceFrom: Math.min(
      ...group.variants.map((variant) => numberValue(variant.dailyRentalPriceVnd)),
    ),
    depositFrom: Math.min(
      ...group.variants.map((variant) => numberValue(variant.depositAmountVnd)),
    ),
    availableAtFixturePeriod: true,
    description:
      optionalText(group.model?.shortDescription?.trim()) ??
      optionalText(group.model?.description?.trim()) ??
      '',
  }));
}
function variantFromAdminApi(variant: ApiVariant): Variant {
  variantRefs.set(variant.variantCode, { id: variant.id, modelId: variant.modelId });
  return {
    apiId: variant.id,
    code: variant.variantCode,
    modelId: variant.modelId,
    size: variant.sizeCode,
    color: variant.colorCode,
    status: variant.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    edition: variant.editionLabel ?? undefined,
    fit: variant.fitNotes ?? '',
    price: numberValue(variant.dailyRentalPriceVnd),
    deposit: numberValue(variant.depositAmountVnd),
    replacement: numberValue(variant.replacementValueVnd),
  };
}
export async function listCatalogDetails(): Promise<CostumeDetail[]> {
  const [models, variantsPage] = await Promise.all([
    requestAllPages<ApiAdminModel>(
      '/api/v1/catalog/models',
      new URLSearchParams({ sortBy: 'name', sortOrder: 'asc' }),
    ),
    requestAllPages<ApiVariant>(
      '/api/v1/catalog/variants',
      new URLSearchParams({ sortBy: 'variantCode', sortOrder: 'asc' }),
    ),
  ]);
  const byModel = new Map<string, Variant[]>();
  variantsPage.forEach((variant) => {
    variants.set(variant.id, variant);
    const mapped = variantFromAdminApi(variant);
    const list = byModel.get(variant.modelId) ?? [];
    list.push(mapped);
    byModel.set(variant.modelId, list);
  });
  return models.map((model) => {
    modelRefs.set(model.id, {
      id: model.id,
      categoryId: model.categoryId,
      modelCode: model.modelCode,
    });
    return {
      id: model.id,
      name: model.name,
      modelCode: model.modelCode,
      status: model.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      categoryId: model.categoryId,
      category: model.category?.name ?? 'Trang phục',
      description: model.description ?? model.shortDescription ?? '',
      material: model.material ?? '',
      accessories: [],
      imagePosition: model.media?.some((media) => media.mediaUrl) ? 'center' : 'missing',
      imageUrl: model.media?.find((media) => media.mediaUrl)?.mediaUrl ?? undefined,
      imageAlt: model.media?.find((media) => media.mediaUrl)?.altText ?? undefined,
      variants: byModel.get(model.id) ?? [],
    };
  });
}
function accessoryFromApi(item: ApiAccessory): CatalogAccessory {
  return {
    id: item.id,
    modelId: item.modelId,
    name: item.name,
    defaultQuantity: item.defaultQuantity,
    replacementValueVnd: numberValue(item.replacementValueVnd),
    isActive: item.isActive,
  };
}
export async function listModelAccessories(modelId: string): Promise<CatalogAccessory[]> {
  const items = await request<ApiAccessory[]>(
    `/api/v1/catalog/models/${encodeURIComponent(modelId)}/accessories`,
  );
  return items.map(accessoryFromApi);
}
export async function createModelAccessory(
  modelId: string,
  input: { name: string; defaultQuantity: number; replacementValueVnd: number },
): Promise<CatalogAccessory> {
  const item = await request<ApiAccessory>(
    `/api/v1/catalog/models/${encodeURIComponent(modelId)}/accessories`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  return accessoryFromApi(item);
}
export async function updateModelAccessory(
  accessoryId: string,
  input: { name?: string; defaultQuantity?: number; replacementValueVnd?: number },
): Promise<CatalogAccessory> {
  const item = await request<ApiAccessory>(
    `/api/v1/catalog/accessories/${encodeURIComponent(accessoryId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
  );
  return accessoryFromApi(item);
}
export async function setModelAccessoryActive(
  accessoryId: string,
  active: boolean,
): Promise<CatalogAccessory> {
  const item = await request<ApiAccessory>(
    `/api/v1/catalog/accessories/${encodeURIComponent(accessoryId)}/${active ? 'activate' : 'deactivate'}`,
    { method: 'POST' },
  );
  return accessoryFromApi(item);
}
export async function saveCatalogModel(model: CostumeDetail): Promise<CostumeDetail> {
  const reference = modelRefs.get(model.id);
  const updated = reference
    ? await request<ApiAdminModel>(`/api/v1/catalog/models/${encodeURIComponent(reference.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: model.name,
          description: model.description || null,
          material: model.material || null,
        }),
      })
    : await request<ApiAdminModel>('/api/v1/catalog/models', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: model.categoryId,
          modelCode: model.modelCode,
          name: model.name,
          description: model.description || undefined,
          material: model.material || undefined,
        }),
      });
  modelRefs.set(updated.id, {
    id: updated.id,
    categoryId: updated.categoryId,
    modelCode: updated.modelCode,
  });
  return {
    ...model,
    id: updated.id,
    modelCode: updated.modelCode,
    status: updated.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    categoryId: updated.categoryId,
    category: updated.category?.name ?? model.category,
    name: updated.name,
    description: updated.description ?? '',
    material: updated.material ?? '',
  };
}
export async function setCatalogModelStatus(
  modelId: string,
  status: 'ACTIVE' | 'INACTIVE',
): Promise<'ACTIVE' | 'INACTIVE'> {
  const action = status === 'ACTIVE' ? 'activate' : 'deactivate';
  const updated = await request<ApiAdminModel>(
    `/api/v1/catalog/models/${encodeURIComponent(modelId)}/${action}`,
    { method: 'POST' },
  );
  return updated.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
}
export async function saveCatalogVariant(variant: Variant): Promise<Variant> {
  const reference = variantRefs.get(variant.code);
  const payload = {
    modelId: variant.modelId,
    variantCode: variant.code,
    sizeCode: variant.size,
    colorCode: variant.color,
    editionLabel: optionalText(variant.edition),
    fitNotes: variant.fit || undefined,
    dailyRentalPriceVnd: Math.round(variant.price),
    depositAmountVnd: Math.round(variant.deposit),
    replacementValueVnd: Math.max(
      Math.round(variant.replacement ?? 0),
      Math.round(variant.deposit),
    ),
  };
  const saved = reference
    ? await request<ApiVariant>(`/api/v1/catalog/variants/${encodeURIComponent(reference.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...payload, variantCode: undefined, modelId: undefined }),
      })
    : await request<ApiVariant>('/api/v1/catalog/variants', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
  return variantFromAdminApi(saved);
}
export async function setCatalogVariantStatus(
  variantId: string,
  status: 'ACTIVE' | 'INACTIVE',
): Promise<'ACTIVE' | 'INACTIVE'> {
  const action = status === 'ACTIVE' ? 'activate' : 'deactivate';
  const updated = await request<ApiVariant>(
    `/api/v1/catalog/variants/${encodeURIComponent(variantId)}/${action}`,
    { method: 'POST' },
  );
  return updated.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
}
export async function getPublicVariant(id: string): Promise<ApiVariant> {
  const variant = await request<ApiVariant>(
    '/api/v1/public/catalog/variants/' + encodeURIComponent(id),
  );
  variants.set(variant.id, variant);
  return variant;
}
export async function getPublicModelVariants(modelId: string): Promise<ApiVariant[]> {
  const items = await requestAllPages<ApiVariant>(
    '/api/v1/public/catalog/variants',
    new URLSearchParams({ modelId, sortBy: 'variantCode', sortOrder: 'asc' }),
  );
  items.forEach((variant) => variants.set(variant.id, variant));
  return items;
}
export async function checkPublicAvailability(
  variantId: string,
  branchName: string,
  plannedStartAt: string,
  plannedDueAt: string,
) {
  if (!branchIds.has(branchName)) await listBranches();
  const pickupBranchId = branchIds.get(branchName);
  if (!pickupBranchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không tìm thấy chi nhánh');
  const query = new URLSearchParams({
    variantId,
    pickupBranchId,
    plannedStartAt: new Date(plannedStartAt).toISOString(),
    plannedDueAt: new Date(plannedDueAt).toISOString(),
  });
  return request<{
    variantId: string;
    pickupBranchId: string;
    available: boolean;
    availableUnits: number;
  }>('/api/v1/public/catalog/availability?' + query.toString());
}
export async function checkPublicAvailabilityBatch(
  variantIds: string[],
  branchName: string,
  plannedStartAt: string,
  plannedDueAt: string,
) {
  if (!branchIds.has(branchName)) await listBranches();
  const pickupBranchId = branchIds.get(branchName);
  if (!pickupBranchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không tìm thấy chi nhánh');
  return request<
    {
      variantId: string;
      pickupBranchId: string;
      available: boolean;
      availableUnits: number;
    }[]
  >('/api/v1/public/catalog/availability/batch', {
    method: 'POST',
    body: JSON.stringify({
      variantIds,
      pickupBranchId,
      plannedStartAt: new Date(plannedStartAt).toISOString(),
      plannedDueAt: new Date(plannedDueAt).toISOString(),
    }),
  });
}
/** Status of return fees, counting both deposit deductions and separate EXTRA payments. */
export function extraFeeStatus(
  fee: number,
  depositDeduction: number,
  paid: number,
  pending: number,
) {
  if (fee <= 0) return 'Không có';
  if (pending > 0) return 'Chờ thanh toán online';
  const fromDeposit = Math.min(fee, Math.max(0, depositDeduction));
  if (fromDeposit + paid >= fee)
    return fromDeposit <= 0 ? 'Đã thu đủ' : paid > 0 ? 'Trừ cọc và thu thêm đủ' : 'Đã trừ vào cọc';
  if (fromDeposit + paid > 0) return `Còn thu ${money(fee - fromDeposit - paid)}`;
  return 'Chưa thu';
}
function feeNote(order: ApiOrder, fee: number, depositDeduction: number): string | undefined {
  if (fee <= 0) return undefined;
  const reasons = [
    ...(order.items ?? []).map((item) => item.damageNotes?.trim()),
    order.returnNotes?.trim(),
    order.settlementNote?.trim(),
  ]
    .map((reason) => reason?.replace(/[.\s]+$/, ''))
    .filter((reason): reason is string => !!reason);
  const reasonText = reasons.length ? `Lý do: ${[...new Set(reasons)].join('; ')}.` : '';
  const damageFee = (order.items ?? []).reduce(
    (sum, item) => sum + numberValue(item.damageFeeVnd) + numberValue(item.missingFeeVnd),
    0,
  );
  const parts = [
    ['phí trả trễ', numberValue(order.lateFeeVnd)],
    ['tiền gia hạn', numberValue(order.additionalRentalFeeVnd)],
    ['phí hỏng hoặc thiếu đồ', damageFee],
    ['phí khác', numberValue(order.otherFeeVnd)],
  ].filter(([, amount]) => Number(amount) > 0);
  const partsText = parts.length
    ? `Gồm ${parts.map(([label, amount]) => `${label} ${Number(amount).toLocaleString('vi-VN')} đ`).join(', ')}.`
    : '';
  const deductionText =
    depositDeduction > 0
      ? `Đã trừ ${depositDeduction.toLocaleString('vi-VN')} đ vào tiền cọc.`
      : '';
  return [partsText, reasonText, deductionText].filter(Boolean).join(' ') || undefined;
}
function mapOrder(order: ApiOrder): Order {
  const branch = order.pickupBranch?.name ?? 'Chi nhánh chưa xác định';
  const orderItems = order.items ?? [];
  const items = orderItems.map((item, index) => ({
    id: item.id ?? String(index + 1),
    costume: item.variant?.model?.name ?? 'Trang phục',
    variant: [item.variant?.sizeCode, colorLabel(item.variant?.colorCode)]
      .filter(Boolean)
      .join(' / '),
    apiVariantId: item.variantId,
    apiAllocationStatus: item.allocationStatus,
    apiReturnConditionGrade: item.returnConditionGrade ?? undefined,
    apiIsMissing: item.isMissing,
    unitCode: item.unit?.unitCode,
    unitStatus:
      order.status === 'ACTIVE' && item.allocationStatus === 'ACTIVE' && item.unit?.id
        ? 'Đang ở khách'
        : item.unit?.operationalStatus === 'READY' &&
            ['HELD', 'CONFIRMED'].includes(item.allocationStatus ?? '') &&
            ['PENDING_DEPOSIT', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(order.status)
          ? 'Đã giữ cho đơn'
          : item.unit?.operationalStatus
            ? (unitStatusLabels[item.unit.operationalStatus as keyof typeof unitStatusLabels] ??
              item.unit.operationalStatus)
            : undefined,
    apiUnitId: item.unit?.id,
    accessories: item.accessories?.map((accessory) => ({
      // Return endpoints validate the RentalItemAccessory row id, not its catalog model id.
      id: accessory.id,
      name: accessory.accessoryName,
      quantityOut: accessory.quantityOut,
      quantityReturned: accessory.quantityReturned,
    })),
  }));
  const rental = Math.max(
    0,
    orderItems.reduce(
      (sum, item) => sum + numberValue(item.unitDailyPriceVnd) * (item.billableDays ?? 1),
      0,
    ) - numberValue(order.promotionDiscountVnd),
  );
  const deposit = orderItems.reduce((sum, item) => sum + numberValue(item.unitDepositVnd), 0);
  const extra = orderItems.reduce(
    (sum, item) => sum + numberValue(item.damageFeeVnd) + numberValue(item.missingFeeVnd),
    numberValue(order.additionalRentalFeeVnd) +
      numberValue(order.lateFeeVnd) +
      numberValue(order.otherFeeVnd),
  );
  const depositDeduction = numberValue(order.depositDeductionVnd);
  const successful = (payment: NonNullable<ApiOrder['payments']>[number]) =>
    payment.status === 'SUCCEEDED' || payment.status === 'PAID';
  const paidFor = (purpose: string) =>
    (order.payments ?? [])
      .filter((payment) => payment.purpose === purpose && successful(payment))
      .reduce((sum, payment) => sum + numberValue(payment.amountVnd), 0);
  const pendingFor = (purpose: string) =>
    (order.payments ?? [])
      .filter(
        (payment) =>
          payment.purpose === purpose && ['PENDING', 'PROCESSING'].includes(payment.status),
      )
      .reduce((sum, payment) => sum + numberValue(payment.amountVnd), 0);
  const collected = (label: string, purpose: string, due: number, advance = 0) =>
    collectionLine(label, due, paidFor(purpose), {
      pending: pendingFor(purpose) > 0,
      advance,
      closed: ['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(order.status),
    });
  const refunds = (order.payments ?? []).flatMap((payment) => payment.refunds ?? []);
  const refunded = refunds
    .filter((refund) => refund.status === 'COMPLETED' || refund.status === 'SUCCEEDED')
    .reduce((sum, refund) => sum + numberValue(refund.amountVnd), 0);
  const refundPending = refunds.some((refund) =>
    ['REQUESTED', 'PENDING', 'PROCESSING'].includes(refund.status),
  );
  const refundPendingAmount = refunds
    .filter((refund) => ['REQUESTED', 'PENDING', 'PROCESSING'].includes(refund.status))
    .reduce((sum, refund) => sum + numberValue(refund.amountVnd), 0);
  const refundFailed = refunds.some((refund) => ['REJECTED', 'FAILED'].includes(refund.status));
  const refundStatus = refundPending
    ? 'Đang xử lý'
    : refundFailed
      ? 'Cần kiểm tra'
      : refunded > 0
        ? 'Đã hoàn'
        : 'Chưa có';
  const latestRefund = [...refunds].sort((left, right) =>
    (right.updatedAt ?? right.createdAt ?? '').localeCompare(
      left.updatedAt ?? left.createdAt ?? '',
    ),
  )[0];
  const refundUpdatedAt =
    latestRefund?.completedAt ?? latestRefund?.updatedAt ?? latestRefund?.createdAt;
  const policy = order.policyVersion;
  const billingMode = policy?.billingDayMode === 'ROLLING_24_HOURS' ? 'Chu kỳ 24 giờ' : 'Ngày lịch';
  return {
    id: order.orderCode || order.id,
    status: order.status,
    version: order.version,
    customer: order.contactName ?? order.customer?.user?.displayName ?? 'Khách hàng',
    phone: order.contactPhone ?? order.customer?.user?.phone ?? '',
    branch,
    pickup: formatDate(order.plannedStartAt),
    returnAt: formatDate(order.plannedDueAt),
    returnedAt: order.returnedAt ?? undefined,
    apiPlannedStartAt: order.plannedStartAt,
    apiPlannedDueAt: order.plannedDueAt,
    advanceDepositVnd:
      order.advanceDepositVnd == null ? undefined : Number(order.advanceDepositVnd),
    discountVnd: numberValue(order.promotionDiscountVnd),
    promotionCode: order.promotion?.code,
    depositHoldUntil: order.depositHoldUntil ?? undefined,
    refundUpdatedAt: refundUpdatedAt ? formatDate(refundUpdatedAt) : undefined,
    refundPendingAmount,
    dayPolicy: policy
      ? billingMode === 'Chu kỳ 24 giờ'
        ? 'Tính theo mỗi 24 giờ từ giờ nhận'
        : 'Tính theo ngày lịch'
      : 'Chưa có dữ liệu chính sách của đơn',
    items,
    apiPayments: (order.payments ?? []).map((payment) => ({
      purpose: payment.purpose,
      amount: numberValue(payment.amountVnd),
      status: payment.status,
      method: payment.method,
      transactionReference: payment.transactionReference,
      checkoutUrl: payment.checkoutUrl,
      qrCode: payment.qrCode,
      expiresAt: payment.expiresAt,
    })),
    money: [
      collected('Tiền thuê', 'RENTAL', rental),
      collected('Tiền cọc', 'DEPOSIT', deposit, numberValue(order.advanceDepositVnd)),
      {
        label: order.status === 'CANCELLED' ? 'Phí hủy' : 'Phụ phí',
        amount: extra,
        status:
          order.status === 'CANCELLED'
            ? extra > 0
              ? 'Đã khấu trừ'
              : 'Miễn phí'
            : extraFeeStatus(extra, depositDeduction, paidFor('EXTRA'), pendingFor('EXTRA')),
        tone: extra > 0 ? 'warning' : 'neutral',
      },
      {
        label: 'Đã hoàn',
        amount: refunded,
        status: refundStatus,
        tone: refundPending || refundFailed ? 'warning' : 'info',
      },
    ],
    feeNote: feeNote(order, extra, depositDeduction),
    history: (order.events ?? []).map(
      (event) => formatDate(event.occurredAt) + ' · ' + (event.eventType ?? 'Cập nhật đơn'),
    ),
    note: order.customerNote ?? '',
    eligibleUnits: [],
  };
}
function enrichOrder(order: ApiOrder, availableUnits: AvailableOrderUnit[]) {
  const mapped = mapOrder(order);
  mapped.eligibleUnits = availableUnits.map((unit) => ({
    code: unit.unitCode,
    variant: unit.variantLabel,
    apiVariantId: unit.variantId,
    status: 'READY',
    availableAtFixturePeriod: true,
  }));
  orderRefs.set(mapped.id, {
    id: order.id,
    itemIds: (order.items ?? []).map((item) => item.id),
    itemVariantIds: (order.items ?? []).map((item) => item.variantId ?? ''),
    version: order.version,
  });
  unitRefs.set(mapped.id, new Map(availableUnits.map((unit) => [unit.unitCode, unit.id])));
  unitVariantRefs.set(
    mapped.id,
    new Map(availableUnits.map((unit) => [unit.unitCode, unit.variantId])),
  );
  return mapped;
}
async function availableForOrder(order: ApiOrder) {
  const branchId = order.pickupBranch?.id;
  const items = order.items ?? [];
  if (!items.length) return [];
  if (!branchId)
    throw new ApiClientError(
      422,
      'ORDER_BRANCH_MISSING',
      'Đơn chưa xác định được chi nhánh nhận; cần tải lại dữ liệu đơn trước khi phân công.',
    );
  if (items.some((item) => !item.variantId))
    throw new ApiClientError(
      422,
      'ORDER_VARIANT_MISSING',
      'Đơn có bộ chưa xác định biến thể; cần tải lại dữ liệu đơn trước khi phân công.',
    );
  const variantsInOrder = new Map<string, string>();
  for (const item of items) {
    const variantId = item.variantId!;
    const label = [
      item.variant?.model?.name,
      item.variant?.sizeCode,
      colorLabel(item.variant?.colorCode),
    ]
      .filter(Boolean)
      .join(' · ');
    variantsInOrder.set(variantId, label || 'Biến thể');
  }
  const start = new Date(order.plannedStartAt).toISOString();
  const due = new Date(order.plannedDueAt).toISOString();
  const available = await Promise.all(
    [...variantsInOrder].map(async ([variantId, variantLabel]) => {
      const query = new URLSearchParams({
        variantId,
        pickupBranchId: branchId,
        plannedStartAt: start,
        plannedDueAt: due,
      });
      const result = await request<{ available: boolean; units: ApiUnit[] }>(
        '/api/v1/rentals/availability?' + query.toString(),
      );
      return result.units.map((unit) => ({ ...unit, variantId, variantLabel }));
    }),
  );
  return available.flat();
}
export async function listOrders(options: { loadPendingAvailability?: boolean } = {}) {
  const orders = await requestAllPages<ApiOrder>(
    '/api/v1/rentals/orders',
    new URLSearchParams({ sortBy: 'createdAt', sortOrder: 'desc' }),
  );
  const loadPendingAvailability = options.loadPendingAvailability ?? true;
  return mapWithConcurrency(orders, 5, async (order) => {
    let availableUnits: AvailableOrderUnit[] = [];
    let availabilityError: string | undefined;
    const pending = order.status === 'PENDING_CONFIRMATION';
    const pickupExpired = pending && Date.parse(order.plannedStartAt) <= Date.now();
    const quoteExpired =
      pending && !!order.quoteExpiresAt && Date.parse(order.quoteExpiresAt) <= Date.now();
    if (loadPendingAvailability && pending && !pickupExpired && !quoteExpired) {
      try {
        availableUnits = await availableForOrder(order);
      } catch (error) {
        availabilityError =
          error instanceof Error
            ? error.message
            : 'Không tải được bộ khả dụng. Hãy thử tải lại trước khi xác nhận đơn.';
      }
    }
    const mapped = enrichOrder(order, availableUnits);
    if (pickupExpired) mapped.pickupExpired = true;
    if (quoteExpired) mapped.quoteExpired = true;
    if (availabilityError) mapped.availabilityError = availabilityError;
    return mapped;
  });
}
function customerOrderFromOrder(order: Order, customerCode: string): CustomerOrder {
  const rental = order.money.find((line) => line.label === 'Tiền thuê');
  const deposit = order.money.find((line) => line.label === 'Tiền cọc');
  const extra = order.money.find((line) => line.label === 'Phụ phí' || line.label === 'Phí hủy');
  const refund = order.money.find((line) => line.label === 'Đã hoàn');
  return {
    id: order.id,
    customerCode,
    status: order.status,
    branch: order.branch,
    pickup: order.pickup,
    pickupAt: order.apiPlannedStartAt,
    due: order.returnAt,
    dueAt: order.apiPlannedDueAt,
    costume: order.items[0]?.costume ?? 'Trang phục',
    variant: order.items[0]?.variant ?? '',
    returnedAt: order.returnedAt,
    items: order.items.map((item) => ({
      costume: item.costume,
      variant: item.variant,
      variantId: item.apiVariantId,
    })),
    rental: rental?.amount ?? 0,
    deposit: deposit?.amount ?? 0,
    advanceDepositVnd: order.advanceDepositVnd,
    discountVnd: order.discountVnd,
    promotionCode: order.promotionCode,
    note: order.note,
    depositHoldUntil: order.depositHoldUntil,
    extra: extra?.amount ?? 0,
    extraStatus: extra?.status,
    extraNote: order.feeNote,
    refund: refund?.amount ?? 0,
    rentalStatus: rental?.status ?? 'Chưa có dữ liệu',
    depositStatus: deposit?.status ?? 'Chưa có dữ liệu',
    refundStatus: refund?.status ?? 'Chưa có dữ liệu',
    refundUpdatedAt: order.refundUpdatedAt,
    refundPendingAmount: order.refundPendingAmount,
    returnStatus:
      order.status === 'ACTIVE'
        ? 'Đang thuê'
        : order.status === 'RETURN_INSPECTION'
          ? 'Đã trả, studio đang kiểm tra'
          : order.status === 'COMPLETED'
            ? 'Đã trả, đã quyết toán'
            : ['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(order.status)
              ? ''
              : 'Chưa nhận đồ',
    history: order.history,
    canCancel: [
      'PENDING_CONFIRMATION',
      'PENDING_DEPOSIT',
      'CONFIRMED',
      'PREPARING',
      'READY_FOR_PICKUP',
    ].includes(order.status),
    version: order.version,
    apiPayments: order.apiPayments,
  };
}
export async function listCustomerOrders(): Promise<CustomerOrder[]> {
  const [orders, profile] = await Promise.all([
    listOrders({ loadPendingAvailability: false }),
    request<{ customerCode: string }>('/api/v1/customers/me'),
  ]);
  return orders.map((order) => customerOrderFromOrder(order, profile.customerCode));
}
const orderEventLabels: Record<string, string> = {
  ORDER_CREATED: 'Tạo đơn',
  ORDER_UPDATED: 'Cập nhật đơn',
  ORDER_CONFIRMED: 'Studio xác nhận đơn',
  PREPARATION_STARTED: 'Bắt đầu chuẩn bị đồ',
  ORDER_READY: 'Đồ đã sẵn sàng để nhận',
  PICKED_UP: 'Khách đã nhận đồ',
  PARTIAL_RETURNED: 'Khách trả một phần đồ',
  RETURNED: 'Khách đã trả đồ',
  RETURN_ASSESSED: 'Studio kiểm tra xong đồ trả',
  ORDER_EXTENDED: 'Gia hạn thời gian thuê',
  ORDER_COMPLETED: 'Hoàn tất đơn',
  CANCELLED: 'Hủy đơn',
  REJECTED: 'Studio từ chối đơn',
  NO_SHOW: 'Khách không đến nhận',
};
/** Lịch sử đơn lấy từ route sự kiện riêng (đơn thuê không kèm sự kiện), cũ nhất lên trước. */
export async function listOrderHistory(orderCode: string): Promise<string[]> {
  const orderId = orderRefs.get(orderCode)?.id;
  if (!orderId) return [];
  const result = await request<{
    items: {
      occurredAt: string;
      eventType: string;
      metadataJson?: { reason?: unknown } | null;
    }[];
  }>(`/api/v1/rentals/orders/${encodeURIComponent(orderId)}/events?page=1&pageSize=100`);
  return [...result.items].reverse().map((event) => {
    const reason = event.metadataJson?.reason;
    return [
      formatDate(event.occurredAt),
      orderEventLabels[event.eventType] ?? 'Cập nhật đơn',
      typeof reason === 'string' && reason.trim() ? `Lý do: ${reason.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  });
}
export async function getCustomerOrderEndReason(orderCode: string): Promise<string | undefined> {
  const orderId = orderRefs.get(orderCode)?.id;
  if (!orderId) return undefined;
  const result = await request<{
    items: {
      eventType: string;
      metadataJson?: { reason?: unknown } | null;
    }[];
  }>(`/api/v1/rentals/orders/${encodeURIComponent(orderId)}/events?page=1&pageSize=1`);
  const event = result.items[0];
  if (!event || !['REJECTED', 'CANCELLED', 'NO_SHOW'].includes(event.eventType)) return undefined;
  const reason = event.metadataJson?.reason;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
}
export async function listActiveRentals(branchName?: string): Promise<ActiveUnit[]> {
  const query = new URLSearchParams({
    page: '1',
    pageSize: '100',
    sortBy: 'plannedDueAt',
    sortOrder: 'asc',
  });
  if (branchName && !branchIds.has(branchName)) await listBranches();
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchId) query.set('branchId', branchId);
  const page = await requestAllPages<ApiActiveRental>('/api/v1/inventory/active-rentals', query);
  return page.flatMap((item) => {
    const unitCode = item.unit?.unitCode;
    if (!unitCode) return [];
    const due = new Date(item.order.plannedDueAt);
    return [
      {
        barcode: unitCode,
        costume: item.unit?.variant?.model?.name ?? 'Trang phục',
        variant: [item.unit?.variant?.sizeCode, colorLabel(item.unit?.variant?.colorCode)]
          .filter(Boolean)
          .join(' / '),
        customer: item.order.contactName ?? item.order.customer?.user?.displayName ?? 'Khách hàng',
        phone: item.order.contactPhone ?? item.order.customer?.user?.phone ?? '',
        orderId: item.order.orderCode,
        pickedUp: formatDate(item.order.plannedStartAt),
        due: formatDate(item.order.plannedDueAt),
        overdue: due.getTime() < Date.now(),
        branch: item.order.pickupBranch?.name ?? 'Chi nhánh chưa xác định',
        accessories: [],
      },
    ];
  });
}
export async function getOrder(orderId: string) {
  const order = await request<ApiOrder>('/api/v1/rentals/orders/' + encodeURIComponent(orderId));
  return enrichOrder(order, await availableForOrder(order));
}
function resolveBookingVariant(line: { costumeId: string; variant: string }) {
  const variant =
    variants.get(line.variant) ??
    [...variants.values()].find(
      (entry) =>
        entry.modelId === line.costumeId &&
        (entry.variantCode === line.variant ||
          `${entry.sizeCode} / ${entry.colorCode}` === line.variant),
    );
  return variant?.modelId === line.costumeId ? variant : undefined;
}

interface ApiCart {
  version: number;
  pickupBranchId: string | null;
  pickupBranchName: string | null;
  plannedStartAt: string | null;
  plannedDueAt: string | null;
  items: {
    variantId: string;
    variantCode: string;
    modelId: string;
    modelName: string;
    sizeCode: string;
    colorCode: string;
    quantity: number;
    active: boolean;
  }[];
}
function mapCart(cart: ApiCart): CartState {
  if (cart.pickupBranchId && cart.pickupBranchName)
    branchIds.set(cart.pickupBranchName, cart.pickupBranchId);
  return {
    version: cart.version,
    ...(cart.pickupBranchName &&
      cart.plannedStartAt &&
      cart.plannedDueAt && {
        schedule: {
          branch: cart.pickupBranchName,
          pickup: toDateTimeLocal(cart.plannedStartAt),
          returnAt: toDateTimeLocal(cart.plannedDueAt),
        },
      }),
    lines: cart.items.map((item) => ({
      variantId: item.variantId,
      costumeId: item.modelId,
      variant: item.variantCode,
      quantity: item.quantity,
      name: item.modelName,
      label: `${item.sizeCode} / ${colorLabel(item.colorCode)}`,
      active: item.active,
    })),
  };
}
async function cartScheduleBody(schedule: CartSchedule) {
  if (!branchIds.has(schedule.branch)) await listBranches();
  const pickupBranchId = branchIds.get(schedule.branch);
  if (!pickupBranchId)
    throw new ApiClientError(409, 'BRANCH_UNAVAILABLE', apiErrorMessage(409, 'BRANCH_UNAVAILABLE'));
  return {
    pickupBranchId,
    plannedStartAt: new Date(schedule.pickup).toISOString(),
    plannedDueAt: new Date(schedule.returnAt).toISOString(),
  };
}
const cartItemBody = ({ variantId, quantity }: CartLine) => ({ variantId, quantity });

export const cartApi: CartApi = {
  async get() {
    return mapCart(await request<ApiCart>('/api/v1/cart'));
  },
  async add(line, mode) {
    return mapCart(
      await request<ApiCart>('/api/v1/cart/items', {
        method: 'POST',
        body: JSON.stringify({
          ...cartItemBody(line),
          mode,
        }),
      }),
    );
  },
  async replace(cart) {
    return mapCart(
      await request<ApiCart>('/api/v1/cart', {
        method: 'PUT',
        // The last edit is sent while the page is closing.
        keepalive: true,
        body: JSON.stringify({
          expectedVersion: cart.version,
          schedule: cart.schedule ? await cartScheduleBody(cart.schedule) : null,
          items: cart.lines.map(cartItemBody),
        }),
      }),
    );
  },
  async merge(cart) {
    // A branch that has closed must not stop the chosen costumes from reaching the account.
    const schedule =
      cart.schedule &&
      (await cartScheduleBody(cart.schedule).catch((error: unknown) => {
        if (error instanceof ApiClientError && error.code === 'BRANCH_UNAVAILABLE')
          return undefined;
        throw error;
      }));
    const merged = await request<{
      cart: ApiCart;
      skipped: { variantId: string; reason: 'LIMIT' | 'INACTIVE' }[];
    }>('/api/v1/cart/merge', {
      method: 'POST',
      body: JSON.stringify({ ...(schedule && { schedule }), items: cart.lines.map(cartItemBody) }),
    });
    return { cart: mapCart(merged.cart), skipped: merged.skipped };
  },
};

export async function getQuote(
  draft: BookingDraft,
  options: {
    customerCode?: string;
    channel?: string;
    promotionCode?: string;
    publicEstimate?: boolean;
  } = {},
): Promise<QuoteSnapshot> {
  if (!branchIds.has(draft.branch)) await listBranches();
  const branchId = branchIds.get(draft.branch);
  const requestedLines = bookingItems(draft);
  const selectedVariants = requestedLines.map(resolveBookingVariant);
  const totalQuantity = requestedLines.reduce((sum, line) => sum + line.quantity, 0);
  if (
    !branchId ||
    selectedVariants.some((variant) => !variant) ||
    requestedLines.length === 0 ||
    totalQuantity < 1 ||
    totalQuantity > 50 ||
    requestedLines.some((line) => !Number.isInteger(line.quantity) || line.quantity < 1)
  )
    throw new ApiClientError(422, 'API_CONTEXT_MISSING', 'Cần tải lại chi nhánh và mẫu trang phục');
  const variantIds = requestedLines.flatMap((line, index) =>
    Array.from({ length: line.quantity }, () => selectedVariants[index]!.id),
  );
  const customerUserId = options.publicEstimate
    ? undefined
    : options.customerCode
      ? customerRefs.get(options.customerCode)?.userId
      : (await currentUser()).id;
  if (!customerUserId && !options.publicEstimate)
    throw new ApiClientError(
      422,
      'CUSTOMER_CONTEXT_MISSING',
      'Hãy tải lại danh sách và chọn hồ sơ khách hợp lệ.',
    );
  const channel = options.channel ?? 'ONLINE';
  const promotionCode = options.promotionCode?.trim().toUpperCase();
  const response = await request<ApiQuote>(
    options.publicEstimate ? '/api/v1/public/rental-estimate' : '/api/v1/rentals/quotes',
    {
      method: 'POST',
      body: JSON.stringify({
        ...(customerUserId ? { customerUserId } : {}),
        pickupBranchId: branchId,
        ...(options.publicEstimate ? {} : { channel }),
        plannedStartAt: new Date(draft.pickup).toISOString(),
        plannedDueAt: new Date(draft.returnAt).toISOString(),
        ...(!options.publicEstimate && promotionCode ? { promotionCode } : {}),
        items: variantIds.map((variantId) => ({ variantId, accessories: [] })),
      }),
    },
  );
  const quoteId = 'api-quote-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36));
  const pricePerDay = numberValue(response.items[0]?.dailyRentalPriceVnd);
  const billingMode =
    response.policy.billingDayMode === 'ROLLING_24_HOURS' ? 'chu kỳ 24 giờ' : 'ngày lịch';
  if (customerUserId)
    quoteRefs.set(quoteId, {
      variantIds,
      branchId,
      customerUserId,
      channel,
      promotionCode: response.promotion?.code,
      pickup: draft.pickup,
      returnAt: draft.returnAt,
    });
  return {
    id: quoteId,
    expiresAt: formatDate(response.quoteExpiresAt),
    expiresAtIso: response.quoteExpiresAt,
    daysLabel: response.period.billableDays + ' ngày · ' + billingMode,
    pricePerDay,
    quantity: totalQuantity,
    available: response.available,
    lines: response.items.map((line) => {
      const variant = selectedVariants.find((entry) => entry?.id === line.variantId);
      return {
        variantId: line.variantId,
        variantLabel: variant
          ? `${variant.model?.name ?? variant.variantCode} · ${variant.sizeCode} / ${colorLabel(variant.colorCode)}`
          : 'Biến thể',
        quantity: variantIds.filter((id) => id === line.variantId).length,
        availableUnits: line.availableUnits,
        pricePerDay: numberValue(line.dailyRentalPriceVnd),
        rental: numberValue(line.rentalAmountVnd),
        deposit: numberValue(line.depositAmountVnd),
      };
    }),
    // Show the rental before discount: the screens list the discount as its own line.
    rental: numberValue(response.subtotalVnd),
    deposit: numberValue(response.depositVnd),
    advanceDepositVnd:
      response.advanceDepositVnd == null ? undefined : Number(response.advanceDepositVnd),
    discount: numberValue(response.discountVnd),
    promotionCode: response.promotion?.code,
    amountDueAtPickup: numberValue(response.totalDueVnd),
    policy:
      response.policy.billingDayMode === 'ROLLING_24_HOURS'
        ? 'Tính theo mỗi 24 giờ từ giờ nhận'
        : 'Tính theo ngày lịch',
    policyVersionId: response.policy.id,
    lateGraceMinutes: response.policy.lateGraceMinutes ?? 0,
    lateFeePercentPerDay: Number(response.policy.lateFeePercentPerDay ?? 0),
    freeCancelBeforeHours: response.policy.freeCancelBeforeHours,
    lateCancelFeePercent:
      response.policy.lateCancelFeePercent == null
        ? undefined
        : Number(response.policy.lateCancelFeePercent),
  };
}
export async function createOrder(
  draft: BookingDraft,
  quote: QuoteSnapshot,
  assignedUnits?: { code: string; id: string; variantId: string }[],
  onlineDeposit = false,
) {
  if (hasPendingRentalOrder())
    throw new ApiClientError(
      409,
      'PENDING_RENTAL_ORDER',
      'Lần gửi trước chưa rõ kết quả. Hãy kiểm tra yêu cầu đó trước khi gửi yêu cầu khác.',
    );
  const reference = quoteRefs.get(quote.id);
  const variantIds = reference?.variantIds;
  const branchId = reference?.branchId;
  const customerUserId = reference?.customerUserId;
  const channel = reference?.channel ?? 'ONLINE';
  if (!variantIds?.length || !branchId || !customerUserId)
    throw new ApiClientError(
      422,
      'API_CONTEXT_MISSING',
      'Thiếu khách, mẫu hoặc chi nhánh; hãy tải lại báo giá.',
    );
  if (!quote.policyVersionId || !quote.lines?.length)
    throw new ApiClientError(422, 'QUOTE_CONTEXT_MISSING', 'Hãy tải lại báo giá trước khi gửi.');
  const currentIds = bookingItems(draft).flatMap((line) => {
    const variant = resolveBookingVariant(line);
    return Array.from({ length: line.quantity }, () => variant?.id);
  });
  if (
    quote.available === false ||
    reference?.pickup !== draft.pickup ||
    reference?.returnAt !== draft.returnAt ||
    currentIds.length !== variantIds.length ||
    currentIds.some((id, index) => id !== variantIds[index])
  )
    throw new ApiClientError(
      409,
      'QUOTE_STALE',
      'Lựa chọn đã thay đổi. Hãy tải lại báo giá trước khi gửi.',
    );
  const clientRequestId = crypto.randomUUID();
  const body = JSON.stringify({
    clientRequestId,
    customerUserId,
    pickupBranchId: branchId,
    channel,
    ...(onlineDeposit && { onlineDeposit: true }),
    ...(draft.fromCart && { fromCart: true }),
    plannedStartAt: new Date(draft.pickup).toISOString(),
    plannedDueAt: new Date(draft.returnAt).toISOString(),
    customerNote: draft.note || undefined,
    contactName: draft.name.trim(),
    contactPhone: draft.phone.trim(),
    expectedQuote: {
      policyVersionId: quote.policyVersionId,
      subtotalVnd: quote.rental,
      depositVnd: quote.deposit,
      ...(onlineDeposit && { advanceDepositVnd: quote.advanceDepositVnd }),
      discountVnd: quote.discount,
      totalDueVnd: quote.amountDueAtPickup,
      items: quote.lines.map((line) => ({
        variantId: line.variantId,
        dailyRentalPriceVnd: line.pricePerDay,
        depositAmountVnd: line.deposit,
      })),
    },
    promotionCode: reference.promotionCode,
    items: variantIds.map((variantId) => ({ variantId, accessories: [] })),
  });
  const pending: PendingRentalOrder = {
    clientRequestId,
    customerUserId,
    body,
    summary: {
      branch: draft.branch,
      pickup: draft.pickup,
      returnAt: draft.returnAt,
      quantity: variantIds.length,
    },
  };
  try {
    window.sessionStorage.setItem(pendingRentalOrderKey, JSON.stringify(pending));
  } catch {
    throw new ApiClientError(
      0,
      'BOOKING_STORAGE_UNAVAILABLE',
      'Trình duyệt chưa thể lưu lần gửi. Hãy bật lưu trữ phiên hoặc thử trình duyệt khác.',
    );
  }
  let created: ApiOrder;
  try {
    created = await request<ApiOrder>('/api/v1/rentals/orders', {
      method: 'POST',
      body,
    });
  } catch (error) {
    clearPendingRentalOrderOnDefiniteFailure(error);
    throw error;
  }
  clearPendingRentalOrder();
  quoteRefs.delete(quote.id);
  const orderCode = rememberCreatedOrder(created, variantIds);
  if (assignedUnits?.length) {
    unitRefs.set(orderCode, new Map(assignedUnits.map((unit) => [unit.code, unit.id])));
    unitVariantRefs.set(
      orderCode,
      new Map(assignedUnits.map((unit) => [unit.code, unit.variantId])),
    );
  }
  return orderCode;
}

const pendingRentalOrderKey = 'costume-rental.pending-order.v1';
interface PendingRentalOrder {
  clientRequestId: string;
  customerUserId: string;
  body: string;
  summary: { branch: string; pickup: string; returnAt: string; quantity: number };
}
export interface RecoveredRentalOrder {
  code: string;
  branch: string;
  pickup: string;
  returnAt: string;
  quantity: number;
  onlineDeposit?: true;
}
function readPendingRentalOrder(): PendingRentalOrder | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const value: unknown = JSON.parse(
      window.sessionStorage.getItem(pendingRentalOrderKey) ?? 'null',
    );
    if (!value || typeof value !== 'object') return undefined;
    const pending = value as Partial<PendingRentalOrder>;
    if (
      !pending.clientRequestId ||
      !pending.customerUserId ||
      !pending.body ||
      !pending.summary ||
      typeof pending.summary.branch !== 'string' ||
      typeof pending.summary.pickup !== 'string' ||
      typeof pending.summary.returnAt !== 'string' ||
      typeof pending.summary.quantity !== 'number'
    )
      return undefined;
    return pending as PendingRentalOrder;
  } catch {
    return undefined;
  }
}
export function hasPendingRentalOrder() {
  return Boolean(readPendingRentalOrder());
}
export function pendingRentalSummary() {
  return readPendingRentalOrder()?.summary;
}
function clearPendingRentalOrder() {
  try {
    window.sessionStorage.removeItem(pendingRentalOrderKey);
  } catch {
    /* No browser storage. */
  }
}
function clearPendingRentalOrderOnDefiniteFailure(error: unknown) {
  if (
    error instanceof ApiClientError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 408, 429].includes(error.status)
  )
    clearPendingRentalOrder();
}
function rememberCreatedOrder(created: ApiOrder, variantIds?: string[]) {
  const orderCode = created.orderCode || created.id;
  orderRefs.set(orderCode, {
    id: created.id,
    itemIds: (created.items ?? []).map((item) => item.id),
    itemVariantIds: (created.items ?? []).map(
      (item, index) => item.variantId ?? variantIds?.[index] ?? '',
    ),
    version: created.version,
  });
  return orderCode;
}
export async function recoverPendingRentalOrder(): Promise<RecoveredRentalOrder | undefined> {
  const pending = readPendingRentalOrder();
  if (!pending) return undefined;
  const identity = await currentUser();
  if (identity.id !== pending.customerUserId) {
    clearPendingRentalOrder();
    throw new ApiClientError(
      409,
      'PENDING_ORDER_ACCOUNT_CHANGED',
      'Lần gửi trước thuộc tài khoản khác. Hãy mở Đơn của tôi trong tài khoản đó để kiểm tra.',
    );
  }
  let order: ApiOrder;
  try {
    order = await request<ApiOrder>(
      `/api/v1/rentals/orders/by-request/${encodeURIComponent(pending.clientRequestId)}`,
    );
  } catch (error) {
    if (!(error instanceof ApiClientError && error.status === 404)) throw error;
    try {
      order = await request<ApiOrder>('/api/v1/rentals/orders', {
        method: 'POST',
        body: pending.body,
      });
    } catch (retryError) {
      clearPendingRentalOrderOnDefiniteFailure(retryError);
      throw retryError;
    }
  }
  clearPendingRentalOrder();
  return {
    code: rememberCreatedOrder(order),
    branch: order.pickupBranch?.name ?? pending.summary.branch,
    pickup: formatDate(order.plannedStartAt),
    returnAt: formatDate(order.plannedDueAt),
    quantity: order.items?.length ?? pending.summary.quantity,
    ...(order.advanceDepositVnd != null && { onlineDeposit: true as const }),
  };
}
export async function confirmOrder(orderCode: string, version: number, unitCodes: string[]) {
  const reference = orderRefs.get(orderCode);
  if (!reference)
    throw new ApiClientError(422, 'UNIT_CONTEXT_MISSING', 'Chưa tải đủ mã bộ để xác nhận đơn');
  const units = unitRefs.get(orderCode);
  const unitVariants = unitVariantRefs.get(orderCode);
  const remainingItems = reference.itemIds.map((id, index) => ({
    id,
    variantId: reference.itemVariantIds[index],
  }));
  const allocations = unitCodes.map((code) => {
    const variantId = unitVariants?.get(code);
    const itemIndex = remainingItems?.findIndex((item) => item.variantId === variantId) ?? -1;
    if (!remainingItems || itemIndex < 0)
      return { orderItemId: undefined, unitId: units?.get(code) };
    const [item] = remainingItems.splice(itemIndex, 1);
    return { orderItemId: item.id, unitId: units?.get(code) };
  });
  if (
    allocations.length !== reference.itemIds.length ||
    allocations.some((item) => !item.orderItemId || !item.unitId) ||
    (remainingItems?.length ?? 0) > 0
  )
    throw new ApiClientError(422, 'UNIT_CONTEXT_MISSING', 'Chưa tải đủ mã bộ để xác nhận đơn');
  return request<ApiOrder>(
    '/api/v1/rentals/orders/' + encodeURIComponent(reference.id) + '/confirm',
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: reference.version ?? version, allocations }),
    },
  );
}
export async function listRentalAvailability(
  variantId: string,
  branchName: string,
  plannedStartAt: string,
  plannedDueAt: string,
): Promise<Unit[]> {
  if (!branchIds.has(branchName)) await listBranches();
  if (!variants.has(variantId)) await listCatalog();
  const pickupBranchId = branchIds.get(branchName);
  const variant = variants.get(variantId);
  if (!pickupBranchId || !variant)
    throw new ApiClientError(
      422,
      'API_CONTEXT_MISSING',
      'Hãy tải lại mẫu trang phục và chi nhánh.',
    );
  const query = new URLSearchParams({
    variantId,
    pickupBranchId,
    plannedStartAt: new Date(plannedStartAt).toISOString(),
    plannedDueAt: new Date(plannedDueAt).toISOString(),
  });
  const result = await request<{ available: boolean; units: ApiUnit[] }>(
    '/api/v1/rentals/availability?' + query.toString(),
  );
  return result.units.map((unit) => ({
    apiId: unit.id,
    barcode: unit.unitCode,
    variantCode: variant.variantCode,
    model: variant.model?.name ?? 'Trang phục',
    variant: [variant.sizeCode, colorLabel(variant.colorCode)].filter(Boolean).join(' / '),
    branch: branchName,
    status: 'READY',
    condition: unit.conditionGrade ?? 'UNINSPECTED',
    available: true,
    blocks: [],
    history: [],
  }));
}
function orderReference(orderCode: string) {
  const reference = orderRefs.get(orderCode);
  if (!reference)
    throw new ApiClientError(422, 'ORDER_CONTEXT_MISSING', 'Chưa tải đủ thông tin đơn');
  return reference;
}
async function orderVersionAction(orderCode: string, version: number, action: 'prepare' | 'ready') {
  const reference = orderReference(orderCode);
  return request<ApiOrder>(
    '/api/v1/rentals/orders/' + encodeURIComponent(reference.id) + '/' + action,
    { method: 'POST', body: JSON.stringify({ expectedVersion: version }) },
  );
}
export async function prepareOrder(orderCode: string, version: number) {
  return orderVersionAction(orderCode, version, 'prepare');
}
export async function readyOrder(orderCode: string, version: number) {
  return orderVersionAction(orderCode, version, 'ready');
}
/**
 * The staff UI presents preparation and ready-for-pickup as one operational step,
 * while the API keeps them as two optimistic-concurrency transitions. Chain them
 * here so the UI always carries the version returned by the first transition.
 */
export async function prepareAndReadyOrder(orderCode: string, version: number) {
  const prepared = await prepareOrder(orderCode, version);
  return readyOrder(orderCode, prepared.version);
}
export async function rejectOrder(orderCode: string, version: number, reason: string) {
  const reference = orderReference(orderCode);
  return request<ApiOrder>(
    '/api/v1/rentals/orders/' + encodeURIComponent(reference.id) + '/reject',
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: version, reason }),
    },
  );
}
export type CancellationSource = 'CUSTOMER' | 'STUDIO';
export interface CancellationPreview {
  version: number;
  paidVnd: string;
  feeVnd: string;
  refundVnd: string;
  refundSlaBusinessDays?: number | null;
}

export async function previewOrderCancellation(orderCode: string, source: CancellationSource) {
  const reference = orderReference(orderCode);
  return request<CancellationPreview>(
    `/api/v1/rentals/orders/${encodeURIComponent(reference.id)}/cancellation?source=${source}`,
  );
}

export async function cancelOrder(
  orderCode: string,
  version: number,
  reason: string,
  options?: {
    source: CancellationSource;
    expectedCancellation: Pick<CancellationPreview, 'feeVnd' | 'refundVnd'>;
  },
) {
  const reference = orderReference(orderCode);
  return request<ApiOrder>(
    '/api/v1/rentals/orders/' + encodeURIComponent(reference.id) + '/cancel',
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: version, reason, ...options }),
    },
  );
}
export async function reschedulePendingOrder(
  orderCode: string,
  expectedVersion: number,
  plannedStartAt: string,
  plannedDueAt: string,
) {
  const reference = orderReference(orderCode);
  return request<ApiOrder>(`/api/v1/rentals/orders/${encodeURIComponent(reference.id)}/schedule`, {
    method: 'PATCH',
    body: JSON.stringify({
      expectedVersion,
      plannedStartAt: new Date(plannedStartAt).toISOString(),
      plannedDueAt: new Date(plannedDueAt).toISOString(),
    }),
  });
}
export interface ExtensionPreview {
  version: number;
  newDueAt: string;
  itemCount: number;
  additionalFeeVnd: string;
}

export async function previewOrderExtension(orderCode: string, newDueAt: string) {
  const { id } = orderReference(orderCode);
  const query = new URLSearchParams({ newDueAt: new Date(newDueAt).toISOString() });
  return request<ExtensionPreview>(
    `/api/v1/rentals/orders/${encodeURIComponent(id)}/extension?${query}`,
    { cache: 'no-store' },
  );
}

export async function extendOrder(
  orderCode: string,
  expectedVersion: number,
  newDueAt: string,
  reason: string,
) {
  const reference = orderReference(orderCode);
  return request<ApiOrder>(
    '/api/v1/rentals/orders/' + encodeURIComponent(reference.id) + '/extend',
    {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion,
        newDueAt: new Date(newDueAt).toISOString(),
        reason,
      }),
    },
  );
}
export async function cancelCustomerOrder(orderCode: string, version: number, reason: string) {
  await cancelOrder(orderCode, version, reason);
  const updated = (await listCustomerOrders()).find((order) => order.id === orderCode);
  if (!updated)
    throw new ApiClientError(404, 'RENTAL_ORDER_NOT_FOUND', 'Không tìm thấy đơn vừa hủy');
  return updated;
}
function localDateKey(value: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value);
}
export async function listDashboardTasks(branchName?: string): Promise<QueueTask[]> {
  if (branchName && !branchIds.has(branchName)) await listBranches();
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  const statuses: ApiOrder['status'][] = [
    'PENDING_CONFIRMATION',
    'CONFIRMED',
    'PREPARING',
    'READY_FOR_PICKUP',
    'ACTIVE',
    'RETURN_INSPECTION',
  ];
  const ordersByStatus = await Promise.all(
    statuses.map(async (status) => {
      const orders: ApiOrder[] = [];
      let pageNumber = 1;
      let totalPages = 1;
      while (pageNumber <= totalPages) {
        const query = new URLSearchParams({
          page: String(pageNumber),
          pageSize: '100',
          sortBy: 'plannedDueAt',
          sortOrder: 'asc',
          status,
        });
        if (branchId) query.set('pickupBranchId', branchId);
        const page = await request<Page<ApiOrder>>('/api/v1/rentals/orders?' + query.toString());
        orders.push(...page.items);
        totalPages = page.pagination?.totalPages ?? 1;
        pageNumber += 1;
      }
      return orders;
    }),
  );
  const orders = ordersByStatus.flat();
  const now = new Date();
  const today = localDateKey(now);
  const soon = now.getTime() + 2 * 60 * 60 * 1000;
  return orders.flatMap((order) => {
    const status = order.status;
    const pickupAt = new Date(order.plannedStartAt);
    const dueAt = new Date(order.plannedDueAt);
    const isPending = status === 'PENDING_CONFIRMATION';
    const isPreparing = status === 'CONFIRMED' || status === 'PREPARING';
    const isHandover = isPreparing || status === 'READY_FOR_PICKUP';
    const isActive = status === 'ACTIVE';
    const isInspection = status === 'RETURN_INSPECTION';
    if (!isPending && !isHandover && !isActive && !isInspection) return [];
    // Đồ đã về Studio thì kiểm và quyết toán là việc của hôm nay.
    const taskDate = isInspection ? now : isActive ? dueAt : pickupAt;
    const overdue = isActive && dueAt.getTime() < now.getTime();
    const missedPickup = (isPending || isHandover) && pickupAt.getTime() < now.getTime();
    const taskDay = localDateKey(taskDate);
    const group: QueueTask['group'] =
      overdue || missedPickup
        ? 'Quá hạn'
        : !isInspection && taskDay === today && taskDate.getTime() <= soon
          ? 'Trong 2 giờ tới'
          : taskDay === today
            ? 'Hôm nay'
            : 'Ngày khác';
    const taskType: QueueTask['kind'] = overdue
      ? 'overdue'
      : isPending
        ? 'pending'
        : isHandover
          ? 'handover'
          : isInspection
            ? 'inspection'
            : 'return';
    const branch = order.pickupBranch?.name ?? 'Chi nhánh chưa xác định';
    const firstItem = order.items?.[0];
    const task = overdue
      ? `Đã quá hạn trả từ ${formatDate(order.plannedDueAt)}`
      : missedPickup && isPending
        ? `Đã qua giờ nhận ${formatDate(order.plannedStartAt)} mà chưa duyệt: liên hệ khách để dời lịch hoặc từ chối`
        : missedPickup
          ? `Khách chưa đến nhận (hẹn ${formatDate(order.plannedStartAt)}): gọi khách hoặc ghi không đến`
          : isPending
            ? 'Duyệt yêu cầu và kiểm tra khả dụng'
            : isPreparing
              ? `Chuẩn bị đồ trước giờ nhận ${formatDate(order.plannedStartAt)}`
              : isHandover
                ? `Đồ đã sẵn sàng, giao cho khách lúc ${formatDate(order.plannedStartAt)}`
                : isInspection
                  ? order.returnedAt
                    ? `Khách trả đồ lúc ${formatDate(order.returnedAt)}: kiểm đồ, quyết toán và hoàn cọc`
                    : 'Kiểm đồ khách trả, quyết toán và hoàn cọc'
                  : `Theo dõi hạn trả ${formatDate(order.plannedDueAt)}`;
    return [
      {
        id: order.id,
        orderId: order.orderCode,
        due: formatDate(
          isInspection
            ? (order.returnedAt ?? order.plannedDueAt)
            : isActive
              ? order.plannedDueAt
              : order.plannedStartAt,
        ),
        customer: order.contactName ?? order.customer?.user?.displayName ?? 'Khách hàng',
        phone: order.contactPhone ?? order.customer?.user?.phone ?? '',
        barcode: firstItem?.unit?.unitCode,
        task,
        urgency: overdue ? 'Quá hạn' : group,
        group,
        kind: taskType,
        owner: 'Chưa phân công',
        branch,
        workDate: localDateKey(taskDate),
        status: isPending || isPreparing || isInspection ? 'Cần xử lý' : 'Đang xử lý',
      },
    ];
  });
}
interface ApiPermission {
  id: string;
  code: string;
  module: string;
  action: string;
  scope: Permission['scope'];
  description?: string | null;
}
interface ApiRole {
  id: string;
  roleCode: string;
  name: string;
  actorGroup: Role['group'];
  rolePermissions?: { permission: ApiPermission }[];
}
export async function listRbacRoles(): Promise<Role[]> {
  const [page, permissions] = await Promise.all([
    request<ApiRole[]>('/api/v1/rbac/roles'),
    request<ApiPermission[]>('/api/v1/rbac/permissions'),
  ]);
  page.forEach((role) => roleRefs.set(role.roleCode, role.id));
  permissions.forEach((permission) => permissionRefs.set(permission.code, permission.id));
  return page.map((role) => ({
    apiId: role.id,
    code: role.roleCode,
    name: role.name,
    group: role.actorGroup,
    permissions: (role.rolePermissions ?? []).map(({ permission }) => permission.code),
  }));
}
export async function listRbacPermissions(): Promise<Permission[]> {
  const page = await request<ApiPermission[]>('/api/v1/rbac/permissions');
  page.forEach((permission) => permissionRefs.set(permission.code, permission.id));
  const groups: Record<string, string> = {
    rentals: 'Đơn thuê',
    payments: 'Thanh toán',
    refunds: 'Thanh toán',
    inventory: 'Kho',
    transfers: 'Kho',
    crm: 'CRM',
    branches: 'Quản trị',
    staff: 'Quản trị',
    rbac: 'Quản trị',
    catalog: 'Quản trị',
    reports: 'Quản trị',
    customers: 'CRM',
    policies: 'Quản trị',
    promotions: 'Quản trị',
  };
  const modules: Record<string, string> = {
    ...groups,
    branches: 'Chi nhánh',
    staff: 'Nhân sự',
    rbac: 'Vai trò và quyền',
    catalog: 'Danh mục',
    reports: 'Báo cáo',
    customers: 'Khách hàng',
    policies: 'Chính sách',
    promotions: 'Ưu đãi',
    transfers: 'Điều chuyển',
    refunds: 'Hoàn tiền',
    knowledge: 'Kho tri thức',
    agents: 'Trợ lý vận hành',
  };
  const actions: Record<string, string> = {
    read: 'Xem',
    manage: 'Quản lý',
    create: 'Tạo',
    update: 'Cập nhật',
    confirm: 'Xác nhận',
    prepare: 'Chuẩn bị',
    handover: 'Giao',
    return: 'Nhận trả',
    assessment: 'Đánh giá',
    settlement: 'Quyết toán',
    collect: 'Thu tiền',
    approve: 'Phê duyệt',
  };
  const scopes: Record<string, string> = {
    ALL: 'Toàn hệ thống',
    BRANCH: 'Chi nhánh được phân công',
    OWN: 'Dữ liệu của chính mình',
  };
  return page.map((permission) => ({
    code: permission.code,
    group:
      permission.module === 'rentals' &&
      ['handover', 'return', 'assessment', 'settlement'].includes(permission.action)
        ? 'Giao / trả'
        : (groups[permission.module] ?? permission.module),
    label: `${actions[permission.action] ?? 'Thao tác'} · ${modules[permission.module] ?? 'Chức năng'}`,
    description: `Phạm vi: ${scopes[permission.scope] ?? 'Theo cấu hình quyền'}`,
    scope: permission.scope,
  }));
}
export async function replaceRbacRolePermissions(roleCode: string, permissionCodes: string[]) {
  const roleId = roleRefs.get(roleCode);
  const permissionIds = permissionCodes
    .map((code) => permissionRefs.get(code))
    .filter(Boolean) as string[];
  if (!roleId || permissionIds.length !== permissionCodes.length)
    throw new ApiClientError(422, 'RBAC_CONTEXT_MISSING', 'Chưa tải đủ vai trò và quyền để lưu.');
  return request<ApiRole>(`/api/v1/rbac/roles/${encodeURIComponent(roleId)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ permissionIds }),
  });
}
interface ApiStaff {
  id: string;
  email: string;
  displayName: string;
  status: Employee['accountStatus'];
  accountLinkedToExistingCustomer?: boolean;
  employee?: { employeeCode: string; employmentStatus: Employee['employmentStatus'] } | null;
  roleAssignments?: {
    id: string;
    role: { roleCode: string };
    branch?: { name?: string } | null;
    branchId?: string | null;
  }[];
}
function mapStaff(staff: ApiStaff): Employee {
  const code = staff.employee?.employeeCode ?? staff.id;
  const assignments = new Map<string, string>();
  const mappedAssignments = (staff.roleAssignments ?? []).map((assignment) => {
    const branch = assignment.branch?.name ?? 'Toàn chuỗi';
    assignments.set(`${branch}|${assignment.role.roleCode}`, assignment.id);
    return { branch, roleCode: assignment.role.roleCode };
  });
  staffRefs.set(code, { userId: staff.id, assignments });
  return {
    code,
    employeeCode: staff.employee?.employeeCode,
    name: staff.displayName,
    email: staff.email,
    accountStatus: staff.status,
    accountLinkedToExistingCustomer: staff.accountLinkedToExistingCustomer,
    employmentStatus: staff.employee?.employmentStatus ?? 'ACTIVE',
    assignments: mappedAssignments,
  };
}
export async function listStaff(branchName?: string, search?: string): Promise<Employee[]> {
  if (branchName && !branchIds.has(branchName)) await listBranches();
  const query = new URLSearchParams();
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchId) query.set('branchId', branchId);
  if (search?.trim()) query.set('search', search.trim());
  const page = await requestAllPages<ApiStaff>('/api/v1/staff', query);
  return page.map(mapStaff);
}
export async function saveStaff(employee: Employee) {
  const reference = staffRefs.get(employee.code);
  if (!reference) {
    if (roleRefs.size === 0) await listRbacRoles();
    if (branchIds.size === 0) await listBranches();
    const assignments = employee.assignments.map((assignment) => ({
      roleId: roleRefs.get(assignment.roleCode),
      branchId: assignment.branch === 'Toàn chuỗi' ? null : branchIds.get(assignment.branch),
    }));
    if (
      assignments.some(
        (assignment) =>
          !assignment.roleId ||
          (assignment.branchId === undefined && employee.assignments.length > 0),
      )
    )
      throw new ApiClientError(
        422,
        'STAFF_CONTEXT_MISSING',
        'Chưa tải đủ role hoặc chi nhánh để tạo nhân viên.',
      );
    const created = await request<ApiStaff>('/api/v1/staff', {
      method: 'POST',
      body: JSON.stringify({
        email: employee.email,
        displayName: employee.name,
        employeeCode: employee.employeeCode?.trim() ? employee.employeeCode.trim() : employee.code,
        joinedAt: new Date().toISOString(),
        assignments,
      }),
    });
    return mapStaff(created);
  }
  await request(`/api/v1/staff/${encodeURIComponent(reference.userId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      displayName: employee.name,
      employmentStatus:
        employee.employmentStatus === 'TERMINATED' ? undefined : employee.employmentStatus,
    }),
  });
  const desired = new Map(
    employee.assignments.map((assignment) => [
      `${assignment.branch}|${assignment.roleCode}`,
      assignment,
    ]),
  );
  for (const [key, assignmentId] of reference.assignments) {
    if (!desired.has(key))
      await request(
        `/api/v1/staff/${encodeURIComponent(reference.userId)}/role-assignments/${encodeURIComponent(assignmentId)}`,
        { method: 'DELETE' },
      );
  }

  if (employee.employmentStatus === 'TERMINATED') {
    await request(`/api/v1/staff/${encodeURIComponent(reference.userId)}/terminate`, {
      method: 'POST',
    });
    staffRefs.delete(employee.code);
    return employee;
  }

  if (roleRefs.size === 0) await listRbacRoles();
  if (branchIds.size === 0) await listBranches();
  for (const [key, assignment] of desired) {
    if (reference.assignments.has(key)) continue;
    const roleId = roleRefs.get(assignment.roleCode);
    const branchId = assignment.branch === 'Toàn chuỗi' ? null : branchIds.get(assignment.branch);
    if (!roleId || (branchId === undefined && assignment.branch !== 'Toàn chuỗi'))
      throw new ApiClientError(
        422,
        'STAFF_CONTEXT_MISSING',
        'Chưa tải đủ role hoặc chi nhánh để gán quyền.',
      );
    await request(`/api/v1/staff/${encodeURIComponent(reference.userId)}/role-assignments`, {
      method: 'POST',
      body: JSON.stringify({ roleId, branchId }),
    });
  }
  staffRefs.delete(employee.code);
  return employee;
}
function branchNameById(branchId: string | null | undefined) {
  if (!branchId) return 'Chưa chọn chi nhánh';
  for (const [name, id] of branchIds) if (id === branchId) return name;
  return 'Chi nhánh chưa xác định';
}
function customerFromApi(customer: ApiCustomer): Customer {
  customerRefs.set(customer.customerCode, {
    userId: customer.userId,
    branchId: customer.preferredBranchId ?? undefined,
  });
  return {
    code: customer.customerCode,
    name: customer.displayName,
    phone: customer.phone ?? '',
    email: customer.email ?? '',
    preferredBranch: branchNameById(customer.preferredBranchId),
    history: [],
    interactions: [],
  };
}
export async function listCustomers(branchName?: string, search?: string): Promise<Customer[]> {
  if (branchIds.size === 0 || (branchName && !branchIds.has(branchName))) await listBranches();
  const query = new URLSearchParams();
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchId) query.set('branchId', branchId);
  if (search?.trim()) query.set('search', search.trim());
  const page = await requestAllPages<ApiCustomer>('/api/v1/customers', query);
  return page.map(customerFromApi);
}
function historyLine(entry: ApiCaseHistory) {
  return caseHistoryText(entry, formatDate(entry.occurredAt) || 'Vừa cập nhật');
}
function interactionLine(entry: ApiInteraction) {
  const line = interactionText(entry, formatDate(entry.occurredAt) || 'Vừa cập nhật');
  const author = entry.staff?.user?.displayName?.trim();
  return author ? `${line} · Ghi bởi ${author}` : line;
}
function localDateTimeInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function crmCaseFromApi(crmCase: ApiCrmCase): Case {
  const customerCode = crmCase.customer?.customerCode ?? crmCase.customerUserId;
  const branch = crmCase.branch?.name ?? branchNameById(crmCase.branchId);
  const history = crmCase.createdAt ? [`${formatDate(crmCase.createdAt)} · Tạo yêu cầu`] : [];
  caseRefs.set(crmCase.caseCode, {
    id: crmCase.id,
    customerUserId: crmCase.customerUserId,
    branchId: crmCase.branchId,
    orderId: crmCase.orderId ?? crmCase.order?.id ?? undefined,
    ownerUserId: crmCase.ownerUserId ?? crmCase.owner?.user?.id ?? undefined,
    status: crmCase.status,
  });
  if (crmCase.customer?.customerCode && crmCase.customer?.user?.id) {
    customerRefs.set(crmCase.customer.customerCode, {
      userId: crmCase.customer.user.id,
      branchId: crmCase.branchId,
    });
  }
  return {
    code: crmCase.caseCode,
    customerCode,
    branch,
    orderId: crmCase.order?.orderCode ?? crmCase.orderId ?? undefined,
    subject: crmCase.subject,
    description: crmCase.description ?? '',
    priority: crmCase.priority,
    status: crmCase.status,
    owner: crmCase.owner?.user?.displayName ?? undefined,
    dueAt: crmCase.dueAt ? localDateTimeInput(crmCase.dueAt) : undefined,
    history,
  };
}
export async function listCrmCases(branchName?: string, customerCode?: string): Promise<Case[]> {
  if (branchIds.size === 0 || (branchName && !branchIds.has(branchName))) await listBranches();
  if (customerCode && !customerRefs.has(customerCode)) await listCustomers(branchName);
  const query = new URLSearchParams({ sortBy: 'updatedAt', sortOrder: 'desc' });
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchId) query.set('branchId', branchId);
  const customerUserId = customerCode ? customerRefs.get(customerCode)?.userId : undefined;
  if (customerUserId) query.set('customerUserId', customerUserId);
  const page = await requestAllPages<ApiCrmCase>('/api/v1/crm/cases', query);
  return page.map(crmCaseFromApi);
}
export async function listCrmAssignees(branchName: string): Promise<Employee[]> {
  if (!branchIds.has(branchName)) await listBranches();
  const branchId = branchIds.get(branchName);
  if (!branchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không tìm thấy chi nhánh CRM.');
  const assignees = await request<
    {
      userId: string;
      employeeCode: string;
      displayName: string;
    }[]
  >(`/api/v1/crm/assignees?branchId=${encodeURIComponent(branchId)}`);
  return assignees.map((assignee) => {
    crmAssigneeRefs.set(`${branchName}|${assignee.displayName}`, assignee.userId);
    return {
      code: assignee.employeeCode,
      name: assignee.displayName,
      email: '',
      accountStatus: 'ACTIVE',
      employmentStatus: 'ACTIVE',
      assignments: [{ branch: branchName, roleCode: 'SALES_STAFF' }],
    };
  });
}
export async function listCrmCaseHistory(caseCode: string) {
  const reference = caseRefs.get(caseCode);
  if (!reference) return [];
  const page = await requestAllPages<ApiCaseHistory>(
    `/api/v1/crm/cases/${encodeURIComponent(reference.id)}/history`,
  );
  return page.map(historyLine);
}
function rentalHistoryLine(order: ApiOrder) {
  const statusLabels: Record<Order['status'], string> = {
    DRAFT: 'Bản nháp',
    PENDING_CONFIRMATION: 'Chờ xác nhận',
    PENDING_DEPOSIT: 'Chờ đặt cọc',
    CONFIRMED: 'Đã xác nhận',
    PREPARING: 'Đang chuẩn bị',
    READY_FOR_PICKUP: 'Sẵn sàng giao',
    ACTIVE: 'Đang thuê',
    RETURN_INSPECTION: 'Đang kiểm tra đồ trả',
    COMPLETED: 'Đã hoàn tất',
    REJECTED: 'Đã từ chối',
    CANCELLED: 'Đã hủy',
    NO_SHOW: 'Không đến nhận',
  };
  return `${formatDate(order.plannedStartAt)} · ${order.orderCode} · ${statusLabels[order.status] ?? 'Đã cập nhật'}`;
}
export async function listCustomerRentalHistory(customerCode: string): Promise<string[]> {
  if (!customerRefs.has(customerCode)) await listCustomers();
  const customerUserId = customerRefs.get(customerCode)?.userId;
  if (!customerUserId)
    throw new ApiClientError(
      404,
      'CUSTOMER_NOT_FOUND',
      'Không tìm thấy hồ sơ khách. Hãy tải lại danh sách.',
    );
  const orders = await requestAllPages<ApiOrder>(
    '/api/v1/rentals/orders',
    new URLSearchParams({ customerUserId, sortBy: 'createdAt', sortOrder: 'desc' }),
  );
  // Dòng đầu là tổng quan để CRM thấy ngay khách đã thuê bao nhiêu và chi bao nhiêu.
  const completed = orders.filter((order) => order.status === 'COMPLETED');
  const spent = completed.reduce(
    (sum, order) =>
      sum +
      (order.items ?? []).reduce(
        (lineSum, item) => lineSum + numberValue(item.unitDailyPriceVnd) * (item.billableDays ?? 1),
        0,
      ) +
      numberValue(order.additionalRentalFeeVnd) -
      numberValue(order.promotionDiscountVnd),
    0,
  );
  const summary = orders.length
    ? [
        `Tổng ${orders.length} đơn · ${completed.length} đơn hoàn tất · đã chi tiền thuê ${new Intl.NumberFormat('vi-VN').format(Math.max(0, spent))} đ`,
      ]
    : [];
  return [...summary, ...orders.map(rentalHistoryLine)];
}
export async function listCustomerInteractions(customerCode: string, branchName?: string) {
  if (!customerRefs.has(customerCode)) await listCustomers(branchName);
  const reference = customerRefs.get(customerCode);
  if (!reference) return [];
  const page = await requestAllPages<ApiInteraction>(
    `/api/v1/crm/customers/${encodeURIComponent(reference.userId)}/interactions`,
  );
  return page.map(interactionLine);
}
export async function createCustomerInteraction(
  customerCode: string,
  branchName: string,
  input: {
    summary: string;
    interactionType: 'INQUIRY' | 'CONSULTATION' | 'COMPLAINT' | 'FOLLOW_UP' | 'NOTE';
    channel: 'IN_PERSON' | 'PHONE' | 'EMAIL' | 'CHAT' | 'SOCIAL';
  },
) {
  if (!branchIds.has(branchName)) await listBranches();
  if (!customerRefs.has(customerCode)) await listCustomers(branchName);
  const customerUserId = customerRefs.get(customerCode)?.userId;
  const branchId = branchIds.get(branchName);
  if (!customerUserId)
    throw new ApiClientError(
      422,
      'CUSTOMER_CONTEXT_MISSING',
      'Chưa tải được mã khách để ghi tương tác.',
    );
  if (!branchId)
    throw new ApiClientError(
      422,
      'BRANCH_CONTEXT_MISSING',
      'Không tìm thấy chi nhánh xử lý tương tác.',
    );
  const created = await request<ApiInteraction>(
    `/api/v1/crm/customers/${encodeURIComponent(customerUserId)}/interactions`,
    {
      method: 'POST',
      body: JSON.stringify({ ...input, branchId }),
    },
  );
  return interactionLine(created);
}
async function ownerUserId(owner: string | undefined, branch: string) {
  if (!owner) return null;
  const reference = `${branch}|${owner}`;
  if (!crmAssigneeRefs.has(reference)) await listCrmAssignees(branch);
  const userId = crmAssigneeRefs.get(reference);
  if (!userId)
    throw new ApiClientError(
      422,
      'CRM_OWNER_NOT_FOUND',
      'Người phụ trách không còn hoạt động tại chi nhánh này.',
    );
  return userId;
}
export async function saveCrmCase(value: Case): Promise<Case> {
  if (!branchIds.has(value.branch)) await listBranches();
  const branchId = branchIds.get(value.branch);
  if (!branchId)
    throw new ApiClientError(
      422,
      'BRANCH_CONTEXT_MISSING',
      'Không tìm thấy chi nhánh xử lý yêu cầu hỗ trợ.',
    );
  const reference = caseRefs.get(value.code);
  const customer = customerRefs.get(value.customerCode);
  if (!reference) {
    if (!customer) await listCustomers(value.branch);
    const resolvedCustomer = customerRefs.get(value.customerCode);
    if (!resolvedCustomer)
      throw new ApiClientError(
        422,
        'CUSTOMER_CONTEXT_MISSING',
        'Chưa tải được thông tin khách để tạo yêu cầu hỗ trợ.',
      );
    const created = await request<ApiCrmCase>('/api/v1/crm/cases', {
      method: 'POST',
      body: JSON.stringify({
        customerUserId: resolvedCustomer.userId,
        branchId,
        subject: value.subject,
        description: value.description || undefined,
        // The existing CRM screen has no case-type field; SUPPORT is the backend's
        // neutral seed category for customer support cases.
        caseType: 'SUPPORT',
        priority: value.priority,
        ownerUserId: optionalText(await ownerUserId(value.owner, value.branch)),
        dueAt: value.dueAt ? new Date(value.dueAt).toISOString() : undefined,
      }),
    });
    return crmCaseFromApi(created);
  }
  if (reference.branchId !== branchId)
    throw new ApiClientError(
      422,
      'CRM_BRANCH_CHANGE_UNSUPPORTED',
      'Hiện chưa thể chuyển yêu cầu hỗ trợ sang chi nhánh khác.',
    );
  let updated = await request<ApiCrmCase>(`/api/v1/crm/cases/${encodeURIComponent(reference.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      subject: value.subject,
      description: value.description || null,
      priority: value.priority,
      dueAt: value.dueAt ? new Date(value.dueAt).toISOString() : null,
    }),
  });
  const nextOwnerId = await ownerUserId(value.owner, value.branch);
  if (nextOwnerId !== (reference.ownerUserId ?? null)) {
    updated = await request<ApiCrmCase>(
      `/api/v1/crm/cases/${encodeURIComponent(reference.id)}/assign`,
      {
        method: 'POST',
        body: JSON.stringify({
          ownerUserId: nextOwnerId,
          // The server keeps the owner's id; the note keeps the name readable in the timeline.
          note: value.owner ? `Giao cho ${value.owner}` : 'Bỏ phân công',
        }),
      },
    );
  }
  if (value.status !== reference.status) {
    updated = await request<ApiCrmCase>(
      `/api/v1/crm/cases/${encodeURIComponent(reference.id)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ status: value.status }),
      },
    );
  }
  return crmCaseFromApi(updated);
}
export async function createCustomerWithResult(
  customer: Customer,
): Promise<{ customer: Customer; created: boolean }> {
  if (!branchIds.has(customer.preferredBranch)) await listBranches();
  const branchId = branchIds.get(customer.preferredBranch);
  if (!branchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không tìm thấy chi nhánh ưu tiên.');
  const result = await request<{ created: boolean; customer: ApiCustomer }>('/api/v1/customers', {
    method: 'POST',
    body: JSON.stringify({
      branchId,
      displayName: customer.name,
      phone: customer.phone,
      email: customer.email,
    }),
  });
  return { customer: customerFromApi(result.customer), created: result.created };
}
export async function saveCustomer(customer: Customer): Promise<Customer> {
  const reference = customerRefs.get(customer.code);
  if (!reference) return (await createCustomerWithResult(customer)).customer;
  if (!branchIds.has(customer.preferredBranch)) await listBranches();
  const branchId = branchIds.get(customer.preferredBranch);
  if (!branchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không tìm thấy chi nhánh ưu tiên.');
  const updated = await request<ApiCustomer>(
    `/api/v1/customers/${encodeURIComponent(reference.userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        displayName: customer.name,
        email: customer.email,
        preferredBranchId: branchId,
      }),
    },
  );
  return customerFromApi(updated);
}
function transferFromApi(transfer: ApiTransfer): Transfer {
  const unitRefsForTransfer = new Map<string, string>();
  const units = transfer.items.map((item) => {
    const barcode = item.unit?.unitCode ?? item.unitId;
    unitRefsForTransfer.set(barcode, item.unitId);
    return {
      barcode,
      out: item.conditionOut ?? undefined,
      received: item.conditionIn ? 'Đã nhận' : undefined,
      in: item.conditionIn ?? undefined,
    };
  });
  transferRefs.set(transfer.transferCode, {
    id: transfer.id,
    fromBranchId: transfer.fromBranch.id,
    toBranchId: transfer.toBranch.id,
    unitIds: unitRefsForTransfer,
  });
  const history = transfer.createdAt ? [`${formatDate(transfer.createdAt)} · Tạo yêu cầu`] : [];
  if (transfer.approvedAt) history.push(`${formatDate(transfer.approvedAt)} · Đã duyệt`);
  const events = transfer.unitEvents ?? [];
  if (events.length) {
    for (const event of events) {
      const action =
        event.eventType === 'TRANSFER_SHIPPED'
          ? 'Đã xuất kho'
          : event.eventType === 'TRANSFER_RECEIVED'
            ? 'Đã nhận hàng'
            : event.eventType === 'TRANSFER_PARTIAL_RECEIVED'
              ? 'Đã nhận một phần'
              : 'Đã cập nhật điều chuyển';
      const unit = event.unit?.unitCode ? ` · ${event.unit.unitCode}` : '';
      const recorder = event.recorder?.user?.displayName
        ? ` · ${event.recorder.user.displayName}`
        : '';
      history.push(`${formatDate(event.occurredAt)} · ${action}${unit}${recorder}`);
    }
  } else {
    if (transfer.shippedAt) history.push(`${formatDate(transfer.shippedAt)} · Đã xuất kho`);
    if (transfer.receivedAt) history.push(`${formatDate(transfer.receivedAt)} · Đã nhận đủ hàng`);
  }
  if (transfer.endedAt) {
    const endedLabel = transfer.status === 'REJECTED' ? 'Đã từ chối' : 'Đã hủy';
    history.push(
      `${formatDate(transfer.endedAt)} · ${endedLabel}${transfer.endReason ? ` · ${transfer.endReason}` : ''}`,
    );
  }
  return {
    code: transfer.transferCode,
    from: transfer.fromBranch.name,
    to: transfer.toBranch.name,
    fromBranchId: transfer.fromBranch.id,
    toBranchId: transfer.toBranch.id,
    status: transfer.status,
    units,
    note: transfer.requestNote ?? transfer.endReason ?? '',
    version: transfer.version,
    history,
  };
}
export async function listTransfers(branchName?: string): Promise<Transfer[]> {
  if (branchIds.size === 0 || (branchName && !branchIds.has(branchName))) await listBranches();
  const query = new URLSearchParams({ sortBy: 'createdAt', sortOrder: 'desc' });
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchId) query.set('branchId', branchId);
  const page = await requestAllPages<ApiTransfer>('/api/v1/inventory/transfers', query);
  return page.map(transferFromApi);
}
async function transferUnitIds(transfer: Transfer) {
  const reference = transferRefs.get(transfer.code);
  if (reference && transfer.units.every((item) => reference.unitIds.has(item.barcode)))
    return reference;
  if (!branchIds.has(transfer.from)) await listBranches();
  const fromBranchId = branchIds.get(transfer.from);
  const toBranchId = branchIds.get(transfer.to);
  if (!fromBranchId || !toBranchId)
    throw new ApiClientError(422, 'TRANSFER_CONTEXT_MISSING', 'Chưa tải đủ chi nhánh điều chuyển.');
  const inventory = await listInventoryUnits(transfer.from);
  const unitIds = new Map(inventory.map((unit) => [unit.barcode, unit.apiId ?? '']));
  const missing = transfer.units
    .map((item) => item.barcode)
    .filter((barcode) => !unitIds.get(barcode));
  if (missing.length)
    throw new ApiClientError(
      404,
      'UNIT_NOT_FOUND',
      `Không tìm thấy bộ ${missing.join(', ')} tại ${transfer.from}.`,
    );
  return { id: reference?.id ?? '', fromBranchId, toBranchId, unitIds };
}
export async function saveTransfer(transfer: Transfer): Promise<Transfer> {
  const reference = await transferUnitIds(transfer);
  const unitIds = transfer.units.map((item) => reference.unitIds.get(item.barcode)!);
  if (!reference.id) {
    const created = await request<ApiTransfer>('/api/v1/inventory/transfers', {
      method: 'POST',
      body: JSON.stringify({
        fromBranchId: reference.fromBranchId,
        toBranchId: reference.toBranchId,
        unitIds,
        requestNote: transfer.note,
      }),
    });
    return transferFromApi(created);
  }
  const updated = await request<ApiTransfer>(
    `/api/v1/inventory/transfers/${encodeURIComponent(reference.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        expectedVersion: transfer.version,
        requestNote: transfer.note,
        unitIds,
      }),
    },
  );
  return transferFromApi(updated);
}
export async function advanceTransfer(
  code: string,
  next: TransferStatus,
  checked: { barcode: string; in: string }[],
  reason: string,
  current: Transfer,
): Promise<Transfer> {
  const reference = transferRefs.get(code);
  if (!reference)
    throw new ApiClientError(422, 'TRANSFER_CONTEXT_MISSING', 'Chưa tải đủ phiếu điều chuyển.');
  const path = `/api/v1/inventory/transfers/${encodeURIComponent(reference.id)}`;
  let updated: ApiTransfer;
  if (next === 'APPROVED') {
    updated = await request<ApiTransfer>(path + '/approve', {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: current.version }),
    });
  } else if (next === 'REJECTED' || next === 'CANCELLED') {
    const action = next === 'REJECTED' ? 'reject' : 'cancel';
    updated = await request<ApiTransfer>(path + '/' + action, {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: current.version, reason }),
    });
  } else if (next === 'IN_TRANSIT') {
    updated = await request<ApiTransfer>(path + '/ship', {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion: current.version,
        items: current.units.map((item) => ({
          unitId: reference.unitIds.get(item.barcode),
          conditionOut: 'GOOD',
        })),
      }),
    });
  } else if (next === 'RECEIVED') {
    const pending = current.units.filter((item) => !item.received);
    const selected = checked.filter((item) =>
      pending.some((unit) => unit.barcode === item.barcode),
    );
    if (!selected.length)
      throw new ApiClientError(
        422,
        'CHECK_REQUIRED',
        'Chọn ít nhất một bộ và ghi tình trạng nhận.',
      );
    updated = await request<ApiTransfer>(path + '/receive', {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion: current.version,
        partial: selected.length < pending.length,
        items: selected.map((item) => ({
          unitId: reference.unitIds.get(item.barcode),
          conditionIn: item.in === 'DAMAGED' ? 'DAMAGED' : item.in === 'FAIR' ? 'FAIR' : 'GOOD',
          receivedOperationalStatus:
            item.in === 'DAMAGED' ? 'REPAIR' : item.in === 'FAIR' ? 'CLEANING' : 'READY',
        })),
      }),
    });
  } else {
    throw new ApiClientError(
      409,
      'INVALID_TRANSFER_TRANSITION',
      'Trạng thái điều chuyển không hợp lệ.',
    );
  }
  return transferFromApi(updated);
}
function policyFromApi(policy: ApiPolicy): Policy {
  return {
    code: policy.versionCode,
    from: policy.effectiveFrom.slice(0, 10),
    to: policy.effectiveTo?.slice(0, 10),
    billingMode: policy.billingDayMode,
    minDays: policy.minRentalDays,
    maxDays: policy.maxRentalDays ?? null,
    quoteHours: policy.quoteValidHours,
    cancelHours: policy.freeCancelBeforeHours,
    noShowGraceMinutes: policy.noShowGraceMinutes ?? 0,
    lateCancelFeePercent: Number(policy.lateCancelFeePercent ?? 0),
    refundSlaBusinessDays:
      policy.refundSlaBusinessDays === undefined ? 5 : policy.refundSlaBusinessDays,
    lateGraceMinutes: policy.lateGraceMinutes ?? 0,
    lateFeePercentPerDay: Number(policy.lateFeePercentPerDay ?? 0),
    lateReturnBufferMinutes: policy.lateReturnBufferMinutes ?? 0,
    defaultCleaningBufferMinutes: policy.defaultCleaningBufferMinutes ?? 0,
    lateFeeFormulaVersion: policy.lateFeeFormulaVersion ?? 1,
    reason: policy.changeReason,
  };
}
export async function listPolicies(): Promise<Policy[]> {
  const items = await request<ApiPolicy[]>('/api/v1/rental-policies');
  return items.map(policyFromApi);
}
export async function savePolicy(policy: Policy): Promise<Policy> {
  const created = await request<ApiPolicy>('/api/v1/rental-policies', {
    method: 'POST',
    body: JSON.stringify({
      versionCode: policy.code,
      effectiveFrom: new Date(`${policy.from}T00:00:00.000Z`).toISOString(),
      effectiveTo: policy.to ? new Date(`${policy.to}T23:59:59.999Z`).toISOString() : null,
      billingDayMode: policy.billingMode,
      minRentalDays: policy.minDays,
      maxRentalDays: policy.maxDays,
      quoteValidHours: policy.quoteHours,
      noShowGraceMinutes: policy.noShowGraceMinutes ?? 0,
      lateGraceMinutes: policy.lateGraceMinutes ?? 0,
      lateFeePercentPerDay: policy.lateFeePercentPerDay ?? 0,
      lateFeeFormulaVersion: policy.lateFeeFormulaVersion ?? 1,
      lateReturnBufferMinutes: policy.lateReturnBufferMinutes ?? 0,
      defaultCleaningBufferMinutes: policy.defaultCleaningBufferMinutes ?? 0,
      freeCancelBeforeHours: policy.cancelHours,
      lateCancelFeePercent: policy.lateCancelFeePercent ?? 0,
      refundSlaBusinessDays:
        policy.refundSlaBusinessDays === undefined ? 5 : policy.refundSlaBusinessDays,
      changeReason: policy.reason,
    }),
  });
  return policyFromApi(created);
}
function promotionFromApi(promotion: ApiPromotion): PromotionRecord {
  return {
    id: promotion.id,
    code: promotion.code,
    name: promotion.name,
    discountType: promotion.discountType,
    discountValue: numberValue(promotion.discountValue),
    maxDiscountVnd:
      promotion.maxDiscountVnd === null || promotion.maxDiscountVnd === undefined
        ? null
        : numberValue(promotion.maxDiscountVnd),
    minOrderAmountVnd: numberValue(promotion.minOrderAmountVnd),
    startAt: promotion.startAt,
    endAt: promotion.endAt,
    totalUsageLimit: promotion.totalUsageLimit ?? null,
    perCustomerLimit: promotion.perCustomerLimit,
    isActive: promotion.isActive,
    createdAt: promotion.createdAt,
  };
}
export async function listPromotions(search = ''): Promise<PromotionRecord[]> {
  const query = new URLSearchParams();
  if (search.trim()) query.set('search', search.trim());
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : '';
  const items = await requestAllPages<ApiPromotion>('/api/v1/promotions' + suffix);
  return items.map(promotionFromApi);
}
export async function createPromotion(input: PromotionMutation): Promise<PromotionRecord> {
  const item = await request<ApiPromotion>('/api/v1/promotions', {
    method: 'POST',
    body: JSON.stringify({ ...input, code: input.code.trim().toUpperCase() }),
  });
  return promotionFromApi(item);
}
export async function updatePromotion(
  id: string,
  input: Partial<PromotionMutation>,
): Promise<PromotionRecord> {
  const item = await request<ApiPromotion>(`/api/v1/promotions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      ...input,
      ...(input.code === undefined ? {} : { code: input.code.trim().toUpperCase() }),
    }),
  });
  return promotionFromApi(item);
}
export async function setPromotionActive(id: string, active: boolean): Promise<PromotionRecord> {
  const item = await request<ApiPromotion>(
    `/api/v1/promotions/${encodeURIComponent(id)}/${active ? 'activate' : 'deactivate'}`,
    { method: 'POST' },
  );
  return promotionFromApi(item);
}
export async function listReports(
  branchName?: string,
  range?: ReportRange,
): Promise<ReportSnapshot[]> {
  if (branchIds.size === 0 || (branchName && !branchIds.has(branchName))) await listBranches();
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchName && !branchId)
    throw new ApiClientError(
      422,
      'BRANCH_CONTEXT_MISSING',
      'Không xác định được chi nhánh để tải báo cáo.',
    );
  const params = new URLSearchParams({ groupBy: range?.groupBy ?? 'day' });
  if (branchId) params.set('branchId', branchId);
  if (range) {
    const toExclusive = new Date(`${range.to}T00:00:00+07:00`);
    toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
    params.set('from', new Date(`${range.from}T00:00:00+07:00`).toISOString());
    params.set('to', toExclusive.toISOString());
  }
  const query = params.toString();
  const [overview, rentals, payments, revenue, inventory] = await Promise.all([
    request<ApiOverviewReport>('/api/v1/reports/overview?' + query),
    request<ApiRentalReport>('/api/v1/reports/rentals?' + query),
    request<ApiPaymentReport>('/api/v1/reports/payments?' + query),
    request<ApiRevenueReport>('/api/v1/reports/revenue?' + query),
    request<{
      totalUnits: number;
      byOperationalStatus: { operationalStatus: string; count: number }[];
      byConditionGrade: { conditionGrade: string; count: number }[];
    }>('/api/v1/reports/inventory?' + query),
  ]);
  const branch =
    branchName ?? (overview.branchId ? branchNameById(overview.branchId) : 'Toàn chuỗi');
  return [
    {
      branch,
      period: range
        ? `${formatCalendarDate(range.from)} → ${formatCalendarDate(range.to)}`
        : `${formatCalendarDate(overview.from.slice(0, 10))} → ${formatCalendarDate(overview.to.slice(0, 10))}`,
      rentalCount: overview.ordersCreated,
      rentalRevenue: numberValue(overview.rentalRevenueVnd),
      depositsHeld: numberValue(overview.depositsHeldVnd),
      // Keep the legacy fixture field for compatibility, but expose API semantics explicitly.
      overdueUnits: 0,
      overdueOrders: rentals.overdueOrders,
      completedRefund: numberValue(overview.completedRefundVnd ?? 0),
      completedDepositRefund: numberValue(overview.completedDepositRefundVnd ?? 0),
      inventoryTotalUnits: inventory.totalUnits,
      inventoryByStatus: inventory.byOperationalStatus.map((item) => ({
        status: item.operationalStatus,
        count: item.count,
      })),
      inventoryByCondition: inventory.byConditionGrade.map((item) => ({
        condition: item.conditionGrade,
        count: item.count,
      })),
      revenuePeriods: revenue.periods.map((item) => ({
        period: item.period,
        rentalVnd: numberValue(item.rentalVnd),
        extraVnd: numberValue(item.extraVnd),
        totalVnd: numberValue(item.totalVnd),
      })),
      transactions: payments.byStatus,
      // The overview endpoint returns the exact amount, but not a refund count.
      // Keep the count list empty instead of presenting an invented quantity.
      refunds: [],
    },
  ];
}
function inventoryUnitFromApi(unit: ApiInventoryUnit): Unit {
  const isReserved = (status?: string) => status === 'HELD' || status === 'CONFIRMED';
  const activeRentalOrderCode = unit.orderItems?.find((item) => !isReserved(item.allocationStatus))
    ?.order?.orderCode;
  // The API lists reservations by date, so the first one is the next pickup.
  const reservation = unit.orderItems?.find((item) => isReserved(item.allocationStatus))?.order;
  return {
    apiId: unit.id,
    activeRentalOrderCode,
    reservation: reservation?.orderCode
      ? {
          orderCode: reservation.orderCode,
          from: reservation.plannedStartAt,
          until: reservation.plannedDueAt,
        }
      : undefined,
    barcode: unit.unitCode,
    variantCode: unit.variant?.variantCode ?? '',
    model: unit.variant?.model?.name ?? 'Trang phục',
    variant: [unit.variant?.sizeCode, colorLabel(unit.variant?.colorCode)]
      .filter(Boolean)
      .join(' / '),
    branch: unit.currentBranch?.name ?? 'Chi nhánh chưa xác định',
    status: unit.operationalStatus,
    condition: unit.conditionGrade ?? 'UNINSPECTED',
    conditionNotes: unit.conditionNotes ?? undefined,
    acquiredAt: unit.acquiredAt ?? undefined,
    acquisitionCostVnd: numberValue(unit.acquisitionCostVnd),
    available: unit.operationalStatus === 'READY' && !activeRentalOrderCode,
    blocks: [],
    history: [],
  };
}
export async function listInventoryUnits(branchName?: string, search?: string): Promise<Unit[]> {
  if (branchName && !branchIds.has(branchName)) await listBranches();
  const query = new URLSearchParams({ sortBy: 'unitCode', sortOrder: 'asc' });
  const branchId = branchName ? branchIds.get(branchName) : undefined;
  if (branchName && !branchId) {
    throw new ApiClientError(
      422,
      'BRANCH_CONTEXT_MISSING',
      'Không xác định được chi nhánh để tải tồn kho.',
    );
  }
  if (branchId) query.set('branchId', branchId);
  if (search?.trim()) query.set('search', search.trim());
  const page = await requestAllPages<ApiInventoryUnit>('/api/v1/inventory/units', query);
  return page.map(inventoryUnitFromApi);
}
export interface ScheduledBlock extends UnitBlock {
  id: string;
  unitId: string;
  unitCode: string;
  updatedAt: string;
  capacityWindowId?: string | null;
  estimatedEffortMinutes?: number;
  costVnd?: number;
  notes?: string;
}
export interface CapacityWindowRecord {
  id: string;
  startsAt: string;
  endsAt: string;
  availableMinutes: number;
  notes?: string;
  updatedAt: string;
}
function blockFromApi(block: ApiUnitBlock): ScheduledBlock {
  return {
    id: block.id,
    unitId: block.unitId,
    unitCode: block.unit?.unitCode ?? '',
    updatedAt: block.updatedAt,
    capacityWindowId: block.capacityWindowId,
    type: block.blockType,
    status: block.status,
    from: block.blockedFrom,
    until: block.blockedUntil,
    reason: block.reason,
    estimatedEffortMinutes: block.estimatedEffortMinutes ?? undefined,
    costVnd: numberValue(block.costVnd),
    notes: block.notes ?? undefined,
  };
}
export async function listUnitBlocks(
  options: {
    branchName?: string;
    unitId?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<ScheduledBlock[]> {
  if (options.branchName && !branchIds.has(options.branchName)) await listBranches();
  const query = new URLSearchParams({ pageSize: '100' });
  const branchId = options.branchName ? branchIds.get(options.branchName) : undefined;
  if (options.branchName && !branchId) {
    throw new ApiClientError(
      422,
      'BRANCH_CONTEXT_MISSING',
      'Không xác định được chi nhánh để tải lịch xử lý.',
    );
  }
  if (branchId) query.set('branchId', branchId);
  if (options.unitId) query.set('unitId', options.unitId);
  if (options.from) query.set('from', new Date(options.from).toISOString());
  if (options.to) query.set('to', new Date(options.to).toISOString());
  return (await requestAllPages<ApiUnitBlock>('/api/v1/scheduling/unit-blocks', query)).map(
    blockFromApi,
  );
}
export async function createUnitBlock(
  unitId: string,
  block: {
    type: UnitBlock['type'];
    from: string;
    until: string;
    reason: string;
    capacityWindowId?: string;
    estimatedEffortMinutes?: number;
    costVnd?: number;
    notes?: string;
  },
): Promise<ScheduledBlock> {
  const created = await request<ApiUnitBlock>('/api/v1/scheduling/unit-blocks', {
    method: 'POST',
    body: JSON.stringify({
      unitId,
      blockType: block.type,
      capacityWindowId: block.capacityWindowId,
      blockedFrom: new Date(block.from).toISOString(),
      blockedUntil: new Date(block.until).toISOString(),
      reason: block.reason,
      estimatedEffortMinutes: block.estimatedEffortMinutes,
      costVnd: block.costVnd,
      notes: block.notes,
    }),
  });
  return blockFromApi(created);
}
export async function updateUnitBlock(
  blockId: string,
  input: {
    blockType?: UnitBlock['type'];
    blockedFrom?: string;
    blockedUntil?: string;
    capacityWindowId?: string | null;
    estimatedEffortMinutes?: number | null;
    costVnd?: number | null;
    reason?: string;
    notes?: string | null;
    expectedUpdatedAt: string;
  },
): Promise<ScheduledBlock> {
  const item = await request<ApiUnitBlock>(
    `/api/v1/scheduling/unit-blocks/${encodeURIComponent(blockId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...input,
        blockedFrom: input.blockedFrom ? new Date(input.blockedFrom).toISOString() : undefined,
        blockedUntil: input.blockedUntil ? new Date(input.blockedUntil).toISOString() : undefined,
        expectedUpdatedAt: new Date(input.expectedUpdatedAt).toISOString(),
      }),
    },
  );
  return blockFromApi(item);
}
export async function startUnitBlock(blockId: string): Promise<ScheduledBlock> {
  return blockFromApi(
    await request<ApiUnitBlock>(
      `/api/v1/scheduling/unit-blocks/${encodeURIComponent(blockId)}/start`,
      {
        method: 'POST',
      },
    ),
  );
}
export async function completeUnitBlock(
  blockId: string,
  input: {
    notes?: string;
    costVnd?: number;
    nextOperationalStatus?: 'READY' | 'REPAIR' | 'RETIRED';
  } = {},
): Promise<ScheduledBlock> {
  return blockFromApi(
    await request<ApiUnitBlock>(
      `/api/v1/scheduling/unit-blocks/${encodeURIComponent(blockId)}/complete`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    ),
  );
}
export async function cancelUnitBlock(blockId: string, reason: string): Promise<ScheduledBlock> {
  return blockFromApi(
    await request<ApiUnitBlock>(
      `/api/v1/scheduling/unit-blocks/${encodeURIComponent(blockId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    ),
  );
}
export async function listCapacityWindows(
  branchName: string,
  from?: string,
  to?: string,
): Promise<CapacityWindowRecord[]> {
  if (!branchIds.has(branchName)) await listBranches();
  const branchId = branchIds.get(branchName);
  if (!branchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không xác định được chi nhánh.');
  const query = new URLSearchParams({ branchId, pageSize: '100' });
  if (from) query.set('from', new Date(from).toISOString());
  if (to) query.set('to', new Date(to).toISOString());
  const items = await requestAllPages<ApiCapacityWindow>(
    '/api/v1/scheduling/capacity-windows',
    query,
  );
  return items.map((item) => ({
    id: item.id,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    availableMinutes: item.availableMinutes,
    notes: item.notes ?? undefined,
    updatedAt: item.updatedAt,
  }));
}
export async function createCapacityWindow(
  branchName: string,
  input: { startsAt: string; endsAt: string; availableMinutes: number; notes?: string },
): Promise<CapacityWindowRecord> {
  if (!branchIds.has(branchName)) await listBranches();
  const branchId = branchIds.get(branchName);
  if (!branchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không xác định được chi nhánh.');
  const item = await request<ApiCapacityWindow>('/api/v1/scheduling/capacity-windows', {
    method: 'POST',
    body: JSON.stringify({
      branchId,
      startsAt: new Date(input.startsAt).toISOString(),
      endsAt: new Date(input.endsAt).toISOString(),
      availableMinutes: input.availableMinutes,
      notes: input.notes,
    }),
  });
  return {
    id: item.id,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    availableMinutes: item.availableMinutes,
    notes: item.notes ?? undefined,
    updatedAt: item.updatedAt,
  };
}
export async function updateCapacityWindow(
  capacityWindowId: string,
  input: {
    startsAt?: string;
    endsAt?: string;
    availableMinutes?: number;
    notes?: string | null;
    expectedUpdatedAt: string;
  },
): Promise<CapacityWindowRecord> {
  const item = await request<ApiCapacityWindow>(
    `/api/v1/scheduling/capacity-windows/${encodeURIComponent(capacityWindowId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        startsAt: input.startsAt ? new Date(input.startsAt).toISOString() : undefined,
        endsAt: input.endsAt ? new Date(input.endsAt).toISOString() : undefined,
        availableMinutes: input.availableMinutes,
        notes: input.notes,
        expectedUpdatedAt: new Date(input.expectedUpdatedAt).toISOString(),
      }),
    },
  );
  return {
    id: item.id,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    availableMinutes: item.availableMinutes,
    notes: item.notes ?? undefined,
    updatedAt: item.updatedAt,
  };
}
export async function deleteCapacityWindow(capacityWindowId: string): Promise<void> {
  await request<{ id: string }>(
    `/api/v1/scheduling/capacity-windows/${encodeURIComponent(capacityWindowId)}`,
    {
      method: 'DELETE',
    },
  );
}
export async function inspectInventoryUnit(
  unitId: string,
  input: {
    conditionGrade: 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED';
    nextStatus: 'READY' | 'REPAIR';
    notes?: string;
  },
) {
  return inventoryUnitFromApi(
    await request<ApiInventoryUnit>(
      `/api/v1/inventory/units/${encodeURIComponent(unitId)}/inspect`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    ),
  );
}
export async function changeInventoryUnitStatus(
  unitId: string,
  input: { targetStatus: 'READY' | 'CLEANING' | 'REPAIR'; notes?: string },
) {
  return inventoryUnitFromApi(
    await request<ApiInventoryUnit>(
      `/api/v1/inventory/units/${encodeURIComponent(unitId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    ),
  );
}
export async function retireInventoryUnit(unitId: string, notes: string) {
  return inventoryUnitFromApi(
    await request<ApiInventoryUnit>(
      `/api/v1/inventory/units/${encodeURIComponent(unitId)}/retire`,
      {
        method: 'POST',
        body: JSON.stringify({ notes }),
      },
    ),
  );
}
export async function createInventoryUnit(input: {
  unitCode: string;
  variantId: string;
  branchName: string;
  acquiredAt?: string;
  acquisitionCostVnd?: number;
  conditionNotes?: string;
}) {
  if (!branchIds.has(input.branchName)) await listBranches();
  const branchId = branchIds.get(input.branchName);
  if (!branchId)
    throw new ApiClientError(422, 'BRANCH_CONTEXT_MISSING', 'Không xác định được chi nhánh.');
  const created = await request<ApiInventoryUnit>('/api/v1/inventory/units', {
    method: 'POST',
    body: JSON.stringify({
      unitCode: input.unitCode.trim().toUpperCase(),
      variantId: input.variantId,
      branchId,
      acquiredAt: input.acquiredAt ? new Date(input.acquiredAt).toISOString() : undefined,
      acquisitionCostVnd: input.acquisitionCostVnd,
      conditionNotes: input.conditionNotes,
    }),
  });
  return inventoryUnitFromApi(created);
}
const inventoryUnitEventLabels = new Map([
  ['ACQUIRED', 'Nhập kho'],
  ['REGISTERED', 'Nhập bộ vào kho'],
  ['INSPECTED', 'Kiểm tra tình trạng'],
  ['STATUS_CHANGED', 'Đổi trạng thái'],
  ['RETIRED', 'Ngừng sử dụng'],
  ['LOST', 'Khách làm thất lạc'],
  ['TRANSFER_SHIPPED', 'Gửi điều chuyển'],
  ['TRANSFER_RECEIVED', 'Nhận điều chuyển'],
  ['TRANSFER_PARTIAL_RECEIVED', 'Nhận điều chuyển một phần'],
  ['BLOCK_CREATED', 'Tạo lịch xử lý'],
  ['BLOCK_STARTED', 'Bắt đầu xử lý'],
  ['BLOCK_COMPLETED', 'Hoàn tất xử lý'],
  ['BLOCK_CANCELLED', 'Hủy lịch xử lý'],
]);

export async function listInventoryUnitEvents(unitId: string): Promise<string[]> {
  const events = await requestAllPages<{
    occurredAt: string;
    eventType: string;
    notes?: string | null;
  }>(
    `/api/v1/inventory/units/${encodeURIComponent(unitId)}/events`,
    new URLSearchParams({ sortBy: 'occurredAt', sortOrder: 'desc', pageSize: '100' }),
  );
  return events.map((event) =>
    [
      formatDate(event.occurredAt),
      inventoryUnitEventLabels.get(event.eventType) ?? 'Cập nhật bộ',
      event.notes,
    ]
      .filter(Boolean)
      .join(' · '),
  );
}

function idempotencyKey(prefix: string, stableRequestKey?: string) {
  if (!stableRequestKey)
    return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
  const storageKey = `costume-rental.${prefix}.${stableRequestKey}`;
  const cached = window.sessionStorage.getItem(storageKey);
  if (cached) return cached;
  const next = `${prefix}-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
  window.sessionStorage.setItem(storageKey, next);
  return next;
}

export async function uploadRentalEvidence(
  orderItemId: string,
  phase: 'PICKUP' | 'RETURN',
  file: File,
): Promise<RentalEvidence> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new ApiClientError(400, 'INVALID_EVIDENCE', 'Ảnh phải là JPEG, PNG hoặc WebP');
  const presigned = await request<{
    objectKey: string;
    uploadUrl: string;
    fields: Record<string, string>;
  }>('/api/v1/uploads/presign', {
    method: 'POST',
    body: JSON.stringify({
      purpose: 'rental-evidence',
      ownerType: 'rental-item',
      ownerId: orderItemId,
      phase,
      contentType: file.type,
      size: file.size,
    }),
  });
  const form = new FormData();
  Object.entries(presigned.fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file);
  const uploaded = await fetch(presigned.uploadUrl, { method: 'POST', body: form });
  if (!uploaded.ok)
    throw new ApiClientError(
      uploaded.status,
      'EVIDENCE_UPLOAD_FAILED',
      'Không tải được ảnh bằng chứng',
    );
  return {
    uploadKey: presigned.objectKey,
    contentType: file.type as RentalEvidence['contentType'],
    size: file.size,
    capturedAt: new Date().toISOString(),
  };
}

export async function uploadCatalogMedia(
  ownerType: 'model' | 'variant',
  ownerId: string,
  file: File,
  altText?: string,
  sortOrder = 0,
  onProgress?: (percentage: number) => void,
) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new ApiClientError(400, 'INVALID_CATALOG_MEDIA', 'Ảnh phải là JPEG, PNG hoặc WebP');
  const presigned = await request<{
    objectKey: string;
    uploadUrl: string;
    fields: Record<string, string>;
  }>('/api/v1/uploads/presign', {
    method: 'POST',
    body: JSON.stringify({
      purpose: 'catalog-media',
      ownerType,
      ownerId,
      contentType: file.type,
      size: file.size,
    }),
  });
  const form = new FormData();
  Object.entries(presigned.fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file);
  await new Promise<void>((resolve, reject) => {
    const upload = new XMLHttpRequest();
    upload.open('POST', presigned.uploadUrl);
    upload.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0)
        onProgress?.(Math.min(95, Math.round((event.loaded / event.total) * 95)));
    });
    upload.addEventListener('error', () =>
      reject(new ApiClientError(0, 'CATALOG_MEDIA_UPLOAD_FAILED', 'Không kết nối được kho ảnh.')),
    );
    upload.addEventListener('abort', () =>
      reject(new ApiClientError(0, 'CATALOG_MEDIA_UPLOAD_FAILED', 'Đã hủy tải ảnh lên.')),
    );
    upload.addEventListener('load', () => {
      if (upload.status >= 200 && upload.status < 300) {
        resolve();
      } else {
        reject(
          new ApiClientError(
            upload.status,
            'CATALOG_MEDIA_UPLOAD_FAILED',
            'Không tải được ảnh danh mục',
          ),
        );
      }
    });
    upload.send(form);
  });
  const path = ownerType === 'model' ? 'models' : 'variants';
  const media = await request(`/api/v1/catalog/${path}/${encodeURIComponent(ownerId)}/media`, {
    method: 'POST',
    body: JSON.stringify({
      uploadKey: presigned.objectKey,
      sortOrder,
      altText: optionalText(altText),
    }),
  });
  onProgress?.(100);
  return media;
}

export interface CatalogMediaRecord {
  id: string;
  objectKey: string;
  mediaUrl: string;
  sortOrder: number;
  altText: string | null;
  modelId?: string | null;
  variantId?: string | null;
}

export async function listCatalogMedia(
  ownerType: 'model' | 'variant',
  ownerId: string,
): Promise<CatalogMediaRecord[]> {
  const path = ownerType === 'model' ? 'models' : 'variants';
  return request(`/api/v1/catalog/${path}/${encodeURIComponent(ownerId)}/media`);
}

export async function updateCatalogMedia(
  mediaId: string,
  update: { sortOrder?: number; altText?: string | null },
): Promise<CatalogMediaRecord> {
  return request(`/api/v1/catalog/media/${encodeURIComponent(mediaId)}`, {
    method: 'PATCH',
    body: JSON.stringify(update),
  });
}

export async function deleteCatalogMedia(mediaId: string): Promise<void> {
  await request<void>(`/api/v1/catalog/media/${encodeURIComponent(mediaId)}`, {
    method: 'DELETE',
  });
}

function orderApiId(orderCode: string) {
  return orderReference(orderCode).id;
}

export interface ReviewMedia {
  id: string;
  mediaUrl?: string;
  contentType: string;
  sortOrder: number;
  createdAt: string;
}

export interface RentalReviewRecord {
  id: string;
  orderId: string;
  customerUserId: string;
  variantId: string;
  stars: number;
  content: string | null;
  isAnonymous: boolean;
  status: 'PUBLISHED' | 'HIDDEN';
  createdAt: string;
  updatedAt: string;
  authorName: string;
  variant: {
    id: string;
    variantCode: string;
    sizeCode: string;
    colorCode: string;
    model: { id: string; name: string };
  };
  order: { id: string; orderCode: string; returnedAt?: string | null };
  media: ReviewMedia[];
  moderationNote?: string | null;
}

export interface OrderReviewEligibility {
  orderId: string;
  orderCode: string;
  returnedAt: string;
  items: {
    variant: {
      id: string;
      variantCode: string;
      sizeCode: string;
      colorCode: string;
      model: { id: string; name: string };
    };
    review: null | {
      id: string;
      stars: number;
      content: string | null;
      isAnonymous: boolean;
      status: 'PUBLISHED' | 'HIDDEN';
      createdAt: string;
      canEdit: boolean;
      media: ReviewMedia[];
    };
  }[];
}

export interface ModelReviewPage {
  summary: { average: number; count: number; distribution: { stars: number; count: number }[] };
  items: {
    id: string;
    stars: number;
    content: string | null;
    authorName: string;
    createdAt: string;
    variant: { variantCode: string; sizeCode: string; colorCode: string };
    media: ReviewMedia[];
  }[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
}

export async function getOrderReviewEligibility(
  orderCode: string,
): Promise<OrderReviewEligibility> {
  return request(`/api/v1/reviews/orders/${encodeURIComponent(orderApiId(orderCode))}/eligibility`);
}

async function uploadReviewPhoto(orderId: string, variantId: string, file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new ApiClientError(400, 'INVALID_REVIEW_MEDIA', 'Ảnh phải là JPEG, PNG hoặc WebP.');
  if (file.size <= 0 || file.size > 10 * 1024 * 1024)
    throw new ApiClientError(400, 'INVALID_REVIEW_MEDIA', 'Mỗi ảnh không được vượt quá 10 MB.');
  const presigned = await request<{
    objectKey: string;
    uploadUrl: string;
    fields: Record<string, string>;
  }>('/api/v1/uploads/presign', {
    method: 'POST',
    body: JSON.stringify({
      purpose: 'rental-review',
      ownerType: 'rental-review',
      ownerId: orderId,
      variantId,
      contentType: file.type,
      size: file.size,
    }),
  });
  const form = new FormData();
  Object.entries(presigned.fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file);
  const uploaded = await fetch(presigned.uploadUrl, { method: 'POST', body: form });
  if (!uploaded.ok)
    throw new ApiClientError(
      uploaded.status,
      'REVIEW_PHOTO_UPLOAD_FAILED',
      'Không tải được ảnh đánh giá.',
    );
  return presigned.objectKey;
}

export async function saveRentalReview(input: {
  orderCode: string;
  variantId: string;
  reviewId?: string;
  stars: number;
  content: string;
  isAnonymous: boolean;
  keepMediaIds?: string[];
  photos: File[];
}): Promise<RentalReviewRecord> {
  if (input.photos.length + (input.keepMediaIds?.length ?? 0) > 5)
    throw new ApiClientError(400, 'TOO_MANY_REVIEW_PHOTOS', 'Mỗi đánh giá có tối đa 5 ảnh.');
  const orderId = orderApiId(input.orderCode);
  const uploadKeys = await Promise.all(
    input.photos.map((file) => uploadReviewPhoto(orderId, input.variantId, file)),
  );
  const body = input.reviewId
    ? {
        stars: input.stars,
        content: input.content,
        isAnonymous: input.isAnonymous,
        keepMediaIds: input.keepMediaIds ?? [],
        uploadKeys,
      }
    : {
        variantId: input.variantId,
        stars: input.stars,
        content: input.content,
        isAnonymous: input.isAnonymous,
        uploadKeys,
      };
  return request<RentalReviewRecord>(
    input.reviewId
      ? `/api/v1/reviews/${encodeURIComponent(input.reviewId)}`
      : `/api/v1/reviews/orders/${encodeURIComponent(orderId)}`,
    { method: input.reviewId ? 'PATCH' : 'POST', body: JSON.stringify(body) },
  );
}

export async function getModelReviews(
  modelId: string,
  filters: { page?: number; pageSize?: number; rating?: number; hasPhotos?: boolean } = {},
): Promise<ModelReviewPage> {
  const query = new URLSearchParams({
    page: String(filters.page ?? 1),
    pageSize: String(filters.pageSize ?? 8),
  });
  if (filters.rating) query.set('rating', String(filters.rating));
  if (filters.hasPhotos !== undefined) query.set('hasPhotos', String(filters.hasPhotos));
  return request(`/api/v1/reviews/catalog/${encodeURIComponent(modelId)}?${query.toString()}`);
}

export async function listAdminReviews(
  filters: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: 'PUBLISHED' | 'HIDDEN';
    rating?: number;
  } = {},
) {
  const query = new URLSearchParams({
    page: String(filters.page ?? 1),
    pageSize: String(filters.pageSize ?? 20),
  });
  if (filters.search?.trim()) query.set('search', filters.search.trim());
  if (filters.status) query.set('status', filters.status);
  if (filters.rating) query.set('rating', String(filters.rating));
  return request<Page<RentalReviewRecord>>(`/api/v1/reviews/admin?${query.toString()}`);
}

export type ChatTarget = { branchId: string } | { orderCode: string };
export interface ChatMessage {
  id: string;
  senderRole: 'CUSTOMER' | 'STAFF';
  sequence: number;
  text: string;
  createdAt: string;
  order: { orderCode: string } | null;
  catalogItem: {
    id: string;
    name: string;
    imageUrl: string | null;
    published: boolean;
  } | null;
}
interface ChatBranch {
  id: string;
  name: string;
  address?: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}
export interface ChatBranchSummary extends ChatBranch {
  unread: boolean;
}
export interface ChatConversation {
  id: string;
  branch: ChatBranch;
  customerName: string;
  lastMessageAt: string;
  awaitingReply: boolean;
  unread: boolean;
  canSend: boolean;
}
export interface ChatContext {
  branch: ChatBranch;
  orderCode: string | null;
  conversation: ChatConversation | null;
}

const chatApiPath = '/api/v1/chat';
const chatConversationsPath = chatApiPath + '/conversations';

export function getChatContext(target: ChatTarget, signal?: AbortSignal) {
  return request<ChatContext>(chatApiPath + '/context?' + new URLSearchParams(target).toString(), {
    signal,
  });
}
export function getChatUnread(signal?: AbortSignal) {
  return request<{ unread: number; branches: ChatBranchSummary[] }>(chatApiPath + '/unread', {
    signal,
  });
}
export function listChatConversations(
  filters: { branchId?: string; waiting?: boolean; page: number },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ page: String(filters.page) });
  if (filters.branchId) query.set('branchId', filters.branchId);
  if (filters.waiting) query.set('waiting', 'true');
  return request<Page<ChatConversation>>(chatConversationsPath + '?' + query.toString(), {
    signal,
  });
}
export function listChatMessages(
  conversationId: string,
  cursor: { before?: number; after?: number } = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (cursor.before !== undefined) query.set('before', String(cursor.before));
  if (cursor.after !== undefined) query.set('after', String(cursor.after));
  return request<{ messages: ChatMessage[]; conversation: ChatConversation; hasMore: boolean }>(
    `${chatConversationsPath}/${encodeURIComponent(conversationId)}/messages?${query.toString()}`,
    { signal },
  );
}
export function sendChatMessage(
  target: { conversationId: string } | ChatTarget,
  message: { clientMessageId: string } & ({ text: string } | { catalogModelId: string }),
) {
  return request<{ conversationId: string; message: ChatMessage }>(
    'conversationId' in target
      ? `${chatConversationsPath}/${encodeURIComponent(target.conversationId)}/messages`
      : chatConversationsPath,
    {
      method: 'POST',
      body: JSON.stringify('conversationId' in target ? message : { target, ...message }),
    },
  );
}
export function markChatRead(conversationId: string, through: number) {
  return request(`${chatConversationsPath}/${encodeURIComponent(conversationId)}/read`, {
    method: 'POST',
    body: JSON.stringify({ through }),
  });
}

export async function moderateRentalReview(
  reviewId: string,
  status: 'PUBLISHED' | 'HIDDEN',
  note?: string,
) {
  return request<RentalReviewRecord>(
    `/api/v1/reviews/admin/${encodeURIComponent(reviewId)}/moderation`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    },
  );
}

export async function recordCashPayment(
  orderCode: string,
  purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA',
  amountVnd: number,
  attemptKey?: string,
) {
  const keyParts = [orderApiId(orderCode), purpose, Math.round(amountVnd)];
  if (attemptKey) keyParts.push(attemptKey);
  return request<PaymentRecord>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/cash`,
    {
      method: 'POST',
      body: JSON.stringify({
        purpose,
        amountVnd: String(Math.round(amountVnd)),
        idempotencyKey: idempotencyKey('cash', keyParts.join(':')),
      }),
    },
  );
}

export async function recordBankTransferPayment(
  orderCode: string,
  purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA',
  amountVnd: number,
  transactionReference: string,
) {
  return request<PaymentRecord>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/bank-transfer`,
    {
      method: 'POST',
      body: JSON.stringify({
        purpose,
        amountVnd: String(Math.round(amountVnd)),
        transactionReference,
        idempotencyKey: idempotencyKey(
          'bank',
          [orderApiId(orderCode), purpose, Math.round(amountVnd), transactionReference.trim()].join(
            ':',
          ),
        ),
      }),
    },
  );
}

export async function listOrderPayments(orderCode: string) {
  return request<PaymentRecord[]>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}`,
  );
}

export async function createPaymentCheckout(
  orderCode: string,
  purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA',
  amountVnd: number,
  options: { advance?: boolean } = {},
): Promise<PaymentCheckout> {
  const orderId = orderApiId(orderCode);
  const amount = Math.round(amountVnd);
  const stableKey = [orderId, purpose, amount].join(':');
  const create = () =>
    request<PaymentCheckout>(`/api/v1/payments/orders/${encodeURIComponent(orderId)}/checkout`, {
      method: 'POST',
      body: JSON.stringify({
        purpose,
        amountVnd: String(amount),
        idempotencyKey: options.advance
          ? `booking-deposit:${orderId}`
          : idempotencyKey('checkout', stableKey),
      }),
    });
  const result = await create();
  if (options.advance || !['CANCELLED', 'FAILED'].includes(result.payment.status)) return result;
  // The remembered link was closed or expired, so this attempt needs a new one.
  window.sessionStorage.removeItem(`costume-rental.checkout.${stableKey}`);
  return create();
}

/** Hỏi payOS kết quả các link đang mở; CANCEL đóng link chưa có tiền để thu cách khác. */
export async function reconcileOnlineCheckouts(orderCode: string, action: 'REFRESH' | 'CANCEL') {
  return request<SettlementSnapshot>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/checkouts/reconcile`,
    { method: 'POST', body: JSON.stringify({ action }) },
  );
}

export function paymentCheckoutUrl(value?: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export async function refreshAdvanceDeposit(orderCode: string) {
  return request<SettlementSnapshot>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/advance-deposit/refresh`,
    { method: 'POST' },
  );
}

export async function getOrderSettlement(orderCode: string) {
  return request<SettlementSnapshot>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/summary`,
  );
}

export async function createPickupQrCheckout(orderCode: string, expectedVersion: number) {
  return request<SettlementSnapshot>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/pickup-checkout`,
    { method: 'POST', body: JSON.stringify({ expectedVersion }) },
  );
}

export async function reconcilePickupQrCheckout(
  orderCode: string,
  checkoutId: string,
  action: 'REFRESH' | 'CANCEL',
) {
  return request<SettlementSnapshot>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/pickup-checkout/reconcile`,
    { method: 'POST', body: JSON.stringify({ checkoutId, action }) },
  );
}

export async function getReturnSettlementOrder(orderCode: string) {
  const order = await request<ReturnSettlementOrderDetails>(
    `/api/v1/rentals/orders/${encodeURIComponent(orderApiId(orderCode))}`,
  );
  orderRefs.set(orderCode, {
    id: order.id,
    itemIds: order.items.map((item) => item.id),
    itemVariantIds: [],
    version: order.version,
  });
  return order;
}

export async function listOrderRefunds(orderCode: string) {
  return request<OrderRefundRecord[]>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/refunds`,
  );
}

export async function createDepositRefund(
  paymentId: string,
  amountVnd: number,
  attempt:
    | { method: 'CASH'; attemptId: string }
    | Extract<RefundConfirmation, { method: 'BANK_TRANSFER' }>,
  reason = 'Hoàn tiền cọc sau khi trả đồ',
) {
  // Bank transfers reuse a key across sessions. Cash retries reuse the current attempt ID.
  const source =
    attempt.method === 'BANK_TRANSFER' ? attempt.transactionReference.trim() : attempt.attemptId;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
  const prefix = attempt.method === 'CASH' ? 'cash-deposit-refund' : 'deposit-refund';
  return request<OrderRefundRecord>(`/api/v1/payments/${encodeURIComponent(paymentId)}/refunds`, {
    method: 'POST',
    body: JSON.stringify({
      amountVnd: String(amountVnd),
      reason,
      idempotencyKey: `${prefix}-${key}`,
    }),
  });
}

export async function completeDepositRefund(refundId: string, confirmation: RefundConfirmation) {
  return request<OrderRefundRecord>(
    `/api/v1/payments/refunds/${encodeURIComponent(refundId)}/complete`,
    {
      method: 'POST',
      body: JSON.stringify(confirmation),
    },
  );
}

export async function validatePickupOrder(orderCode: string, expectedVersion: number) {
  const reference = orderReference(orderCode);
  return request<{ ready: boolean; unitCount: number }>(
    `/api/v1/rentals/orders/${encodeURIComponent(reference.id)}/pickup-check`,
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: reference.version ?? expectedVersion }),
    },
  );
}
export async function reallocateOrder(
  orderCode: string,
  expectedVersion: number,
  orderItemId: string,
  unitId: string,
  reason: string,
) {
  const reference = orderReference(orderCode);
  return request<ApiOrder>(
    `/api/v1/rentals/orders/${encodeURIComponent(reference.id)}/reallocate`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion: reference.version ?? expectedVersion,
        orderItemId,
        unitId,
        reason,
      }),
    },
  );
}
export async function pickupOrder(
  orderCode: string,
  expectedVersion: number,
  items: {
    orderItemId: string;
    conditionGrade: 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED';
    conditionNotes?: string;
    evidence: RentalEvidence[];
  }[],
) {
  return request<ApiOrder>(
    `/api/v1/rentals/orders/${encodeURIComponent(orderApiId(orderCode))}/pickup`,
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion, items }),
    },
  );
}

export async function returnOrder(
  orderCode: string,
  expectedVersion: number,
  partial: boolean,
  returnNotes: string,
  items: {
    orderItemId: string;
    returnConditionGrade?: 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED';
    isMissing: boolean;
    damageNotes?: string;
    nextOperationalStatus?: 'CLEANING' | 'REPAIR';
    repairBlockedUntil?: string;
    evidence: RentalEvidence[];
    accessories: {
      accessoryId: string;
      quantityReturned: number;
      conditionIn?: 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED' | null;
    }[];
  }[],
) {
  return request<ApiOrder>(
    `/api/v1/rentals/orders/${encodeURIComponent(orderApiId(orderCode))}/return`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion,
        partial,
        returnNotes: returnNotes || undefined,
        items,
      }),
    },
  );
}

export async function assessOrderReturn(
  orderCode: string,
  expectedVersion: number,
  items: {
    orderItemId: string;
    damageFeeVnd: string;
    missingFeeVnd: string;
    accessories: { accessoryId: string; damageFeeVnd: string; missingFeeVnd: string }[];
  }[],
) {
  return request<ReturnSettlementOrderDetails>(
    `/api/v1/rentals/orders/${encodeURIComponent(orderApiId(orderCode))}/assessment`,
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion, items }),
    },
  );
}

export async function prepareOrderSettlement(
  orderCode: string,
  expectedVersion: number,
  depositDeductionVnd: string,
  otherFeeVnd: string,
  settlementNote = '',
) {
  return request<ReturnSettlementOrderDetails>(
    `/api/v1/payments/orders/${encodeURIComponent(orderApiId(orderCode))}/settlement`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion,
        depositDeductionVnd,
        otherFeeVnd,
        settlementNote: settlementNote || undefined,
      }),
    },
  );
}

export async function completeOrderSettlement(orderCode: string) {
  const orderId = orderApiId(orderCode);
  const details = await getReturnSettlementOrder(orderCode);
  const snapshot = await getOrderSettlement(orderCode);
  if (
    snapshot.orderId !== orderId ||
    snapshot.status !== 'RETURN_INSPECTION' ||
    snapshot.canComplete !== true ||
    details.id !== orderId ||
    details.status !== 'RETURN_INSPECTION' ||
    !['PASSED', 'HAS_DAMAGE', 'HAS_MISSING_ITEM'].includes(details.inspectionStatus ?? '')
  )
    throw new ApiClientError(
      409,
      'SETTLEMENT_NOT_READY',
      apiErrorMessage(409, 'SETTLEMENT_NOT_READY'),
    );
  const depositDeductionVnd = String(details.depositDeductionVnd);
  const otherFeeVnd = String(details.otherFeeVnd);
  if (!/^\d+$/.test(depositDeductionVnd) || !/^\d+$/.test(otherFeeVnd))
    throw new ApiClientError(
      409,
      'SETTLEMENT_NOT_READY',
      apiErrorMessage(409, 'SETTLEMENT_NOT_READY'),
    );
  return request<ReturnSettlementOrderDetails>(
    `/api/v1/rentals/orders/${encodeURIComponent(orderId)}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion: details.version,
        depositDeductionVnd,
        otherFeeVnd,
        settlementNote: details.settlementNote ?? undefined,
      }),
    },
  );
}

export interface OpsAgentEvidence {
  sourceType: 'knowledge' | 'live_tool';
  sourceId: string;
  citation?: string | null;
  observedAt?: string | null;
}

export interface OpsAgentFinding {
  findingId: string;
  ruleCode: string;
  ruleVersion?: string | null;
  primaryEntityId?: string | null;
  affectedEntityId?: string | null;
  unitId?: string | null;
  windowStart?: string | null;
  windowEnd?: string | null;
  severity: string;
  status: string;
  evidence: Record<string, unknown>;
  firstDetectedAt?: string | null;
  lastDetectedAt?: string | null;
  sourceObservedAt?: string | null;
  resolvedAt?: string | null;
}

export interface OpsAgentOption {
  optionId: string;
  optionType?: string;
  feasible?: boolean;
  executable?: boolean;
  rank?: number;
  reasonCodes?: string[];
  targetUnit?: Record<string, unknown> | null;
  actionPreview?: Record<string, unknown> | null;
  estimatedMinutes?: number | null;
  estimatedDurationMinutes?: number | null;
  estimatedCostVnd?: number | null;
  estimatedCost?: number | null;
  riskLevel?: string | null;
  riskScore?: number | null;
  riskSummary?: string | null;
  risks?: (string | Record<string, unknown>)[];
}

export interface OpsAgentAnalysis {
  analysisId: string;
  status: 'ACTIVE' | 'STALE';
  outcome: 'READY' | 'NO_FEASIBLE_OPTION';
  observedAt?: string | null;
  sourceObservedAt?: string | null;
  simulatorVersion?: string | null;
  rankingPolicyVersion?: string | null;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'UNKNOWN' | null;
  riskScore?: number | null;
  estimatedDelayMinutes?: number | null;
  reasons?: string[] | null;
  ruleVersion?: string | null;
  evaluatedAt?: string | null;
  before?: Record<string, unknown>;
  options: OpsAgentOption[];
  recommendedOptionId?: string | null;
  narrative?: {
    summary?: string;
    rationale?: string[];
    risks?: string[];
    nextStep?: string | null;
    fallback?: boolean;
  };
}

export interface OpsAgentFindingCase {
  finding?: OpsAgentFinding | null;
  analysis?: OpsAgentAnalysis | null;
  branchId?: string | null;
  caseType?: string | null;
  origin?: string | null;
  ownership?: 'UNCLAIMED' | 'MINE' | 'OTHER';
  claimedAt?: string | null;
  deadlineAt?: string | null;
  version?: number;
  relatedOrders?: {
    orderCode: string;
    status: string;
    plannedStartAt: string;
    plannedDueAt: string;
  }[];
  relatedUnits?: { unitCode: string; operationalStatus: string; conditionGrade: string }[];
}

export interface OpsAgentMessageResult {
  caseId: string;
  state: string;
  message: string;
  evidence: OpsAgentEvidence[];
  pendingConfirmation?: {
    confirmationId: string;
    summary: string;
    expiresAt: string;
    analysisId?: string | null;
    optionId?: string | null;
    action?: {
      toolName: string;
      arguments: Record<string, unknown>;
      expectedVersion: number;
      payloadHash: string;
    } | null;
  } | null;
  pendingApproval?: {
    approvalId: string;
    summary: string;
    requiredPermission: string;
    expiresAt: string;
  } | null;
  completed: boolean;
}

export type OpsAgentCaseResult = OpsAgentMessageResult &
  OpsAgentFindingCase & {
    runStatus?: string | null;
    goal?: {
      summary: string;
      status: string;
      goalType?: string | null;
      skillName?: string | null;
      constraints?: Record<string, unknown>;
      plan?: Record<string, unknown>[];
      successCriteria?: string[];
    } | null;
    stepsUsed?: number;
    tokensUsed?: number;
    terminationReason?: string | null;
    pendingInput?: string | null;
    handoff?: {
      nextAction: string;
      sideEffects: string;
    } | null;
  };

export interface OpsKnowledgeAnswer {
  outcome: 'answered' | 'insufficient_context';
  answer: string;
  sources: {
    documentId: string;
    heading: string;
    citation: string;
    domain: string;
    status: string;
    businessAuthority: boolean;
  }[];
  provisional: boolean;
}

export async function sendOpsAgentMessage(message: string, branchId: string, caseId?: string) {
  return request<OpsAgentMessageResult>('/api/v1/agent/messages', {
    method: 'POST',
    body: JSON.stringify({ message, branchId, ...(caseId ? { caseId } : {}) }),
  });
}

export async function getOpsAgentCase(caseId: string, branchId: string) {
  return request<OpsAgentCaseResult>(`/api/v1/agent/cases/${encodeURIComponent(caseId)}`, {
    headers: { 'X-Branch-Id': branchId },
  });
}

export async function listOpsAgentCases(
  branchId: string,
  options: {
    state?: string;
    ownership?: 'unassigned' | 'mine' | 'all';
    cursor?: string;
    limit?: number;
  } = {},
) {
  const query = new URLSearchParams({ branchId, limit: String(options.limit ?? 50) });
  if (options.state) query.set('state', options.state);
  if (options.ownership) query.set('ownership', options.ownership);
  if (options.cursor) query.set('cursor', options.cursor);
  return request<{ items: OpsAgentCaseResult[]; nextCursor: string | null }>(
    `/api/v1/agent/cases?${query.toString()}`,
    { headers: { 'X-Branch-Id': branchId } },
  );
}

export async function claimOpsAgentCase(caseId: string, branchId: string, expectedVersion: number) {
  return request<OpsAgentCaseResult>(`/api/v1/agent/cases/${encodeURIComponent(caseId)}/claim`, {
    method: 'POST',
    headers: { 'X-Branch-Id': branchId },
    body: JSON.stringify({ expectedVersion }),
  });
}

export async function releaseOpsAgentCase(
  caseId: string,
  branchId: string,
  expectedVersion: number,
) {
  return request<OpsAgentCaseResult>(`/api/v1/agent/cases/${encodeURIComponent(caseId)}/release`, {
    method: 'POST',
    headers: { 'X-Branch-Id': branchId },
    body: JSON.stringify({ expectedVersion }),
  });
}

export async function analyzeOpsAgentCase(
  caseId: string,
  branchId: string,
  expectedVersion: number,
) {
  return request<OpsAgentCaseResult>(`/api/v1/agent/cases/${encodeURIComponent(caseId)}/analyze`, {
    method: 'POST',
    headers: { 'X-Branch-Id': branchId },
    body: JSON.stringify({ expectedVersion }),
  });
}

export async function prepareOpsAgentConfirmation(
  caseId: string,
  branchId: string,
  input: { analysisId: string; expectedVersion: number },
) {
  return request<OpsAgentCaseResult>(
    `/api/v1/agent/cases/${encodeURIComponent(caseId)}/confirmations`,
    { method: 'POST', headers: { 'X-Branch-Id': branchId }, body: JSON.stringify(input) },
  );
}

export type OpsAgentFollowUpChannel = 'IN_PERSON' | 'PHONE' | 'EMAIL' | 'CHAT' | 'SOCIAL';
export type OpsAgentFollowUpOutcome =
  | 'PROMISED_RETURN'
  | 'NO_ANSWER'
  | 'REQUESTED_EXTENSION'
  | 'REFUSED_RETURN'
  | 'CONTACTED'
  | 'OTHER';

export async function prepareOpsAgentOverdueFollowUp(
  caseId: string,
  branchId: string,
  input: {
    analysisId: string;
    expectedVersion: number;
    channel: OpsAgentFollowUpChannel;
    outcome: OpsAgentFollowUpOutcome;
    occurredAt: string;
    promisedReturnAt?: string;
    nextFollowUpAt?: string;
  },
) {
  return request<OpsAgentCaseResult>(
    `/api/v1/agent/cases/${encodeURIComponent(caseId)}/overdue-follow-ups/confirmations`,
    { method: 'POST', headers: { 'X-Branch-Id': branchId }, body: JSON.stringify(input) },
  );
}

export async function confirmOpsAgentCase(
  caseId: string,
  confirmationId: string,
  branchId: string,
) {
  return request<OpsAgentCaseResult>(
    `/api/v1/agent/cases/${encodeURIComponent(caseId)}/confirmations/${encodeURIComponent(confirmationId)}/confirm`,
    { method: 'POST', headers: { 'X-Branch-Id': branchId } },
  );
}

export async function rejectOpsAgentConfirmation(
  caseId: string,
  confirmationId: string,
  branchId: string,
) {
  return request<OpsAgentCaseResult>(
    `/api/v1/agent/cases/${encodeURIComponent(caseId)}/confirmations/${encodeURIComponent(confirmationId)}/reject`,
    { method: 'POST', headers: { 'X-Branch-Id': branchId } },
  );
}

export async function approveOpsAgentAction(approvalId: string, branchId: string) {
  return request<OpsAgentCaseResult>(
    `/api/v1/agent/approvals/${encodeURIComponent(approvalId)}/approve`,
    { method: 'POST', headers: { 'X-Branch-Id': branchId }, body: JSON.stringify({}) },
  );
}

export async function rejectOpsAgentAction(approvalId: string, branchId: string) {
  return request<OpsAgentCaseResult>(
    `/api/v1/agent/approvals/${encodeURIComponent(approvalId)}/reject`,
    { method: 'POST', headers: { 'X-Branch-Id': branchId }, body: JSON.stringify({}) },
  );
}

export async function cancelOpsAgentCase(caseId: string, branchId: string) {
  return request<OpsAgentCaseResult>(`/api/v1/agent/cases/${encodeURIComponent(caseId)}/cancel`, {
    method: 'POST',
    headers: { 'X-Branch-Id': branchId },
  });
}

export async function answerOpsKnowledge(query: string, topK = 5) {
  const response = await request<{ result: OpsKnowledgeAnswer }>('/api/v1/knowledge/answer', {
    method: 'POST',
    body: JSON.stringify({ query, topK }),
  });
  return response.result;
}
