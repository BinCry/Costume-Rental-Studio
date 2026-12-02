import { env } from '../../config/env.js';

const holdMilliseconds = 15 * 60_000;

export function advanceDepositPlan(totalDeposit: bigint, pickup: Date, now = Date.now()) {
  if (totalDeposit === 0n) return { amountVnd: 0n, holdUntil: null };

  const deadline = Math.floor(Math.min(now + holdMilliseconds, pickup.getTime()) / 1_000) * 1_000;
  if (!env.PAYOS_ORDER_CODE_PREFIX || deadline <= now) return undefined;

  return { amountVnd: (totalDeposit + 3n) / 4n, holdUntil: new Date(deadline) };
}

export function advanceDepositPaymentKey(orderId: string) {
  return `booking-deposit:${orderId}`;
}
