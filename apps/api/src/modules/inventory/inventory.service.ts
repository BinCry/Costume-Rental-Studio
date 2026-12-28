import { AppError } from '../../common/errors/app-error.js';
import { phoneSearchDigits } from '../../common/validation/phone.js';
import { pageResult, pagination } from '../../common/http/query.js';
import { prisma } from '../../database/prisma.js';
import type { OrderStatus, Prisma } from '../../generated/prisma/client.js';
import { assertPermission, requireActor, type AuthenticatedActor } from '../auth/authorization.js';
import { lockActiveBranch } from '../branches/branch.service.js';
import { occupiedOrderStatuses } from '../rentals/rental-availability.js';
import type {
  ChangeUnitStatusInput,
  ActiveRentalListInput,
  CreateUnitInput,
  EventListInput,
  InspectUnitInput,
  ListUnitsInput,
  RetireUnitInput,
  UpdateUnitInput,
} from './inventory.schema.js';

const activeOrderStatuses = [
  'DRAFT',
  'PENDING_CONFIRMATION',
  ...occupiedOrderStatuses,
] satisfies OrderStatus[];

/** The unit is still in the studio but already belongs to an upcoming order. */
const reservedOrderStatuses = [
  'PENDING_DEPOSIT',
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
] satisfies OrderStatus[];

async function lockUnit(transaction: Prisma.TransactionClient, unitId: string) {
  const rows = await transaction.$queryRaw<{ id: string }[]>`
    SELECT id FROM costume_units WHERE id = ${unitId}::uuid FOR UPDATE
  `;
  if (rows.length === 0) throw new AppError(404, 'UNIT_NOT_FOUND', 'Costume unit not found');
  return transaction.costumeUnit.findUniqueOrThrow({ where: { id: unitId } });
}

async function lockActiveVariant(transaction: Prisma.TransactionClient, variantId: string) {
  const rows = await transaction.$queryRaw<
    { variantStatus: string; modelStatus: string; categoryStatus: string }[]
  >`
    SELECT v.status AS "variantStatus", m.status AS "modelStatus", c.status AS "categoryStatus"
    FROM costume_variants v
    INNER JOIN costume_models m ON m.id = v.model_id
    INNER JOIN costume_categories c ON c.id = m.category_id
    WHERE v.id = ${variantId}::uuid
    FOR UPDATE OF v, m, c
  `;
  const item = rows[0];
  if (
    item?.variantStatus !== 'ACTIVE' ||
    item.modelStatus !== 'ACTIVE' ||
    item.categoryStatus !== 'ACTIVE'
  )
    throw new AppError(400, 'INVALID_VARIANT', 'Variant must exist and be active');
}

function unitInclude() {
  return {
    variant: { include: { model: { include: { category: true } } } },
    currentBranch: true,
    orderItems: {
      where: {
        OR: [
          {
            allocationStatus: 'ACTIVE',
            order: { is: { status: { in: ['ACTIVE', 'RETURN_INSPECTION'] } } },
          },
          {
            allocationStatus: { in: ['HELD', 'CONFIRMED'] },
            occupiedUntil: { gt: new Date() },
            order: { is: { status: { in: reservedOrderStatuses } } },
          },
        ],
      },
      select: {
        allocationStatus: true,
        order: { select: { orderCode: true, plannedStartAt: true, plannedDueAt: true } },
      },
      orderBy: { occupiedFrom: 'asc' },
    },
  } satisfies Prisma.CostumeUnitInclude;
}

function assertRead(actor: AuthenticatedActor, branchId?: string) {
  assertPermission(actor, { module: 'inventory', action: 'read', branchId });
}
function assertManage(actor: AuthenticatedActor, branchId: string) {
  assertPermission(actor, { module: 'inventory', action: 'manage', branchId });
}

function hasGlobalInventoryRead(actor: AuthenticatedActor) {
  return actor.roleAssignments.some(
    (assignment) =>
      assignment.branchId === null &&
      assignment.role.isActive &&
      assignment.role.rolePermissions.some(
        ({ permission }) =>
          permission.module === 'inventory' &&
          permission.action === 'read' &&
          permission.scope === 'ALL',
      ),
  );
}

function readableBranchIds(actor: AuthenticatedActor) {
  return actor.roleAssignments.flatMap((assignment) => {
    if (!assignment.branchId || assignment.branch?.status !== 'ACTIVE' || !assignment.role.isActive)
      return [];
    return assignment.role.rolePermissions.some(
      ({ permission }) =>
        permission.module === 'inventory' &&
        permission.action === 'read' &&
        permission.scope === 'BRANCH',
    )
      ? [assignment.branchId]
      : [];
  });
}

function eventRecorder(actor: AuthenticatedActor) {
  return actor.employee ? actor.id : undefined;
}

export async function listUnits(actor: AuthenticatedActor, query: ListUnitsInput) {
  requireActor(actor);
  const accessibleBranches = readableBranchIds(actor);
  const canReadAll = hasGlobalInventoryRead(actor);
  if (query.branchId) assertRead(actor, query.branchId);
  else if (!canReadAll && accessibleBranches.length === 0) assertRead(actor);
  const where: Prisma.CostumeUnitWhereInput = {
    ...(query.search ? { unitCode: { contains: query.search, mode: 'insensitive' } } : {}),
    ...(query.branchId
      ? { currentBranchId: query.branchId }
      : !canReadAll
        ? { currentBranchId: { in: accessibleBranches } }
        : {}),
    ...(query.variantId ? { variantId: query.variantId } : {}),
    ...(query.operationalStatus ? { operationalStatus: query.operationalStatus } : {}),
    ...(query.conditionGrade ? { conditionGrade: query.conditionGrade } : {}),
  };
  const orderBy: Prisma.CostumeUnitOrderByWithRelationInput = { [query.sortBy]: query.sortOrder };
  const [items, totalItems] = await prisma.$transaction([
    prisma.costumeUnit.findMany({
      where,
      include: unitInclude(),
      orderBy: [orderBy, { id: 'asc' }],
      ...pagination(query),
    }),
    prisma.costumeUnit.count({ where }),
  ]);
  return pageResult(items, totalItems, query);
}

export async function listActiveRentals(actor: AuthenticatedActor, query: ActiveRentalListInput) {
  requireActor(actor);
  const accessibleBranches = readableBranchIds(actor);
  const canReadAll = hasGlobalInventoryRead(actor);
  if (query.branchId) assertRead(actor, query.branchId);
  else if (!canReadAll && accessibleBranches.length === 0) assertRead(actor);

  const now = new Date();
  // Phones are stored as E.164 (+84...), so a local 0... query is also matched by its digits.
  const phoneDigits = query.search ? phoneSearchDigits(query.search) : '';
  const where: Prisma.RentalOrderItemWhereInput = {
    unitId: { not: null },
    allocationStatus: 'ACTIVE',
    order: {
      is: {
        status: 'ACTIVE',
        ...(query.branchId
          ? { pickupBranchId: query.branchId }
          : !canReadAll
            ? { pickupBranchId: { in: accessibleBranches } }
            : {}),
        ...(query.overdue !== undefined
          ? { plannedDueAt: query.overdue ? { lt: now } : { gte: now } }
          : {}),
      },
    },
    ...(query.search
      ? {
          OR: [
            { order: { is: { orderCode: { contains: query.search, mode: 'insensitive' } } } },
            { order: { is: { contactName: { contains: query.search, mode: 'insensitive' } } } },
            {
              order: {
                is: {
                  contactPhone: { contains: phoneDigits || query.search, mode: 'insensitive' },
                },
              },
            },
            {
              order: {
                is: {
                  customer: {
                    is: {
                      user: {
                        is: {
                          OR: [
                            { displayName: { contains: query.search, mode: 'insensitive' } },
                            { phone: { contains: query.search, mode: 'insensitive' } },
                            ...(phoneDigits && phoneDigits !== query.search
                              ? [{ phone: { contains: phoneDigits } }]
                              : []),
                            { email: { contains: query.search, mode: 'insensitive' } },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            },
            { unit: { is: { unitCode: { contains: query.search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };
  const [items, totalItems] = await prisma.$transaction([
    prisma.rentalOrderItem.findMany({
      where,
      include: {
        unit: { include: { variant: { include: { model: true } } } },
        order: {
          select: {
            id: true,
            orderCode: true,
            status: true,
            plannedStartAt: true,
            plannedDueAt: true,
            contactName: true,
            contactPhone: true,
            pickupBranch: true,
            customer: {
              include: {
                user: { select: { id: true, displayName: true, phone: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: [{ order: { [query.sortBy]: query.sortOrder } }, { id: 'asc' }],
      ...pagination(query),
    }),
    prisma.rentalOrderItem.count({ where }),
  ]);
  return pageResult(items, totalItems, query);
}

export async function getUnit(actor: AuthenticatedActor, unitId: string) {
  const unit = await prisma.costumeUnit.findUnique({
    where: { id: unitId },
    include: unitInclude(),
  });
  if (!unit) throw new AppError(404, 'UNIT_NOT_FOUND', 'Costume unit not found');
  assertRead(actor, unit.currentBranchId);
  return unit;
}

export async function createUnit(actor: AuthenticatedActor, input: CreateUnitInput) {
  assertManage(actor, input.branchId);
  try {
    return await prisma.$transaction(async (transaction) => {
      await lockActiveBranch(transaction, input.branchId);
      await lockActiveVariant(transaction, input.variantId);
      const unit = await transaction.costumeUnit.create({
        data: {
          unitCode: input.unitCode.toUpperCase(),
          variantId: input.variantId,
          currentBranchId: input.branchId,
          acquiredAt: input.acquiredAt,
          acquisitionCostVnd: input.acquisitionCostVnd,
          conditionNotes: input.conditionNotes,
          conditionGrade: 'UNINSPECTED',
          operationalStatus: 'INBOUND',
        },
        include: unitInclude(),
      });
      await transaction.unitEvent.create({
        data: {
          unitId: unit.id,
          eventType: 'ACQUIRED',
          toBranchId: input.branchId,
          recordedBy: eventRecorder(actor),
          notes: input.conditionNotes,
        },
      });
      return unit;
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002')
      throw new AppError(409, 'UNIT_CODE_CONFLICT', 'Unit code already exists');
    throw error;
  }
}

export async function updateUnit(
  actor: AuthenticatedActor,
  unitId: string,
  input: UpdateUnitInput,
) {
  const existing = await getUnit(actor, unitId);
  assertManage(actor, existing.currentBranchId);
  return prisma.$transaction(async (transaction) => {
    const unit = await lockUnit(transaction, unitId);
    assertManage(actor, unit.currentBranchId);
    return transaction.costumeUnit.update({
      where: { id: unitId },
      data: input,
      include: unitInclude(),
    });
  });
}

export async function inspectUnit(
  actor: AuthenticatedActor,
  unitId: string,
  input: InspectUnitInput,
) {
  const existing = await getUnit(actor, unitId);
  assertManage(actor, existing.currentBranchId);
  return prisma.$transaction(async (transaction) => {
    const unit = await lockUnit(transaction, unitId);
    assertManage(actor, unit.currentBranchId);
    if (unit.operationalStatus !== 'INBOUND')
      throw new AppError(409, 'INVALID_UNIT_TRANSITION', 'Only inbound units can be inspected');
    const updated = await transaction.costumeUnit.update({
      where: { id: unitId },
      data: {
        conditionGrade: input.conditionGrade,
        conditionNotes: input.notes,
        operationalStatus: input.nextStatus,
      },
      include: unitInclude(),
    });
    await transaction.unitEvent.create({
      data: {
        unitId,
        eventType: 'INSPECTED',
        recordedBy: eventRecorder(actor),
        notes: input.notes,
      },
    });
    return updated;
  });
}

export async function changeUnitStatus(
  actor: AuthenticatedActor,
  unitId: string,
  input: ChangeUnitStatusInput,
) {
  const existing = await getUnit(actor, unitId);
  assertManage(actor, existing.currentBranchId);
  return prisma.$transaction(async (transaction) => {
    const unit = await lockUnit(transaction, unitId);
    assertManage(actor, unit.currentBranchId);
    const allowed: Record<string, readonly string[]> = {
      READY: ['CLEANING', 'REPAIR'],
      CLEANING: ['READY', 'REPAIR'],
      REPAIR: ['READY'],
    };
    if (!allowed[unit.operationalStatus]?.includes(input.targetStatus))
      throw new AppError(409, 'INVALID_UNIT_TRANSITION', 'Unit status transition is not allowed');
    const activeTransfers = await transaction.stockTransferItem.count({
      where: {
        unitId,
        transfer: { status: { in: ['REQUESTED', 'APPROVED', 'IN_TRANSIT'] } },
      },
    });
    if (activeTransfers)
      throw new AppError(409, 'UNIT_IN_USE', 'Unit has an active stock transfer');
    const updated = await transaction.costumeUnit.update({
      where: { id: unitId },
      data: { operationalStatus: input.targetStatus },
      include: unitInclude(),
    });
    // Rời khỏi vệ sinh/sửa chữa thì việc đang mở cũng phải đóng, nếu không bộ "Sẵn sàng" vẫn bị chặn lịch.
    if (unit.operationalStatus !== 'READY')
      await transaction.unitBlock.updateMany({
        where: {
          unitId,
          status: 'IN_PROGRESS',
          ...(input.targetStatus === 'READY' ? {} : { blockType: 'CLEANING' }),
        },
        data: { status: 'COMPLETED', remainingEffortMinutes: 0, finishedAt: new Date() },
      });
    await transaction.unitEvent.create({
      data: {
        unitId,
        eventType: 'STATUS_CHANGED',
        recordedBy: eventRecorder(actor),
        notes: input.notes,
      },
    });
    return updated;
  });
}

export async function retireUnit(
  actor: AuthenticatedActor,
  unitId: string,
  input: RetireUnitInput,
) {
  const existing = await getUnit(actor, unitId);
  assertManage(actor, existing.currentBranchId);
  return prisma.$transaction(async (transaction) => {
    const unit = await lockUnit(transaction, unitId);
    assertManage(actor, unit.currentBranchId);
    if (unit.operationalStatus === 'RETIRED' || unit.operationalStatus === 'IN_TRANSFER')
      throw new AppError(
        409,
        'INVALID_UNIT_TRANSITION',
        'Unit cannot be retired from its current status',
      );
    const [orders, transfers, blocks] = await Promise.all([
      transaction.rentalOrderItem.count({
        where: { unitId, order: { status: { in: activeOrderStatuses } } },
      }),
      transaction.stockTransferItem.count({
        where: { unitId, transfer: { status: { in: ['REQUESTED', 'APPROVED', 'IN_TRANSIT'] } } },
      }),
      transaction.unitBlock.count({
        where: { unitId, status: { in: ['PLANNED', 'IN_PROGRESS'] } },
      }),
    ]);
    if (orders || transfers || blocks)
      throw new AppError(409, 'UNIT_IN_USE', 'Unit has active orders, transfers, or blocks');
    const updated = await transaction.costumeUnit.update({
      where: { id: unitId },
      data: { operationalStatus: 'RETIRED', retiredAt: new Date() },
      include: unitInclude(),
    });
    await transaction.unitEvent.create({
      data: { unitId, eventType: 'RETIRED', recordedBy: eventRecorder(actor), notes: input.notes },
    });
    return updated;
  });
}

export async function listUnitEvents(
  actor: AuthenticatedActor,
  unitId: string,
  query: EventListInput,
) {
  const unit = await getUnit(actor, unitId);
  assertRead(actor, unit.currentBranchId);
  const where = { unitId };
  const [items, totalItems] = await prisma.$transaction([
    prisma.unitEvent.findMany({
      where,
      include: {
        fromBranch: true,
        toBranch: true,
        recorder: {
          select: {
            employeeCode: true,
            user: { select: { id: true, displayName: true, avatarUrl: true } },
          },
        },
      },
      orderBy: [{ occurredAt: query.sortOrder }, { id: 'asc' }],
      ...pagination(query),
    }),
    prisma.unitEvent.count({ where }),
  ]);
  const safeItems = items.map((event) => ({
    ...event,
    recorder: event.recorder
      ? {
          employeeCode: event.recorder.employeeCode,
          user: {
            id: event.recorder.user.id,
            displayName: event.recorder.user.displayName,
            avatarUrl: event.recorder.user.avatarUrl,
          },
        }
      : null,
  }));
  return pageResult(safeItems, totalItems, query);
}
