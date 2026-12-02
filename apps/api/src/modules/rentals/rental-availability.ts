import type { OrderStatus, Prisma } from '../../generated/prisma/client.js';

export const occupiedOrderStatuses = [
  'PENDING_DEPOSIT',
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'ACTIVE',
  'RETURN_INSPECTION',
] satisfies OrderStatus[];

export function conflictingRentalItems(
  from: Date,
  until: Date,
  now = new Date(),
): Prisma.RentalOrderItemWhereInput {
  return {
    OR: [
      {
        allocationStatus: { in: ['HELD', 'CONFIRMED', 'ACTIVE'] },
        order: { status: { in: occupiedOrderStatuses } },
        occupiedFrom: { lt: until },
        occupiedUntil: { gt: from },
      },
      {
        allocationStatus: 'ACTIVE',
        order: { status: { in: ['ACTIVE', 'RETURN_INSPECTION'] }, plannedDueAt: { lt: now } },
      },
    ],
  };
}

export function availableRentalUnitsWhere(
  variantId: string,
  branchId: string,
  from: Date,
  until: Date,
): Prisma.CostumeUnitWhereInput {
  return {
    variantId,
    currentBranchId: branchId,
    operationalStatus: 'READY',
    orderItems: {
      none: conflictingRentalItems(from, until),
    },
    blocks: {
      none: {
        status: { in: ['PLANNED', 'IN_PROGRESS'] },
        blockedFrom: { lt: until },
        blockedUntil: { gt: from },
      },
    },
    transferItems: {
      none: { transfer: { status: { in: ['REQUESTED', 'APPROVED', 'IN_TRANSIT'] } } },
    },
  };
}
