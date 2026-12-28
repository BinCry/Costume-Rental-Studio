import { logger } from '../../config/logger.js';
import { prisma } from '../../database/prisma.js';
import {
  processExpiredAdvanceDeposits,
  processExpiredCheckouts,
} from '../payments/payment.service.js';
import { markAutomaticNoShow } from './rental.service.js';

/**
 * Automatically releases reservations that were prepared for pickup but were
 * not collected before the policy no-show grace period elapsed.
 *
 * The operation is deliberately idempotent: each order is locked and its
 * status is checked again inside the transaction before being changed.
 */
export async function processAutomaticNoShows(now = new Date(), limit = 50) {
  const candidates = await prisma.rentalOrder.findMany({
    where: {
      status: 'READY_FOR_PICKUP',
      plannedStartAt: { lte: now },
      payments: { none: { status: 'PENDING' } },
    },
    select: { id: true },
    orderBy: { plannedStartAt: 'asc' },
    take: limit,
  });
  let processed = 0;

  for (const candidate of candidates) {
    if (await markAutomaticNoShow(candidate.id, now)) processed += 1;
  }

  return { scanned: candidates.length, processed };
}

export function startRentalMaintenance(intervalMilliseconds = 60_000) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const [noShows, deposits, checkouts] = await Promise.allSettled([
        processAutomaticNoShows(),
        processExpiredAdvanceDeposits(),
        processExpiredCheckouts(),
      ]);
      if (noShows.status === 'rejected')
        logger.error({ err: noShows.reason }, 'Automatic no-show processing failed');
      else if (noShows.value.processed > 0)
        logger.info(noShows.value, 'Automatic no-show processing completed');
      if (deposits.status === 'rejected')
        logger.error({ err: deposits.reason }, 'Expired deposit processing failed');
      else if (deposits.value.processed > 0)
        logger.info(deposits.value, 'Expired deposits processed');
      if (checkouts.status === 'rejected')
        logger.error({ err: checkouts.reason }, 'Expired checkout processing failed');
      else if (checkouts.value.processed > 0)
        logger.info(checkouts.value, 'Expired checkouts processed');
    } catch (error: unknown) {
      logger.error({ err: error }, 'Automatic no-show processing failed');
    } finally {
      running = false;
    }
  };

  void run();
  const timer = setInterval(() => void run(), intervalMilliseconds);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
