import { randomUUID } from 'node:crypto';

import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../database/prisma.js';
import type { Payment, Prisma } from '../../generated/prisma/client.js';
import { advanceDepositPaymentKey } from '../rentals/advance-deposit.js';
import { validatePickupOrder } from '../rentals/rental.service.js';
import {
  assertDepositDeduction,
  committedRefundTotal,
  damageDueVnd,
  depositDueVnd,
  isClosedBeforePickup,
  rentalDueBeforeExtensionsVnd,
  successfulPaymentTotal,
} from '../rentals/rental-financials.js';
import {
  assertPermission,
  hasPermission,
  requireActor,
  type AuthenticatedActor,
} from '../auth/authorization.js';
import type {
  CancelPaymentInput,
  CreateBankTransferPaymentInput,
  CompleteRefundInput,
  CreatePaymentInput,
  CreateRefundInput,
  FailRefundInput,
  PrepareSettlementInput,
  ReconcileOnlineCheckoutsInput,
  ReconcilePickupCheckoutInput,
} from './payment.schema.js';
import {
  cancelPayosCheckout,
  createPayosCheckout,
  findPayosCheckout,
  getPayosCheckout,
  verifyPayosWebhook,
  type PayosCheckout,
} from './payos.gateway.js';

const transactionOptions = { maxWait: 10_000, timeout: 20_000 } as const;
const checkoutLifetimeMs = 15 * 60_000;
const terminalOrderStatuses = ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW'];
const paymentOrderStatuses = [
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'ACTIVE',
  'RETURN_INSPECTION',
];

function orderInclude() {
  return {
    items: { include: { accessories: true } },
    payments: { include: { refunds: true }, orderBy: { createdAt: 'asc' } },
  } satisfies Prisma.RentalOrderInclude;
}

function paymentInclude() {
  return {
    refunds: { orderBy: { createdAt: 'asc' } },
    order: { select: { id: true, orderCode: true, pickupBranchId: true, customerUserId: true } },
  } satisfies Prisma.PaymentInclude;
}

function requireEmployee(actor: AuthenticatedActor) {
  requireActor(actor);
  if (!actor.employee)
    throw new AppError(403, 'EMPLOYEE_REQUIRED', 'A current employee account is required');
  return actor;
}

function canOwn(actor: AuthenticatedActor, action: 'read' | 'manage', customerUserId: string) {
  return (
    actor.id === customerUserId && hasPermission(actor, { module: 'rentals', action, scope: 'OWN' })
  );
}

function assertRead(
  actor: AuthenticatedActor,
  order: { customerUserId: string; pickupBranchId: string },
) {
  requireActor(actor);
  if (
    !canOwn(actor, 'read', order.customerUserId) &&
    !hasPermission(actor, { module: 'payments', action: 'read', branchId: order.pickupBranchId })
  )
    throw new AppError(403, 'FORBIDDEN', 'Permission denied for this payment');
}

function assertManage(actor: AuthenticatedActor, branchId: string) {
  requireEmployee(actor);
  return assertPermission(actor, { module: 'payments', action: 'manage', branchId });
}
function assertCollect(actor: AuthenticatedActor, branchId: string) {
  requireEmployee(actor);
  if (!canCollect(actor, branchId))
    throw new AppError(403, 'FORBIDDEN', 'Permission denied for payment collection');
}
function canCollect(actor: AuthenticatedActor, branchId: string) {
  return (
    !!actor.employee &&
    (hasPermission(actor, { module: 'payments', action: 'collect', branchId }) ||
      hasPermission(actor, { module: 'payments', action: 'manage', branchId }))
  );
}
function assertRefundApproval(actor: AuthenticatedActor, branchId: string) {
  requireEmployee(actor);
  if (
    !hasPermission(actor, { module: 'refunds', action: 'approve', branchId }) &&
    !hasPermission(actor, { module: 'payments', action: 'manage', branchId })
  )
    throw new AppError(403, 'FORBIDDEN', 'Permission denied for refund approval');
}

function assertCheckout(
  actor: AuthenticatedActor,
  order: { customerUserId: string; pickupBranchId: string },
) {
  requireActor(actor);
  if (canOwn(actor, 'manage', order.customerUserId)) return;
  assertManage(actor, order.pickupBranchId);
}

async function findOrder(orderId: string) {
  const order = await prisma.rentalOrder.findUnique({
    where: { id: orderId },
    include: orderInclude(),
  });
  if (!order) throw new AppError(404, 'RENTAL_ORDER_NOT_FOUND', 'Rental order not found');
  return order;
}

async function lockOrder(tx: Prisma.TransactionClient, orderId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM rental_orders WHERE id = ${orderId}::uuid FOR UPDATE
  `;
  if (!rows.length) throw new AppError(404, 'RENTAL_ORDER_NOT_FOUND', 'Rental order not found');
  return tx.rentalOrder.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude() });
}

async function lockPayment(tx: Prisma.TransactionClient, paymentId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE
  `;
  if (!rows.length) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  return tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { refunds: true } });
}

async function lockRefund(tx: Prisma.TransactionClient, refundId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM refunds WHERE id = ${refundId}::uuid FOR UPDATE
  `;
  if (!rows.length) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found');
  return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
}

function assertPaymentOrderStatus(
  status: string,
  purpose: CreatePaymentInput['purpose'],
  inspectionStatus?: string | null,
) {
  if (terminalOrderStatuses.includes(status))
    throw new AppError(409, 'PAYMENT_NOT_ALLOWED', 'Payments are not allowed for a terminal order');
  if (!paymentOrderStatuses.includes(status))
    throw new AppError(409, 'PAYMENT_NOT_ALLOWED', 'The rental order is not ready for payment');
  if (purpose === 'EXTRA' && !['ACTIVE', 'RETURN_INSPECTION'].includes(status))
    throw new AppError(
      409,
      'PAYMENT_NOT_ALLOWED',
      'Extra payments are allowed for an active rental or after return inspection',
    );
  if (
    purpose === 'EXTRA' &&
    status === 'RETURN_INSPECTION' &&
    inspectionStatus === 'PENDING_ASSESSMENT'
  )
    throw new AppError(
      409,
      'PAYMENT_NOT_ALLOWED',
      'Extra payments must wait until the return assessment is complete',
    );
}

function assertVersion(current: number, expected: number) {
  if (current !== expected)
    throw new AppError(409, 'ORDER_VERSION_CONFLICT', 'Order was changed by another request');
}

function paymentDue(
  order: Prisma.RentalOrderGetPayload<{ include: ReturnType<typeof orderInclude> }>,
  purpose: CreatePaymentInput['purpose'],
) {
  if (purpose === 'RENTAL')
    return rentalDueBeforeExtensionsVnd(
      order.items,
      order.promotionDiscountVnd,
      order.additionalRentalFeeVnd,
    );
  if (purpose === 'DEPOSIT') return depositDueVnd(order.items);
  const extraDue =
    order.additionalRentalFeeVnd + damageDueVnd(order.items) + order.lateFeeVnd + order.otherFeeVnd;
  return extraDue > order.depositDeductionVnd ? extraDue - order.depositDeductionVnd : 0n;
}

function reservedForPurpose(
  payments: { amountVnd: bigint; purpose: string; status: string }[],
  purpose: CreatePaymentInput['purpose'],
) {
  return payments
    .filter(
      (payment) => payment.purpose === purpose && ['SUCCEEDED', 'PENDING'].includes(payment.status),
    )
    .reduce((sum, payment) => sum + payment.amountVnd, 0n);
}

function isUnique(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function idempotencyConflict() {
  throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to a different request');
}

function assertSamePaymentRequest(
  payment: {
    orderId: string;
    purpose: string;
    method: string;
    amountVnd: bigint;
    pickupCheckoutId?: string | null;
  },
  orderId: string,
  input: CreatePaymentInput,
  method: 'CASH' | 'PAYMENT_GATEWAY',
) {
  if (
    payment.pickupCheckoutId ||
    payment.orderId !== orderId ||
    payment.purpose !== input.purpose ||
    payment.method !== method ||
    payment.amountVnd !== input.amountVnd
  )
    idempotencyConflict();
}

function assertSameBankTransferRequest(
  payment: {
    orderId: string;
    purpose: string;
    method: string;
    amountVnd: bigint;
    transactionReference: string | null;
  },
  orderId: string,
  input: CreateBankTransferPaymentInput,
) {
  if (
    payment.orderId !== orderId ||
    payment.purpose !== input.purpose ||
    payment.method !== 'BANK_TRANSFER' ||
    payment.amountVnd !== input.amountVnd ||
    payment.transactionReference !== input.transactionReference
  )
    idempotencyConflict();
}

function assertSameRefundRequest(
  refund: { paymentId: string; amountVnd: bigint; reason: string },
  paymentId: string,
  input: CreateRefundInput,
) {
  if (
    refund.paymentId !== paymentId ||
    refund.amountVnd !== input.amountVnd ||
    refund.reason !== input.reason
  )
    idempotencyConflict();
}

type SettlementOrder = Prisma.RentalOrderGetPayload<{ include: ReturnType<typeof orderInclude> }>;

function refundBalance(order: SettlementOrder, purpose: 'DEPOSIT' | 'RENTAL') {
  const refunds = order.payments
    .filter((payment) => payment.purpose === purpose)
    .flatMap((payment) => payment.refunds);
  const refundedVnd = refunds
    .filter((refund) => refund.status === 'COMPLETED')
    .reduce((sum, refund) => sum + refund.amountVnd, 0n);
  const refundInProgressVnd = committedRefundTotal(refunds) - refundedVnd;
  const retainedVnd =
    purpose === 'DEPOSIT'
      ? order.depositDeductionVnd
      : order.otherFeeVnd - order.depositDeductionVnd;
  const refundRemainingVnd =
    successfulPaymentTotal(order.payments, purpose) -
    (retainedVnd > 0n ? retainedVnd : 0n) -
    refundedVnd;
  const availableVnd = refundRemainingVnd - refundInProgressVnd;
  return {
    refundedVnd,
    refundInProgressVnd,
    refundRemainingVnd,
    refundAvailableVnd: availableVnd > 0n ? availableVnd : 0n,
  };
}

function settlement(order: SettlementOrder) {
  const closed = isClosedBeforePickup(order.status);
  const rentalDue = closed
    ? 0n
    : rentalDueBeforeExtensionsVnd(
        order.items,
        order.promotionDiscountVnd,
        order.additionalRentalFeeVnd,
      );
  const depositDue = closed ? 0n : depositDueVnd(order.items);
  const extraDue =
    order.additionalRentalFeeVnd + damageDueVnd(order.items) + order.lateFeeVnd + order.otherFeeVnd;
  const paidRental = successfulPaymentTotal(order.payments, 'RENTAL');
  const paidDeposit = successfulPaymentTotal(order.payments, 'DEPOSIT');
  const paidExtra = successfulPaymentTotal(order.payments, 'EXTRA');
  const depositRefund = refundBalance(order, 'DEPOSIT');
  const rentalRemainingVnd = closed ? 0n : rentalDue - paidRental;
  const depositRemainingVnd = closed ? 0n : depositDue - paidDeposit;
  const extraBalanceVnd = extraDue - paidExtra - order.depositDeductionVnd;
  const extraRemainingVnd = !closed && extraBalanceVnd > 0n ? extraBalanceVnd : 0n;
  const outstandingVnd =
    (rentalRemainingVnd > 0n ? rentalRemainingVnd : 0n) +
    (extraRemainingVnd > 0n ? extraRemainingVnd : 0n);

  return {
    rental: {
      dueVnd: rentalDue,
      paidVnd: paidRental,
      remainingVnd: rentalRemainingVnd,
      ...(closed && refundBalance(order, 'RENTAL')),
    },
    deposit: {
      dueVnd: depositDue,
      paidVnd: paidDeposit,
      deductionVnd: order.depositDeductionVnd,
      ...depositRefund,
    },
    extra: { dueVnd: extraDue, paidVnd: paidExtra, remainingVnd: extraRemainingVnd },
    outstandingVnd,
    canPickup: !closed && rentalRemainingVnd <= 0n && depositRemainingVnd <= 0n,
    canComplete:
      !closed &&
      rentalRemainingVnd <= 0n &&
      extraRemainingVnd <= 0n &&
      depositRefund.refundRemainingVnd === 0n,
  };
}

interface PickupCheckout {
  payment: Payment;
  allocations: Payment[];
  amountVnd: bigint;
}

function pickupCheckoutFor(order: PaymentOrder, paymentId?: string): PickupCheckout | undefined {
  const payment = order.payments.findLast(
    (item) =>
      item.pickupCheckoutId === item.id &&
      item.providerOrderCode !== null &&
      (!paymentId || item.id === paymentId),
  );
  if (!payment) return undefined;
  const allocations = order.payments.filter(
    (item) => item.pickupCheckoutId === payment.pickupCheckoutId,
  );
  return {
    payment,
    allocations,
    amountVnd: allocations.reduce((sum, item) => sum + item.amountVnd, 0n),
  };
}

function pendingPickupCollection(order: PaymentOrder) {
  return order.payments.some(
    (payment) =>
      (payment.purpose === 'RENTAL' || payment.purpose === 'DEPOSIT') &&
      payment.status === 'PENDING',
  );
}

function settlementResponse(actor: AuthenticatedActor, order: PaymentOrder) {
  const advancePayment =
    order.status === 'PENDING_DEPOSIT'
      ? order.payments.find(
          (payment) => payment.idempotencyKey === advanceDepositPaymentKey(order.id),
        )
      : undefined;
  const collect = canCollect(actor, order.pickupBranchId);
  const checkout = collect ? pickupCheckoutFor(order) : undefined;
  return {
    orderId: order.id,
    status: order.status,
    ...settlement(order),
    pendingPickupCollection: pendingPickupCollection(order),
    onlineCheckouts: order.payments
      .filter((payment) => isOpenOnlineCheckout(order.id, payment))
      .map((payment) => ({
        id: payment.id,
        purpose: payment.purpose,
        amountVnd: payment.amountVnd,
        expiresAt: payment.expiresAt,
        issue: payment.failureReason,
      })),
    pickupQrAvailable: collect && !!env.PAYOS_ORDER_CODE_PREFIX,
    pickupCheckout: checkout
      ? {
          id: checkout.payment.id,
          amountVnd: checkout.amountVnd,
          status: checkout.payment.status,
          providerStatus: checkout.payment.providerStatus,
          checkoutUrl: checkout.payment.checkoutUrl,
          qrCode: checkout.payment.qrCode,
          expiresAt: checkout.payment.expiresAt,
          issue: checkout.payment.status === 'PENDING' ? checkout.payment.failureReason : null,
        }
      : null,
    advanceDepositIssue:
      advancePayment?.status === 'PENDING' ? advancePayment.failureReason : undefined,
  };
}

export async function getSettlement(actor: AuthenticatedActor, orderId: string) {
  const order = await findOrder(orderId);
  assertRead(actor, order);
  return settlementResponse(actor, order);
}

export async function listPayments(actor: AuthenticatedActor, orderId: string) {
  const order = await findOrder(orderId);
  assertRead(actor, order);
  return order.payments;
}

export async function listRefunds(actor: AuthenticatedActor, orderId: string) {
  const order = await findOrder(orderId);
  assertRead(actor, order);
  return order.payments.flatMap((payment) =>
    payment.refunds.map((refund) => ({
      ...refund,
      paymentId: payment.id,
      paymentPurpose: payment.purpose,
    })),
  );
}

export async function getPayment(actor: AuthenticatedActor, paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: paymentInclude(),
  });
  if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  assertRead(actor, payment.order);
  return payment;
}

export async function getPaymentByIdempotencyKey(
  actor: AuthenticatedActor,
  idempotencyKey: string,
) {
  const payment = await prisma.payment.findUnique({
    where: { idempotencyKey },
    include: paymentInclude(),
  });
  if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  assertRead(actor, payment.order);
  return payment;
}

export async function getRefundByIdempotencyKey(actor: AuthenticatedActor, idempotencyKey: string) {
  const refund = await prisma.refund.findUnique({
    where: { idempotencyKey },
    include: { payment: { include: { order: true } } },
  });
  if (!refund) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found');
  assertRead(actor, refund.payment.order);
  return refund;
}

export async function createCashPayment(
  actor: AuthenticatedActor,
  orderId: string,
  input: CreatePaymentInput,
) {
  requireEmployee(actor);
  const existing = await prisma.payment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    assertSamePaymentRequest(existing, orderId, input, 'CASH');
    const payment = await getPayment(actor, existing.id);
    assertCollect(actor, payment.order.pickupBranchId);
    return payment;
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      assertCollect(actor, order.pickupBranchId);
      assertPaymentOrderStatus(order.status, input.purpose, order.inspectionStatus);
      const due = paymentDue(order, input.purpose);
      const reserved = reservedForPurpose(order.payments, input.purpose);
      if (due - reserved < input.amountVnd)
        throw new AppError(
          409,
          'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
          'Payment exceeds the outstanding balance',
        );
      return tx.payment.create({
        data: {
          orderId,
          purpose: input.purpose,
          method: 'CASH',
          amountVnd: input.amountVnd,
          idempotencyKey: input.idempotencyKey,
          status: 'SUCCEEDED',
          recordedBy: actor.id,
          paidAt: new Date(),
        },
        include: paymentInclude(),
      });
    }, transactionOptions);
  } catch (error) {
    if (!isUnique(error)) throw error;
    const payment = await prisma.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (!payment) throw error;
    assertSamePaymentRequest(payment, orderId, input, 'CASH');
    return getPayment(actor, payment.id);
  }
}

export async function createBankTransferPayment(
  actor: AuthenticatedActor,
  orderId: string,
  input: CreateBankTransferPaymentInput,
) {
  requireEmployee(actor);
  const existing = await prisma.payment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    assertSameBankTransferRequest(existing, orderId, input);
    const payment = await getPayment(actor, existing.id);
    assertCollect(actor, payment.order.pickupBranchId);
    return payment;
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      assertCollect(actor, order.pickupBranchId);
      assertPaymentOrderStatus(order.status, input.purpose, order.inspectionStatus);
      const due = paymentDue(order, input.purpose);
      const reserved = reservedForPurpose(order.payments, input.purpose);
      if (due - reserved < input.amountVnd)
        throw new AppError(
          409,
          'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
          'Payment exceeds the outstanding balance',
        );
      return tx.payment.create({
        data: {
          orderId,
          purpose: input.purpose,
          method: 'BANK_TRANSFER',
          amountVnd: input.amountVnd,
          transactionReference: input.transactionReference,
          idempotencyKey: input.idempotencyKey,
          status: 'SUCCEEDED',
          recordedBy: actor.id,
          paidAt: new Date(),
        },
        include: paymentInclude(),
      });
    }, transactionOptions);
  } catch (error) {
    if (!isUnique(error)) throw error;
    const payment = await prisma.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (!payment) {
      const referenceConflict = await prisma.payment.findFirst({
        where: { method: 'BANK_TRANSFER', transactionReference: input.transactionReference },
        select: { id: true },
      });
      if (referenceConflict)
        throw new AppError(
          409,
          'BANK_TRANSFER_REFERENCE_CONFLICT',
          'Bank transfer transaction reference already exists',
        );
      throw error;
    }
    assertSameBankTransferRequest(payment, orderId, input);
    return getPayment(actor, payment.id);
  }
}

function gatewayAmount(amountVnd: bigint) {
  if (amountVnd > BigInt(Number.MAX_SAFE_INTEGER))
    throw new AppError(400, 'INVALID_PAYMENT_AMOUNT', 'Payment amount is too large for payOS');
  return Number(amountVnd);
}

async function nextPayosOrderCode(tx: Prisma.TransactionClient, prefix: number) {
  const [sequence] = await tx.$queryRaw<{ orderCode: bigint }[]>`
    SELECT nextval('payment_provider_order_code_seq') AS "orderCode"
  `;
  if (!sequence?.orderCode)
    throw new AppError(500, 'PAYMENT_ORDER_CODE_FAILED', 'Could not create payment order code');
  return BigInt(prefix) * 1_000_000_000_000n + sequence.orderCode;
}

function checkoutResponse(payment: Awaited<ReturnType<typeof getPayment>>) {
  return {
    payment,
    checkoutUrl: payment.checkoutUrl,
    qrCode: payment.qrCode,
    expiresAt: payment.expiresAt,
  };
}

async function initializePayosCheckout(
  payment: Awaited<ReturnType<typeof getPayment>>,
  advance = false,
) {
  const orderCode = Number(payment.providerOrderCode);
  if (!Number.isSafeInteger(orderCode))
    throw new AppError(500, 'PAYMENT_ORDER_CODE_FAILED', 'Invalid payment order code');
  const { expiresAt } = payment;
  if (advance && (!expiresAt || expiresAt.getTime() <= Date.now()))
    throw new AppError(409, 'DEPOSIT_HOLD_EXPIRED', 'The online deposit hold has expired');

  let checkout;
  if (payment.providerPaymentId) {
    try {
      checkout = await getPayosCheckout(orderCode);
    } catch {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_STATUS_UNKNOWN',
        'payOS checkout status is unknown; retry with the same idempotency key',
      );
    }
  } else {
    try {
      const returnUrl = new URL(
        `/don-cua-toi/${encodeURIComponent(payment.order.orderCode)}`,
        env.WEB_URL,
      );
      const cancelUrl = new URL(returnUrl);
      returnUrl.searchParams.set('checkout', 'return');
      cancelUrl.searchParams.set('checkout', 'cancel');
      checkout = await createPayosCheckout({
        orderCode,
        amountVnd: gatewayAmount(payment.amountVnd),
        description: advance ? `COC ${String(orderCode).slice(-5)}` : `CRS ${orderCode}`,
        returnUrl: returnUrl.href,
        cancelUrl: cancelUrl.href,
        ...(expiresAt && { expiresAt }),
      });
    } catch (creationError) {
      if (creationError instanceof AppError) throw creationError;
      try {
        checkout = await getPayosCheckout(orderCode);
      } catch {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_STATUS_UNKNOWN',
          'payOS checkout status is unknown; retry with the same idempotency key',
        );
      }
    }
  }

  if (checkout.orderCode !== orderCode || checkout.amountVnd !== Number(payment.amountVnd))
    throw new AppError(
      409,
      'PAYMENT_RECONCILIATION_REQUIRED',
      'The payOS payment link does not match this payment',
    );

  const data: Prisma.PaymentUpdateManyMutationInput = {
    providerPaymentId: checkout.paymentLinkId,
    providerStatus: checkout.status,
    checkoutUrl: checkout.checkoutUrl,
    qrCode: checkout.qrCode,
    expiresAt: expiresAt ?? checkout.expiredAt,
    failureReason: null,
    ...(!advance && checkout.status === 'CANCELLED' ? { status: 'CANCELLED' as const } : {}),
    ...(!advance && ['EXPIRED', 'FAILED'].includes(checkout.status)
      ? { status: 'FAILED' as const }
      : {}),
  };
  const updated = advance
    ? await prisma.payment
        .updateMany({ where: { id: payment.id, status: 'PENDING' }, data })
        .then(() =>
          prisma.payment.findUniqueOrThrow({
            where: { id: payment.id },
            include: paymentInclude(),
          }),
        )
    : await prisma.payment.update({
        where: { id: payment.id },
        data,
        include: paymentInclude(),
      });
  if (advance && updated.status !== 'PENDING') return updated;
  if (checkout.status === 'PENDING') return updated;
  throw new AppError(
    409,
    'PAYMENT_RECONCILIATION_REQUIRED',
    `The payOS payment link is ${checkout.status}; wait for reconciliation`,
  );
}

export async function createCheckout(
  actor: AuthenticatedActor,
  orderId: string,
  input: CreatePaymentInput,
) {
  gatewayAmount(input.amountVnd);
  const advance = input.idempotencyKey === advanceDepositPaymentKey(orderId);
  const existing = await prisma.payment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    assertSamePaymentRequest(existing, orderId, input, 'PAYMENT_GATEWAY');
    const payment = await getPayment(actor, existing.id);
    assertCheckout(actor, payment.order);
    if (
      advance &&
      payment.status === 'PENDING' &&
      payment.expiresAt &&
      payment.expiresAt <= new Date()
    )
      throw new AppError(409, 'DEPOSIT_HOLD_EXPIRED', 'The online deposit hold has expired');
    if (!advance && payment.status === 'PENDING' && isOnlineCheckoutExpired(payment)) {
      await reconcileOnlineCheckout(orderId, payment, true);
      const closed = await getPayment(actor, payment.id);
      if (closed.status === 'PENDING')
        throw new AppError(
          409,
          'PAYMENT_RECONCILIATION_REQUIRED',
          'The expired payOS link must be reconciled first',
        );
      return checkoutResponse(closed);
    }
    if (
      payment.status === 'PENDING' &&
      (!payment.providerPaymentId || payment.providerStatus !== 'PENDING')
    )
      return checkoutResponse(await initializePayosCheckout(payment, advance));
    return checkoutResponse(payment);
  }

  const orderCodePrefix = env.PAYOS_ORDER_CODE_PREFIX;
  if (!orderCodePrefix)
    throw new AppError(503, 'PAYMENT_GATEWAY_UNAVAILABLE', 'payOS is not configured');

  let payment;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      assertCheckout(actor, order);
      if (advance) {
        if (
          order.status !== 'PENDING_DEPOSIT' ||
          input.purpose !== 'DEPOSIT' ||
          input.amountVnd !== order.advanceDepositVnd ||
          !order.depositHoldUntil
        )
          throw new AppError(
            409,
            'PAYMENT_NOT_ALLOWED',
            'The advance deposit does not match the order',
          );
        if (order.depositHoldUntil <= new Date())
          throw new AppError(409, 'DEPOSIT_HOLD_EXPIRED', 'The online deposit hold has expired');
      } else {
        assertPaymentOrderStatus(order.status, input.purpose, order.inspectionStatus);
      }
      const due = paymentDue(order, input.purpose);
      const reserved = reservedForPurpose(order.payments, input.purpose);
      if (due - reserved < input.amountVnd)
        throw new AppError(
          409,
          'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
          'Payment exceeds the outstanding balance',
        );
      const orderCode = await nextPayosOrderCode(tx, orderCodePrefix);
      return tx.payment.create({
        data: {
          orderId,
          purpose: input.purpose,
          method: 'PAYMENT_GATEWAY',
          amountVnd: input.amountVnd,
          idempotencyKey: input.idempotencyKey,
          status: 'PENDING',
          provider: 'PAYOS',
          providerStatus: 'INITIALIZING',
          providerOrderCode: orderCode,
          expiresAt: advance ? order.depositHoldUntil : new Date(Date.now() + checkoutLifetimeMs),
          recordedBy: actor.employee ? actor.id : null,
        },
        include: paymentInclude(),
      });
    }, transactionOptions);
  } catch (error) {
    if (!isUnique(error)) throw error;
    const duplicate = await prisma.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (!duplicate) throw error;
    assertSamePaymentRequest(duplicate, orderId, input, 'PAYMENT_GATEWAY');
    const loaded = await getPayment(actor, duplicate.id);
    assertCheckout(actor, loaded.order);
    if (
      loaded.status === 'PENDING' &&
      (!loaded.providerPaymentId || loaded.providerStatus !== 'PENDING')
    )
      return checkoutResponse(await initializePayosCheckout(loaded, advance));
    return checkoutResponse(loaded);
  }

  return checkoutResponse(await initializePayosCheckout(payment, advance));
}

type PaymentOrder = Awaited<ReturnType<typeof lockOrder>>;
type AdvancePayment = Awaited<ReturnType<typeof lockPayment>>;
type ProviderState = Pick<
  PayosCheckout,
  'paymentLinkId' | 'orderCode' | 'amountVnd' | 'amountPaidVnd' | 'status'
>;

function matchesAdvancePayment(order: PaymentOrder, payment: AdvancePayment) {
  return (
    payment.idempotencyKey === advanceDepositPaymentKey(order.id) &&
    payment.method === 'PAYMENT_GATEWAY' &&
    payment.provider === 'PAYOS' &&
    payment.purpose === 'DEPOSIT' &&
    payment.amountVnd === order.advanceDepositVnd &&
    order.items.length > 0 &&
    order.items.every((item) => item.unitId && item.allocationStatus === 'HELD')
  );
}

function matchesProviderState(
  payment: Pick<Payment, 'providerOrderCode' | 'providerPaymentId' | 'amountVnd'>,
  provider: ProviderState,
  amountVnd = payment.amountVnd,
) {
  return (
    Number.isSafeInteger(provider.orderCode) &&
    BigInt(provider.orderCode) === payment.providerOrderCode &&
    provider.amountVnd === Number(amountVnd) &&
    (!payment.providerPaymentId || provider.paymentLinkId === payment.providerPaymentId)
  );
}

const closedPayosStates = ['CANCELLED', 'EXPIRED', 'FAILED'];
type PickupProviderState = ProviderState & Partial<Pick<PayosCheckout, 'checkoutUrl' | 'qrCode'>>;

async function reservePickupCheckout(
  actor: AuthenticatedActor,
  orderId: string,
  expectedVersion: number,
  prefix: number,
) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    assertCollect(actor, order.pickupBranchId);
    assertVersion(order.version, expectedVersion);
    const now = Date.now();
    if (
      order.status !== 'READY_FOR_PICKUP' ||
      now < order.plannedStartAt.getTime() ||
      now >= order.plannedDueAt.getTime()
    )
      throw new AppError(409, 'PAYMENT_NOT_ALLOWED', 'Chỉ tạo mã QR khi đơn đã đến giờ giao đồ.');

    const previous = pickupCheckoutFor(order);
    if (previous?.payment.status === 'PENDING') return previous;
    if (pendingPickupCollection(order))
      throw new AppError(
        409,
        'PAYMENT_RECONCILIATION_REQUIRED',
        'Đối soát khoản thu đang chờ trước khi tạo mã QR.',
      );

    const portions = (['RENTAL', 'DEPOSIT'] as const)
      .map((purpose) => ({
        purpose,
        amountVnd: paymentDue(order, purpose) - successfulPaymentTotal(order.payments, purpose),
      }))
      .filter(({ amountVnd }) => amountVnd > 0n);
    if (!portions.length) return undefined;

    const amountVnd = portions.reduce((sum, portion) => sum + portion.amountVnd, 0n);
    gatewayAmount(amountVnd);
    const pickupCheckoutId = randomUUID();
    const providerOrderCode = await nextPayosOrderCode(tx, prefix);
    const expiresAt = new Date(Math.min(now + checkoutLifetimeMs, order.plannedDueAt.getTime()));
    const allocations = await tx.payment.createManyAndReturn({
      data: portions.map((portion, index) => ({
        ...portion,
        orderId,
        pickupCheckoutId,
        method: 'PAYMENT_GATEWAY',
        status: 'PENDING',
        provider: 'PAYOS',
        idempotencyKey: `pickup:${pickupCheckoutId}:${portion.purpose}`,
        recordedBy: actor.id,
        expiresAt,
        ...(index === 0 && {
          id: pickupCheckoutId,
          providerOrderCode,
          providerStatus: 'INITIALIZING',
        }),
      })),
    });
    const payment = allocations.find((item) => item.providerOrderCode === providerOrderCode);
    if (!payment)
      throw new AppError(500, 'PAYMENT_ORDER_CODE_FAILED', 'Could not create pickup checkout');
    return { payment, allocations, amountVnd };
  }, transactionOptions);
}

function assertPickupProviderMatch(checkout: PickupCheckout, provider: ProviderState) {
  if (!matchesProviderState(checkout.payment, provider, checkout.amountVnd))
    throw new AppError(
      409,
      'PAYMENT_RECONCILIATION_REQUIRED',
      'Thông tin giao dịch không khớp với mã QR của đơn.',
    );
}

async function applyPickupProviderState(
  tx: Prisma.TransactionClient,
  order: PaymentOrder,
  checkout: PickupCheckout,
  provider: PickupProviderState | null,
) {
  const { payment, allocations, amountVnd } = checkout;
  if (provider) assertPickupProviderMatch(checkout, provider);
  if (payment.status === 'SUCCEEDED') return 'already_succeeded';
  if (payment.status !== 'PENDING' || allocations.some((item) => item.status !== 'PENDING'))
    return 'terminal_payment';

  const confirmedPaid = provider?.status === 'PAID' && provider.amountPaidVnd === Number(amountVnd);
  const fitsBalance =
    order.status === 'READY_FOR_PICKUP' &&
    allocations.every(
      (item) =>
        paymentDue(order, item.purpose) - successfulPaymentTotal(order.payments, item.purpose) >=
        item.amountVnd,
    );
  const paid = confirmedPaid && fitsBalance;
  const expiredWithoutLink =
    !provider &&
    !payment.providerPaymentId &&
    !!payment.expiresAt &&
    payment.expiresAt <= new Date();
  const closed =
    expiredWithoutLink ||
    (!payment.failureReason &&
      provider?.amountPaidVnd === 0 &&
      closedPayosStates.includes(provider.status));
  const issue =
    !paid && (provider?.status === 'PAID' || (provider?.amountPaidVnd ?? 0) > 0)
      ? 'Số tiền chuyển chưa khớp với khoản phải thu. Kiểm tra lại giao dịch trước khi giao đồ.'
      : undefined;

  // Every purpose is reserved and confirmed together while the order is locked.
  if (paid || closed) {
    await tx.payment.updateMany({
      where: { orderId: order.id, pickupCheckoutId: payment.pickupCheckoutId },
      data: {
        status: paid ? 'SUCCEEDED' : 'CANCELLED',
        providerStatus: provider?.status ?? 'EXPIRED',
        ...(paid && { paidAt: new Date() }),
        failureReason: null,
      },
    });
  }
  if (provider) {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        providerPaymentId: provider.paymentLinkId,
        providerStatus: provider.status,
        ...(provider.checkoutUrl && { checkoutUrl: provider.checkoutUrl }),
        ...(provider.qrCode && { qrCode: provider.qrCode }),
        ...(issue && { failureReason: issue }),
      },
    });
  }
  return paid ? 'succeeded' : closed ? 'closed' : issue ? 'amount_mismatch' : 'pending';
}

async function savePickupProviderState(
  orderId: string,
  paymentId: string,
  provider: PickupProviderState | null,
  actor?: AuthenticatedActor,
) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (actor) assertCollect(actor, order.pickupBranchId);
    const checkout = pickupCheckoutFor(order, paymentId);
    if (!checkout) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy mã QR của đơn.');
    return applyPickupProviderState(tx, order, checkout, provider);
  }, transactionOptions);
}

async function persistPickupProviderState(
  actor: AuthenticatedActor,
  orderId: string,
  paymentId: string,
  provider: PickupProviderState | null,
) {
  await savePickupProviderState(orderId, paymentId, provider, actor);
  return getSettlement(actor, orderId);
}

async function findPickupProviderState(checkout: PickupCheckout) {
  try {
    return await findPayosCheckout(Number(checkout.payment.providerOrderCode));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      502,
      'PAYMENT_GATEWAY_STATUS_UNKNOWN',
      'Chưa xác minh được giao dịch với payOS.',
    );
  }
}

async function resolvePickupProviderState(checkout: PickupCheckout, cancel: boolean) {
  const provider: PickupProviderState | null = await findPickupProviderState(checkout);
  if (
    !provider ||
    checkout.payment.failureReason ||
    !(cancel || (checkout.payment.expiresAt && checkout.payment.expiresAt <= new Date()))
  )
    return provider;
  assertPickupProviderMatch(checkout, provider);
  if (provider.status !== 'PENDING' || provider.amountPaidVnd !== 0) return provider;
  try {
    return await cancelPayosCheckout(provider.paymentLinkId, 'Studio closed pickup QR', true);
  } catch {
    // A payment may have arrived just before cancellation.
    return findPickupProviderState(checkout);
  }
}

export async function createPickupCheckout(
  actor: AuthenticatedActor,
  orderId: string,
  expectedVersion: number,
) {
  const order = await findOrder(orderId);
  assertRead(actor, order);
  assertCollect(actor, order.pickupBranchId);
  const prefix = env.PAYOS_ORDER_CODE_PREFIX;
  if (!prefix)
    throw new AppError(503, 'PAYMENT_GATEWAY_UNAVAILABLE', 'Chưa bật thanh toán QR tại quầy.');
  await validatePickupOrder(actor, orderId, expectedVersion);
  const checkout = await reservePickupCheckout(actor, orderId, expectedVersion, prefix);
  if (!checkout || checkout.payment.providerPaymentId) return getSettlement(actor, orderId);

  const { payment, amountVnd } = checkout;
  const expiresAt = payment.expiresAt;
  if (!expiresAt || expiresAt <= new Date())
    return reconcilePickupCheckout(actor, orderId, { checkoutId: payment.id, action: 'REFRESH' });

  let provider: PayosCheckout | null;
  try {
    provider = await createPayosCheckout(
      {
        orderCode: Number(payment.providerOrderCode),
        amountVnd: gatewayAmount(amountVnd),
        description: `GIAO ${payment.providerOrderCode}`,
        expiresAt,
      },
      true,
    );
  } catch (error) {
    if (error instanceof AppError) throw error;
    // Reuse the order code if the request reached payOS before the response was lost.
    provider = await findPickupProviderState(checkout);
  }
  if (provider && provider.status !== 'PENDING' && provider.amountPaidVnd === undefined)
    provider = await findPickupProviderState(checkout);
  if (!provider)
    throw new AppError(
      502,
      'PAYMENT_GATEWAY_STATUS_UNKNOWN',
      'Chưa tạo được mã QR. Hãy thử lại trên đơn này.',
    );
  return persistPickupProviderState(actor, orderId, payment.id, provider);
}

export async function reconcilePickupCheckout(
  actor: AuthenticatedActor,
  orderId: string,
  input: ReconcilePickupCheckoutInput,
) {
  const order = await findOrder(orderId);
  assertRead(actor, order);
  assertCollect(actor, order.pickupBranchId);
  const checkout = pickupCheckoutFor(order, input.checkoutId);
  if (!checkout) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy mã QR của đơn.');
  if (checkout.payment.status !== 'PENDING') return settlementResponse(actor, order);

  const provider = await resolvePickupProviderState(checkout, input.action === 'CANCEL');
  const snapshot = await persistPickupProviderState(actor, orderId, checkout.payment.id, provider);
  if (
    input.action === 'CANCEL' &&
    snapshot.pickupCheckout?.id === input.checkoutId &&
    snapshot.pickupCheckout.status === 'PENDING' &&
    !snapshot.pickupCheckout.issue
  )
    throw new AppError(
      409,
      'PAYMENT_CANCELLATION_NOT_CONFIRMED',
      'payOS chưa xác nhận hủy mã QR. Hãy kiểm tra lại.',
    );
  return snapshot;
}

async function settleGatewayPayment(
  tx: Prisma.TransactionClient,
  order: PaymentOrder,
  paymentId: string,
  providerPaymentId: string,
) {
  await tx.payment.update({
    where: { id: paymentId },
    data: {
      status: 'SUCCEEDED',
      providerStatus: 'PAID',
      providerPaymentId,
      paidAt: new Date(),
      failureReason: null,
    },
  });
  if (order.status !== 'PENDING_DEPOSIT') return;
  await tx.rentalOrderItem.updateMany({
    where: { orderId: order.id, allocationStatus: 'HELD' },
    data: { allocationStatus: 'CONFIRMED' },
  });
  await tx.rentalOrder.update({
    where: { id: order.id },
    data: { status: 'CONFIRMED', depositHoldUntil: null, version: { increment: 1 } },
  });
  await tx.rentalOrderEvent.create({
    data: {
      orderId: order.id,
      eventType: 'ORDER_CONFIRMED',
      fromStatus: 'PENDING_DEPOSIT',
      toStatus: 'CONFIRMED',
      metadataJson: { advancePaymentId: paymentId },
    },
  });
}

async function releaseAdvanceHold(tx: Prisma.TransactionClient, orderId: string, reason: string) {
  await tx.rentalOrderItem.updateMany({
    where: { orderId, allocationStatus: 'HELD' },
    data: { allocationStatus: 'RELEASED' },
  });
  await tx.rentalOrder.update({
    where: { id: orderId },
    data: { status: 'CANCELLED', depositHoldUntil: null, version: { increment: 1 } },
  });
  await tx.rentalOrderEvent.create({
    data: {
      orderId,
      eventType: 'CANCELLED',
      fromStatus: 'PENDING_DEPOSIT',
      toStatus: 'CANCELLED',
      metadataJson: { reason },
    },
  });
}

async function reconcileAdvanceDeposit(snapshot: PaymentOrder, now: Date) {
  if (snapshot.status !== 'PENDING_DEPOSIT' || !snapshot.depositHoldUntil) return false;
  const expired = snapshot.depositHoldUntil <= now;
  const key = advanceDepositPaymentKey(snapshot.id);
  const observedPayment = snapshot.payments.find((payment) => payment.idempotencyKey === key);
  let provider: ProviderState | null | undefined;
  if (observedPayment?.status === 'PENDING' && observedPayment.providerOrderCode !== null) {
    provider = await findPayosCheckout(Number(observedPayment.providerOrderCode));
    if (
      expired &&
      provider?.status === 'PENDING' &&
      provider.amountPaidVnd === 0 &&
      matchesProviderState(observedPayment, provider)
    ) {
      provider = await cancelPayosCheckout(provider.paymentLinkId, 'Rental hold expired', true);
    }
  }
  if (!observedPayment && !expired) return false;

  return prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, snapshot.id);
    if (order.status !== 'PENDING_DEPOSIT' || !order.depositHoldUntil) return false;
    const paymentRef = order.payments.find((payment) => payment.idempotencyKey === key);
    // A new checkout or webhook may have completed while the provider status was fetched.
    if (paymentRef?.id !== observedPayment?.id) return false;
    if (paymentRef) {
      const payment = await lockPayment(tx, paymentRef.id);
      if (payment.status !== 'PENDING' || !matchesAdvancePayment(order, payment)) return false;
      if (provider && matchesProviderState(payment, provider)) {
        if (provider.status === 'PAID' && provider.amountPaidVnd === Number(payment.amountVnd)) {
          await settleGatewayPayment(tx, order, payment.id, provider.paymentLinkId);
          return true;
        }
        if ((provider.amountPaidVnd ?? 0) > 0) {
          const failureReason =
            'Khoản chuyển chưa khớp số tiền cọc. Studio cần đối soát trước khi xác nhận.';
          if (payment.failureReason !== failureReason)
            await tx.payment.update({ where: { id: payment.id }, data: { failureReason } });
          return false;
        }
        if (
          !['CANCELLED', 'EXPIRED', 'FAILED'].includes(provider.status) ||
          provider.amountPaidVnd !== 0
        )
          return false;
      } else if (!(
        provider === null &&
        order.depositHoldUntil <= now &&
        !payment.providerPaymentId
      )) {
        return false;
      }
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'CANCELLED',
          providerStatus: provider?.status ?? 'NOT_FOUND',
          failureReason: 'Deposit checkout closed without a payment',
        },
      });
    } else if (order.depositHoldUntil > now) {
      return false;
    }
    await releaseAdvanceHold(
      tx,
      order.id,
      expired
        ? 'Đã hết thời gian đặt cọc và giao dịch chưa được thanh toán.'
        : 'Phiên đặt cọc đã được đóng.',
    );
    return true;
  }, transactionOptions);
}

export async function refreshAdvanceDeposit(actor: AuthenticatedActor, orderId: string) {
  const order = await findOrder(orderId);
  assertCheckout(actor, order);
  try {
    await reconcileAdvanceDeposit(order, new Date());
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      502,
      'PAYMENT_GATEWAY_STATUS_UNKNOWN',
      'Deposit status could not be verified',
    );
  }
  return getSettlement(actor, orderId);
}

export async function processExpiredAdvanceDeposits(now = new Date(), limit = 50) {
  const orders = await prisma.rentalOrder.findMany({
    where: { status: 'PENDING_DEPOSIT', depositHoldUntil: { lte: now } },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
    take: limit,
  });
  let processed = 0;
  for (const { id } of orders) {
    try {
      if (await reconcileAdvanceDeposit(await findOrder(id), now)) {
        processed += 1;
        continue;
      }
    } catch {
      logger.warn({ orderId: id }, 'Advance deposit reconciliation will be retried');
    }
    await prisma.rentalOrder.updateMany({
      where: { id, status: 'PENDING_DEPOSIT' },
      data: { updatedAt: new Date() },
    });
  }
  return { scanned: orders.length, processed };
}

type OnlineCheckout = Pick<
  Payment,
  | 'id'
  | 'method'
  | 'status'
  | 'provider'
  | 'pickupCheckoutId'
  | 'idempotencyKey'
  | 'providerOrderCode'
  | 'providerPaymentId'
  | 'amountVnd'
  | 'expiresAt'
  | 'createdAt'
>;

/** A payOS link for one balance, as opposed to a counter QR or the advance deposit. */
function isOpenOnlineCheckout(orderId: string, payment: OnlineCheckout) {
  return (
    payment.status === 'PENDING' &&
    payment.method === 'PAYMENT_GATEWAY' &&
    payment.provider === 'PAYOS' &&
    !payment.pickupCheckoutId &&
    payment.idempotencyKey !== advanceDepositPaymentKey(orderId)
  );
}

function isOnlineCheckoutExpired(
  payment: Pick<Payment, 'expiresAt' | 'createdAt'>,
  now = new Date(),
) {
  const deadline = payment.expiresAt?.getTime() ?? payment.createdAt.getTime() + checkoutLifetimeMs;
  return deadline <= now.getTime();
}

/** Settles a paid link, or closes it once payOS confirms that no money arrived. */
async function reconcileOnlineCheckout(orderId: string, observed: OnlineCheckout, close: boolean) {
  const orderCode = Number(observed.providerOrderCode);
  const find = async () => {
    try {
      return await findPayosCheckout(orderCode);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_STATUS_UNKNOWN',
        'Chưa xác minh được giao dịch với payOS.',
      );
    }
  };
  const assertMatch = (state: ProviderState | null) => {
    if (state && !matchesProviderState(observed, state))
      throw new AppError(
        409,
        'PAYMENT_RECONCILIATION_REQUIRED',
        'Thông tin giao dịch không khớp với link thanh toán của đơn.',
      );
  };

  let provider: ProviderState | null = await find();
  assertMatch(provider);
  if (close && provider?.status === 'PENDING' && provider.amountPaidVnd === 0) {
    try {
      provider = await cancelPayosCheckout(provider.paymentLinkId, 'Payment link closed', true);
    } catch {
      // A payment may have arrived just before cancellation.
      provider = await find();
    }
    assertMatch(provider);
  }

  return prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const payment = await lockPayment(tx, observed.id);
    if (!isOpenOnlineCheckout(orderId, payment)) return false;
    if (
      provider?.status === 'PAID' &&
      provider.amountPaidVnd === Number(payment.amountVnd) &&
      paymentOrderStatuses.includes(order.status) &&
      paymentDue(order, payment.purpose) -
        successfulPaymentTotal(order.payments, payment.purpose) >=
        payment.amountVnd
    ) {
      await settleGatewayPayment(tx, order, payment.id, provider.paymentLinkId);
      return true;
    }
    const neverCreated =
      !provider && !payment.providerPaymentId && isOnlineCheckoutExpired(payment);
    if (
      neverCreated ||
      (provider?.amountPaidVnd === 0 && closedPayosStates.includes(provider.status))
    ) {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'CANCELLED',
          providerStatus: provider?.status ?? 'NOT_FOUND',
          failureReason: 'Payment link closed without a payment',
        },
      });
      return true;
    }
    const received = provider?.status === 'PAID' || (provider?.amountPaidVnd ?? 0) > 0;
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        ...(provider && { providerStatus: provider.status }),
        failureReason: received
          ? 'Số tiền khách chuyển chưa khớp với khoản phải thu. Studio cần đối chiếu trên payOS.'
          : null,
      },
    });
    return false;
  }, transactionOptions);
}

export async function reconcileOnlineCheckouts(
  actor: AuthenticatedActor,
  orderId: string,
  input: ReconcileOnlineCheckoutsInput,
) {
  const order = await findOrder(orderId);
  assertRead(actor, order);
  if (!canOwn(actor, 'manage', order.customerUserId)) assertCollect(actor, order.pickupBranchId);
  const open = order.payments.filter((payment) => isOpenOnlineCheckout(orderId, payment));
  for (const payment of open)
    await reconcileOnlineCheckout(
      orderId,
      payment,
      input.action === 'CANCEL' || isOnlineCheckoutExpired(payment),
    );
  const snapshot = await getSettlement(actor, orderId);
  if (input.action === 'CANCEL' && snapshot.onlineCheckouts.some((checkout) => !checkout.issue))
    throw new AppError(
      409,
      'PAYMENT_CANCELLATION_NOT_CONFIRMED',
      'payOS chưa xác nhận đóng link thanh toán. Hãy kiểm tra lại.',
    );
  return snapshot;
}

/** Frees orders whose online link or counter QR was abandoned, or whose webhook was lost. */
export async function processExpiredCheckouts(now = new Date(), limit = 50) {
  const candidates = await prisma.payment.findMany({
    where: {
      status: 'PENDING',
      method: 'PAYMENT_GATEWAY',
      provider: 'PAYOS',
      providerOrderCode: { not: null },
      order: { status: { not: 'PENDING_DEPOSIT' } },
      OR: [
        { expiresAt: { lte: now } },
        { expiresAt: null, createdAt: { lte: new Date(now.getTime() - checkoutLifetimeMs) } },
      ],
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, orderId: true },
    take: limit,
  });
  let processed = 0;
  for (const { id, orderId } of candidates) {
    try {
      const order = await findOrder(orderId);
      const payment = order.payments.find((item) => item.id === id);
      const checkout = pickupCheckoutFor(order, id);
      if (checkout) {
        const provider = await resolvePickupProviderState(checkout, false);
        const result = await savePickupProviderState(orderId, id, provider);
        if (result === 'succeeded' || result === 'closed') processed += 1;
      } else if (payment && (await reconcileOnlineCheckout(orderId, payment, true))) {
        processed += 1;
      }
    } catch {
      logger.warn({ orderId, paymentId: id }, 'Expired checkout reconciliation will be retried');
    }
    // Move unresolved links to the back of the queue so they cannot starve the others.
    await prisma.payment.updateMany({
      where: { id, status: 'PENDING' },
      data: { updatedAt: new Date() },
    });
  }
  return { scanned: candidates.length, processed };
}

export async function prepareSettlement(
  actor: AuthenticatedActor,
  orderId: string,
  input: PrepareSettlementInput,
) {
  return prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    assertManage(actor, order.pickupBranchId);
    if (order.status !== 'RETURN_INSPECTION')
      throw new AppError(
        409,
        'SETTLEMENT_NOT_ALLOWED',
        'Settlement can be prepared after return inspection',
      );
    if (order.inspectionStatus === 'PENDING_ASSESSMENT')
      throw new AppError(
        409,
        'ASSESSMENT_REQUIRED',
        'Return assessment must be completed before settlement',
      );
    assertVersion(order.version, input.expectedVersion);
    const deposits = depositDueVnd(order.items);
    const paidDeposit = successfulPaymentTotal(order.payments, 'DEPOSIT');
    const extraDue =
      order.additionalRentalFeeVnd +
      damageDueVnd(order.items) +
      order.lateFeeVnd +
      input.otherFeeVnd;
    const paidExtra = successfulPaymentTotal(order.payments, 'EXTRA');
    assertDepositDeduction(input.depositDeductionVnd, deposits, paidDeposit, extraDue, paidExtra);
    const hasFinancialActivity =
      order.payments.some(
        (payment) =>
          payment.purpose === 'EXTRA' &&
          (['PENDING', 'PROCESSING'].includes(payment.status) ||
            (payment.status === 'SUCCEEDED' &&
              !!order.returnedAt &&
              payment.createdAt >= order.returnedAt)),
      ) ||
      order.payments.some((payment) =>
        payment.refunds.some((refund) =>
          ['REQUESTED', 'PROCESSING', 'COMPLETED'].includes(refund.status),
        ),
      );
    const settlementChanged =
      order.otherFeeVnd !== input.otherFeeVnd ||
      order.depositDeductionVnd !== input.depositDeductionVnd ||
      (order.settlementNote ?? null) !== (input.settlementNote ?? null);
    if (hasFinancialActivity && settlementChanged)
      throw new AppError(
        409,
        'SETTLEMENT_LOCKED',
        'Settlement cannot change after a pending or post-return extra payment or an active refund exists',
      );
    return tx.rentalOrder.update({
      where: { id: order.id },
      data: {
        otherFeeVnd: input.otherFeeVnd,
        depositDeductionVnd: input.depositDeductionVnd,
        settlementNote: input.settlementNote ?? null,
        version: { increment: 1 },
      },
      include: orderInclude(),
    });
  }, transactionOptions);
}

export async function cancelPayment(
  actor: AuthenticatedActor,
  paymentId: string,
  input: CancelPaymentInput,
) {
  const target = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: paymentInclude(),
  });
  if (!target) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  assertCheckout(actor, target.order);
  if (target.pickupCheckoutId)
    throw new AppError(409, 'INVALID_PAYMENT_TRANSITION', 'Hãy hủy mã QR từ màn giao trang phục.');
  if (target.status === 'CANCELLED') return target;
  if (
    target.status !== 'PENDING' ||
    target.method !== 'PAYMENT_GATEWAY' ||
    target.provider !== 'PAYOS' ||
    !target.providerPaymentId
  )
    throw new AppError(
      409,
      'INVALID_PAYMENT_TRANSITION',
      'Only pending payOS payments can be cancelled',
    );
  const orderCode = Number(target.providerOrderCode);
  if (!Number.isSafeInteger(orderCode))
    throw new AppError(
      409,
      'PAYMENT_RECONCILIATION_REQUIRED',
      'Payment has no valid payOS order code',
    );
  let providerState;
  try {
    providerState = await cancelPayosCheckout(target.providerPaymentId, input.reason);
  } catch (error) {
    if (error instanceof AppError) throw error;
    try {
      providerState = await getPayosCheckout(orderCode);
    } catch {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_STATUS_UNKNOWN',
        'payOS cancellation status is unknown; retry this cancellation',
      );
    }
  }
  if (
    providerState.paymentLinkId !== target.providerPaymentId ||
    providerState.orderCode !== orderCode ||
    providerState.amountVnd !== Number(target.amountVnd)
  )
    throw new AppError(
      409,
      'PAYMENT_RECONCILIATION_REQUIRED',
      'payOS cancellation does not match this payment',
    );
  if (providerState.status === 'PAID')
    throw new AppError(409, 'PAYMENT_ALREADY_PAID', 'payOS reports this payment as paid');
  if (providerState.status !== 'CANCELLED')
    throw new AppError(
      409,
      'PAYMENT_CANCELLATION_NOT_CONFIRMED',
      'payOS did not confirm cancellation',
    );
  const advance = target.idempotencyKey === advanceDepositPaymentKey(target.orderId);
  if (advance && providerState.amountPaidVnd !== 0)
    throw new AppError(
      409,
      'PAYMENT_RECONCILIATION_REQUIRED',
      'The deposit may have received funds',
    );
  return prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, target.orderId);
    assertCheckout(actor, order);
    const payment = await lockPayment(tx, paymentId);
    if (payment.status !== 'PENDING' || payment.method !== 'PAYMENT_GATEWAY')
      throw new AppError(
        409,
        'INVALID_PAYMENT_TRANSITION',
        'Only pending payments can be cancelled',
      );
    const cancelled = await tx.payment.update({
      where: { id: payment.id },
      data: { status: 'CANCELLED', providerStatus: 'CANCELLED', failureReason: input.reason },
      include: paymentInclude(),
    });
    if (advance && order.status === 'PENDING_DEPOSIT')
      await releaseAdvanceHold(tx, order.id, 'Phiên đặt cọc đã được đóng.');
    return cancelled;
  }, transactionOptions);
}

export async function handlePayosWebhook(payload: unknown) {
  const data = await verifyPayosWebhook(payload);
  const eventId = `${data.paymentLinkId}:${data.reference}`;
  const payloadJson = JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue;
  const prior = await prisma.providerWebhookEvent.findFirst({
    where: { provider: 'PAYOS', eventId },
  });
  if (prior) return { processed: false, reason: 'duplicate', status: prior.processingStatus };

  const target = await prisma.payment.findFirst({
    where: { provider: 'PAYOS', providerOrderCode: BigInt(data.orderCode) },
    select: { id: true, orderId: true, pickupCheckoutId: true, providerPaymentId: true },
  });
  if (!target) {
    try {
      await prisma.providerWebhookEvent.create({
        data: {
          provider: 'PAYOS',
          eventId,
          eventType: data.code === '00' ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_NOTIFICATION',
          payloadJson,
          processedAt: new Date(),
          processingStatus: 'IGNORED',
          errorMessage: 'Payment not found',
        },
      });
    } catch (error) {
      if (!isUnique(error)) throw error;
    }
    return { processed: false, reason: 'payment_not_found', status: 'IGNORED' };
  }

  // PayOS notifies each transfer. Check the paid total before settling a split checkout.
  let pickupProvider: PayosCheckout | undefined;
  if (
    target.pickupCheckoutId &&
    data.code === '00' &&
    data.currency === 'VND' &&
    Number.isSafeInteger(data.amount) &&
    data.amount > 0 &&
    (!target.providerPaymentId || target.providerPaymentId === data.paymentLinkId)
  ) {
    try {
      pickupProvider = await getPayosCheckout(data.orderCode, true);
    } catch {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_STATUS_UNKNOWN',
        'Pickup payment could not be verified',
      );
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, target.orderId);
      const payment = await lockPayment(tx, target.id);
      const eventBase = {
        paymentId: payment.id,
        provider: 'PAYOS',
        eventId,
        eventType: data.code === '00' ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_NOTIFICATION',
        payloadJson,
        processedAt: new Date(),
      } satisfies Omit<Prisma.ProviderWebhookEventUncheckedCreateInput, 'processingStatus'>;

      if (payment.pickupCheckoutId) {
        const checkout = pickupCheckoutFor(order, payment.id);
        const result =
          checkout &&
          pickupProvider?.paymentLinkId === data.paymentLinkId &&
          !closedPayosStates.includes(pickupProvider.status) &&
          matchesProviderState(payment, pickupProvider, checkout.amountVnd)
            ? await applyPickupProviderState(tx, order, checkout, pickupProvider)
            : 'payment_mismatch';
        const confirmed = result === 'succeeded' || result === 'already_succeeded';
        await tx.providerWebhookEvent.create({
          data: {
            ...eventBase,
            processingStatus: confirmed ? 'PROCESSED' : 'REVIEW_REQUIRED',
            ...(confirmed ? {} : { errorMessage: `Pickup payment: ${result}` }),
          },
        });
        return {
          processed: result === 'succeeded',
          status: confirmed ? 'PROCESSED' : 'REVIEW_REQUIRED',
        };
      }

      if (
        data.code !== '00' ||
        data.currency !== 'VND' ||
        BigInt(data.amount) !== payment.amountVnd ||
        payment.method !== 'PAYMENT_GATEWAY' ||
        payment.provider !== 'PAYOS' ||
        (payment.providerPaymentId !== null && payment.providerPaymentId !== data.paymentLinkId)
      ) {
        await tx.providerWebhookEvent.create({
          data: {
            ...eventBase,
            processingStatus: 'REVIEW_REQUIRED',
            errorMessage: 'Webhook data does not match the pending payment',
          },
        });
        return { processed: false, reason: 'payment_mismatch', status: 'REVIEW_REQUIRED' };
      }

      if (payment.status === 'SUCCEEDED') {
        await tx.providerWebhookEvent.create({
          data: { ...eventBase, processingStatus: 'PROCESSED' },
        });
        return { processed: false, reason: 'already_succeeded', status: 'PROCESSED' };
      }
      if (payment.status !== 'PENDING') {
        await tx.providerWebhookEvent.create({
          data: {
            ...eventBase,
            processingStatus: 'REVIEW_REQUIRED',
            errorMessage: `Payment is already ${payment.status}`,
          },
        });
        return { processed: false, reason: 'terminal_payment', status: 'REVIEW_REQUIRED' };
      }

      if (terminalOrderStatuses.includes(order.status)) {
        await tx.providerWebhookEvent.create({
          data: {
            ...eventBase,
            processingStatus: 'REVIEW_REQUIRED',
            errorMessage: `Rental order is already ${order.status}`,
          },
        });
        return { processed: false, reason: 'terminal_order', status: 'REVIEW_REQUIRED' };
      }

      if (order.status === 'PENDING_DEPOSIT' && !matchesAdvancePayment(order, payment)) {
        await tx.providerWebhookEvent.create({
          data: {
            ...eventBase,
            processingStatus: 'REVIEW_REQUIRED',
            errorMessage: 'Advance deposit does not match a held rental',
          },
        });
        return { processed: false, reason: 'advance_deposit_mismatch', status: 'REVIEW_REQUIRED' };
      }

      const due = paymentDue(order, payment.purpose);
      const paid = successfulPaymentTotal(order.payments, payment.purpose);
      if (due - paid < payment.amountVnd) {
        await tx.providerWebhookEvent.create({
          data: {
            ...eventBase,
            processingStatus: 'REVIEW_REQUIRED',
            errorMessage: 'Payment exceeds the outstanding balance',
          },
        });
        return { processed: false, reason: 'amount_exceeds_balance', status: 'REVIEW_REQUIRED' };
      }

      await settleGatewayPayment(tx, order, payment.id, data.paymentLinkId);
      await tx.providerWebhookEvent.create({
        data: { ...eventBase, processingStatus: 'PROCESSED' },
      });
      return { processed: true, status: 'PROCESSED' };
    }, transactionOptions);
  } catch (error) {
    if (!isUnique(error)) throw error;
    const duplicate = await prisma.providerWebhookEvent.findFirst({
      where: { provider: 'PAYOS', eventId },
    });
    return {
      processed: false,
      reason: 'duplicate',
      status: duplicate?.processingStatus ?? 'PROCESSED',
    };
  }
}

function assertRefundable(order: SettlementOrder, payment: SettlementOrder['payments'][number]) {
  const closed = isClosedBeforePickup(order.status);
  if (
    payment.status !== 'SUCCEEDED' ||
    (payment.purpose !== 'DEPOSIT' && !(closed && payment.purpose === 'RENTAL')) ||
    (!closed && order.status !== 'RETURN_INSPECTION')
  )
    throw new AppError(
      409,
      'REFUND_NOT_ALLOWED',
      'Khoản thu hoặc trạng thái đơn chưa đủ điều kiện hoàn tiền.',
    );
  if (order.status === 'RETURN_INSPECTION' && order.inspectionStatus === 'PENDING_ASSESSMENT')
    throw new AppError(409, 'REFUND_NOT_ALLOWED', 'Cần kiểm tra đồ trả trước khi hoàn cọc.');
  return payment.purpose;
}

export async function createRefund(
  actor: AuthenticatedActor,
  paymentId: string,
  input: CreateRefundInput,
) {
  requireEmployee(actor);
  const existing = await prisma.refund.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    assertSameRefundRequest(existing, paymentId, input);
    const payment = await getPayment(actor, existing.paymentId);
    assertManage(actor, payment.order.pickupBranchId);
    return existing;
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const target = await tx.payment.findUnique({
        where: { id: paymentId },
        select: { orderId: true },
      });
      if (!target) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
      const order = await lockOrder(tx, target.orderId);
      assertManage(actor, order.pickupBranchId);
      const payment = order.payments.find((candidate) => candidate.id === paymentId);
      if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
      const purpose = assertRefundable(order, payment);
      const sourceAvailable = payment.amountVnd - committedRefundTotal(payment.refunds);
      if (
        input.amountVnd > sourceAvailable ||
        input.amountVnd > refundBalance(order, purpose).refundAvailableVnd
      )
        throw new AppError(
          409,
          'REFUND_AMOUNT_EXCEEDS_BALANCE',
          'Refund exceeds the available refundable balance',
        );
      return tx.refund.create({
        data: {
          paymentId,
          amountVnd: input.amountVnd,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          requestedBy: actor.id,
        },
      });
    }, transactionOptions);
  } catch (error) {
    if (!isUnique(error)) throw error;
    const refund = await prisma.refund.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (!refund) throw error;
    assertSameRefundRequest(refund, paymentId, input);
    return refund;
  }
}

export async function completeRefund(
  actor: AuthenticatedActor,
  refundId: string,
  input: CompleteRefundInput,
) {
  const method = input.method ?? null;
  const transactionReference = 'transactionReference' in input ? input.transactionReference : null;
  return prisma.$transaction(async (tx) => {
    const target = await tx.refund.findUnique({
      where: { id: refundId },
      select: { payment: { select: { orderId: true } } },
    });
    if (!target) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found');
    const order = await lockOrder(tx, target.payment.orderId);
    assertRefundApproval(actor, order.pickupBranchId);
    const refund = await lockRefund(tx, refundId);
    if (
      refund.status === 'COMPLETED' &&
      refund.method === method &&
      refund.providerRefundId === transactionReference
    )
      return refund;
    if (!['REQUESTED', 'PROCESSING'].includes(refund.status))
      throw new AppError(
        409,
        'INVALID_REFUND_TRANSITION',
        'Refund cannot be completed from its current status',
      );
    if (transactionReference) {
      const duplicate = await tx.refund.findFirst({
        where: { providerRefundId: transactionReference, id: { not: refund.id } },
        select: { id: true },
      });
      if (duplicate)
        throw new AppError(
          409,
          'REFUND_REFERENCE_CONFLICT',
          'Refund transaction reference already exists',
        );
    }
    const payment = order.payments.find((candidate) => candidate.id === refund.paymentId);
    if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
    const purpose = assertRefundable(order, payment);
    const balance = refundBalance(order, purpose);
    if (
      balance.refundRemainingVnd < balance.refundInProgressVnd ||
      payment.amountVnd < committedRefundTotal(payment.refunds)
    )
      throw new AppError(
        409,
        'REFUND_AMOUNT_EXCEEDS_BALANCE',
        'Refund exceeds the available refundable balance',
      );
    return tx.refund.update({
      where: { id: refund.id },
      data: {
        status: 'COMPLETED',
        approvedBy: actor.id,
        method,
        providerRefundId: transactionReference,
        completedAt: new Date(),
        failureReason: null,
      },
    });
  }, transactionOptions);
}

export async function failRefund(
  actor: AuthenticatedActor,
  refundId: string,
  input: FailRefundInput,
) {
  return prisma.$transaction(async (tx) => {
    const target = await tx.refund.findUnique({
      where: { id: refundId },
      select: { payment: { select: { orderId: true } } },
    });
    if (!target) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found');
    const order = await lockOrder(tx, target.payment.orderId);
    assertRefundApproval(actor, order.pickupBranchId);
    const refund = await lockRefund(tx, refundId);
    if (!['REQUESTED', 'PROCESSING'].includes(refund.status))
      throw new AppError(
        409,
        'INVALID_REFUND_TRANSITION',
        'Refund cannot fail from its current status',
      );
    return tx.refund.update({
      where: { id: refund.id },
      data: { status: 'FAILED', approvedBy: actor.id, failureReason: input.reason },
    });
  }, transactionOptions);
}
