export type DemoScenario =
  | 'normal'
  | 'loading'
  | 'empty'
  | 'error'
  | 'conflict'
  | 'version'
  | 'cancelled'
  | 'permission'
  | 'bankPending'
  | 'refundFailed'
  | 'barcodeMissing'
  | 'barcodeOtherBranch'
  | 'unitBlocked';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
export type OrderStatus =
  | 'DRAFT'
  | 'PENDING_CONFIRMATION'
  | 'PENDING_DEPOSIT'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'ACTIVE'
  | 'RETURN_INSPECTION'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'NO_SHOW';

export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  sizes: string[];
  colors: string[];
  imagePosition: 'left' | 'center' | 'right' | 'missing';
  priceFrom: number;
  depositFrom: number;
  availableAtFixturePeriod: boolean;
  description: string;
  /** Published image from the catalog API; absent in fixture data. */
  imageUrl?: string;
  imageAlt?: string;
  rentalCount?: number;
  reviewSummary?: { average: number; count: number };
  /** Public variant IDs and price snapshots used by availability checks. */
  apiVariants?: {
    id: string;
    code: string;
    size: string;
    color: string;
    edition?: string;
    price: number;
    deposit: number;
  }[];
}

export interface UnitOption {
  code: string;
  variant: string;
  /** API variant key used to match an available unit to the correct order line. */
  apiVariantId?: string;
  status: 'READY' | 'CLEANING' | 'REPAIR';
  availableAtFixturePeriod: boolean;
  note?: string;
}

export interface OrderItem {
  id: string;
  costume: string;
  variant: string;
  unitCode?: string;
  unitStatus?: string;
  apiUnitId?: string;
  /** API-only variant key used to search eligible replacement units. */
  apiVariantId?: string;
  /** API allocation state is used to offer only units still held by the customer for return. */
  apiAllocationStatus?: string;
  apiReturnConditionGrade?: string;
  apiIsMissing?: boolean;
  accessories?: {
    id: string;
    name?: string;
    quantityOut: number;
    quantityReturned?: number | null;
  }[];
}

export interface MoneyLine {
  label: string;
  amount: number;
  status: string;
  tone: Tone;
  /** Các phần cấu thành khoản này, ví dụ cọc giữ chỗ và cọc còn lại. */
  parts?: MoneyLine[];
}

export interface Order {
  id: string;
  status: OrderStatus;
  version: number;
  customer: string;
  phone: string;
  branch: string;
  pickup: string;
  returnAt: string;
  returnedAt?: string;
  /** API timestamps used for availability checks; fixtures may omit them. */
  apiPlannedStartAt?: string;
  apiPlannedDueAt?: string;
  advanceDepositVnd?: number;
  /** Discount already subtracted from the rental line. */
  discountVnd?: number;
  promotionCode?: string;
  depositHoldUntil?: string;
  refundUpdatedAt?: string;
  refundPendingAmount?: number;
  dayPolicy: string;
  items: OrderItem[];
  /** API payments used to distinguish recorded, pending, and remaining amounts at handover. */
  apiPayments?: {
    purpose: string;
    amount: number;
    status: string;
    transactionReference?: string | null;
    method?: string;
    checkoutUrl?: string | null;
    qrCode?: string | null;
    expiresAt?: string | null;
  }[];
  money: MoneyLine[];
  /** Why return fees were charged and how they were paid, for staff and customers. */
  feeNote?: string;
  history: string[];
  note: string;
  eligibleUnits: UnitOption[];
  availabilityError?: string;
  pickupExpired?: boolean;
  quoteExpired?: boolean;
}

export interface QueueTask {
  id: string;
  orderId: string;
  due: string;
  customer: string;
  phone: string;
  barcode?: string;
  task: string;
  urgency: string;
  group: 'Quá hạn' | 'Trong 2 giờ tới' | 'Hôm nay' | 'Ngày khác' | 'Chờ xác nhận lâu';
  kind: 'pending' | 'handover' | 'return' | 'inspection' | 'overdue' | 'payment';
  owner: string;
  branch: string;
  workDate: string;
  status: 'Cần xử lý' | 'Đang xử lý';
}

export interface BookingDraft {
  costumeId: string;
  variant: string;
  quantity: number;
  /** Customer booking lines; older staff flows still use the fields above. */
  items?: { costumeId: string; variant: string; quantity: number }[];
  branch: string;
  pickup: string;
  returnAt: string;
  name: string;
  phone: string;
  note: string;
  /** Checked out from the cart, so the ordered items leave it. */
  fromCart?: boolean;
}

export function bookingItems(draft: BookingDraft) {
  return draft.items?.length
    ? draft.items
    : [{ costumeId: draft.costumeId, variant: draft.variant, quantity: draft.quantity }];
}

export interface QuoteSnapshot {
  id: string;
  expiresAt: string;
  expiresAtIso?: string;
  daysLabel: string;
  pricePerDay: number;
  quantity: number;
  available?: boolean;
  lines?: {
    variantId: string;
    variantLabel: string;
    quantity: number;
    availableUnits: number;
    pricePerDay: number;
    rental: number;
    deposit: number;
  }[];
  rental: number;
  deposit: number;
  advanceDepositVnd?: number;
  discount: number;
  promotionCode?: string;
  amountDueAtPickup: number;
  policy: string;
  policyVersionId?: string;
  lateGraceMinutes?: number;
  lateFeePercentPerDay?: number;
  freeCancelBeforeHours?: number;
  lateCancelFeePercent?: number;
}

export class FixtureIssue extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
