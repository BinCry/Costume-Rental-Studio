import { AppError } from '../../common/errors/app-error.js';

export interface PricedRentalItem {
  billableDays: number;
  unitDailyPriceVnd: bigint;
  unitDepositVnd: bigint;
}

export interface ReturnedRentalItem {
  damageFeeVnd: bigint;
  missingFeeVnd: bigint;
  accessories: { damageFeeVnd: bigint; missingFeeVnd: bigint }[];
}

export function rentalDueVnd(items: PricedRentalItem[], promotionDiscountVnd: bigint) {
  return (
    items.reduce((sum, item) => sum + item.unitDailyPriceVnd * BigInt(item.billableDays), 0n) -
    promotionDiscountVnd
  );
}

/**
 * Extension days remain in item snapshots for operational scheduling, while their price is
 * collected as EXTRA. This keeps the original rental payment balance stable.
 */
export function rentalDueBeforeExtensionsVnd(
  items: PricedRentalItem[],
  promotionDiscountVnd: bigint,
  additionalRentalFeeVnd: bigint,
) {
  return rentalDueVnd(items, promotionDiscountVnd) - additionalRentalFeeVnd;
}

export function depositDueVnd(items: PricedRentalItem[]) {
  return items.reduce((sum, item) => sum + item.unitDepositVnd, 0n);
}

export function damageDueVnd(items: ReturnedRentalItem[]) {
  return items.reduce(
    (sum, item) =>
      sum +
      item.damageFeeVnd +
      item.missingFeeVnd +
      item.accessories.reduce((accessorySum, accessory) => {
        return accessorySum + accessory.damageFeeVnd + accessory.missingFeeVnd;
      }, 0n),
    0n,
  );
}

export function successfulPaymentTotal(
  payments: { amountVnd: bigint; purpose: string; status: string }[],
  purpose: 'RENTAL' | 'DEPOSIT' | 'EXTRA',
) {
  return payments
    .filter((payment) => payment.status === 'SUCCEEDED' && payment.purpose === purpose)
    .reduce((sum, payment) => sum + payment.amountVnd, 0n);
}

export function assertDepositDeduction(
  deductionVnd: bigint,
  depositVnd: bigint,
  paidDepositVnd: bigint,
  extraDueVnd: bigint,
  paidExtraVnd: bigint,
) {
  if (deductionVnd > depositVnd || deductionVnd > paidDepositVnd)
    throw new AppError(400, 'INVALID_DEPOSIT_DEDUCTION', 'Số tiền trừ vượt quá tiền cọc đã thu.');
  const unpaidFeesVnd = extraDueVnd > paidExtraVnd ? extraDueVnd - paidExtraVnd : 0n;
  if (deductionVnd > unpaidFeesVnd)
    throw new AppError(
      400,
      'INVALID_DEPOSIT_DEDUCTION',
      'Chỉ được trừ cọc để thanh toán khoản phí còn thiếu.',
      { maxDeductionVnd: unpaidFeesVnd.toString() },
    );
}

export function isClosedBeforePickup(status: string) {
  return status === 'CANCELLED' || status === 'NO_SHOW';
}

export function committedRefundTotal(refunds: { status: string; amountVnd: bigint }[]) {
  return refunds
    .filter((refund) => ['REQUESTED', 'PROCESSING', 'COMPLETED'].includes(refund.status))
    .reduce((total, refund) => total + refund.amountVnd, 0n);
}
