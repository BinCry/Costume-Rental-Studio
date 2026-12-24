import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { requireActor, type AuthenticatedActor } from '../auth/authorization.js';
import {
  cartUnitLimit,
  type AddCartItemInput,
  type CartItemInput,
  type CartSchedule,
  type MergeCartInput,
  type ReplaceCartInput,
} from './cart.schema.js';

const transactionOptions = { maxWait: 10_000, timeout: 20_000 } as const;

async function requireCustomer(actor: AuthenticatedActor) {
  requireActor(actor);
  const customer = await prisma.customer.findUnique({
    where: { userId: actor.id },
    select: { userId: true },
  });
  if (!customer) throw new AppError(403, 'CUSTOMER_REQUIRED', 'A customer account is required');
  return customer.userId;
}

async function loadCart(tx: Prisma.TransactionClient, customerUserId: string) {
  const cart = await tx.cart.findUnique({
    where: { customerUserId },
    include: {
      pickupBranch: { select: { name: true } },
      items: {
        orderBy: { position: 'asc' },
        include: { variant: { include: { model: { include: { category: true } } } } },
      },
    },
  });
  return {
    version: cart?.version ?? 0,
    pickupBranchId: cart?.pickupBranchId ?? null,
    pickupBranchName: cart?.pickupBranch?.name ?? null,
    plannedStartAt: cart?.plannedStartAt ?? null,
    plannedDueAt: cart?.plannedDueAt ?? null,
    items: (cart?.items ?? []).map(({ variant, quantity }) => ({
      variantId: variant.id,
      variantCode: variant.variantCode,
      modelId: variant.modelId,
      modelName: variant.model.name,
      sizeCode: variant.sizeCode,
      colorCode: variant.colorCode,
      quantity,
      active:
        variant.status === 'ACTIVE' &&
        variant.model.status === 'ACTIVE' &&
        variant.model.category.status === 'ACTIVE',
    })),
  };
}

// Lock order is branch, variants, cart. Order creation already holds the branch when it reaches
// the cart, so taking these in another order could deadlock with it.
async function lockBranch(tx: Prisma.TransactionClient, branchId: string) {
  const rows = await tx.$queryRaw<
    { status: string }[]
  >`SELECT status::text AS status FROM branches WHERE id = ${branchId}::uuid FOR SHARE`;
  return rows[0]?.status === 'ACTIVE';
}

async function lockActiveVariants(tx: Prisma.TransactionClient, variantIds: string[]) {
  if (!variantIds.length) return new Set<string>();
  const ids = [...variantIds].sort().map((id) => Prisma.sql`${id}::uuid`);
  await tx.$queryRaw`SELECT id FROM costume_variants WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR KEY SHARE`;
  const variants = await tx.costumeVariant.findMany({
    where: {
      id: { in: variantIds },
      status: 'ACTIVE',
      model: { is: { status: 'ACTIVE', category: { is: { status: 'ACTIVE' } } } },
    },
    select: { id: true },
  });
  return new Set(variants.map((variant) => variant.id));
}

async function lockCart(tx: Prisma.TransactionClient, customerUserId: string) {
  await tx.$executeRaw`INSERT INTO carts (customer_user_id) VALUES (${customerUserId}::uuid) ON CONFLICT DO NOTHING`;
  const rows = await tx.$queryRaw<
    { version: number }[]
  >`SELECT version FROM carts WHERE customer_user_id = ${customerUserId}::uuid FOR UPDATE`;
  const items = await tx.cartItem.findMany({
    where: { customerUserId },
    orderBy: { position: 'asc' },
    select: { variantId: true, quantity: true, position: true },
  });
  return { version: rows[0]!.version, items };
}

type LockedCart = Awaited<ReturnType<typeof lockCart>>;

function unitCount(items: CartItemInput[]) {
  return items.reduce((total, item) => total + item.quantity, 0);
}

async function saveCart(
  tx: Prisma.TransactionClient,
  customerUserId: string,
  current: LockedCart,
  items: CartItemInput[],
  schedule: CartSchedule | null | undefined,
) {
  if (unitCount(items) > cartUnitLimit)
    throw new AppError(422, 'CART_LIMIT', `A cart can hold at most ${cartUnitLimit} units`);
  const kept = new Set(items.map((item) => item.variantId));
  const removed = current.items.filter((item) => !kept.has(item.variantId));
  if (removed.length)
    await tx.cartItem.deleteMany({
      where: { customerUserId, variantId: { in: removed.map((item) => item.variantId) } },
    });
  const existing = new Map(current.items.map((item) => [item.variantId, item]));
  for (const [position, { variantId, quantity }] of items.entries()) {
    const previous = existing.get(variantId);
    if (!previous)
      await tx.cartItem.create({ data: { customerUserId, variantId, quantity, position } });
    else if (previous.quantity !== quantity || previous.position !== position)
      await tx.cartItem.updateMany({
        where: { customerUserId, variantId },
        data: { quantity, position },
      });
  }
  await tx.cart.update({
    where: { customerUserId },
    data: {
      version: { increment: 1 },
      ...(schedule === undefined
        ? {}
        : {
            pickupBranchId: schedule?.pickupBranchId ?? null,
            plannedStartAt: schedule?.plannedStartAt ?? null,
            plannedDueAt: schedule?.plannedDueAt ?? null,
          }),
    },
  });
}

export async function getCart(actor: AuthenticatedActor) {
  return loadCart(prisma, await requireCustomer(actor));
}

export async function addCartItem(actor: AuthenticatedActor, input: AddCartItemInput) {
  const customerUserId = await requireCustomer(actor);
  return prisma.$transaction(async (tx) => {
    if (input.schedule && !(await lockBranch(tx, input.schedule.pickupBranchId)))
      throw new AppError(409, 'BRANCH_UNAVAILABLE', 'The pickup branch is not available');
    const active = await lockActiveVariants(tx, [input.variantId]);
    if (!active.has(input.variantId))
      throw new AppError(409, 'VARIANT_INACTIVE', 'This variant is no longer available');
    const current = await lockCart(tx, customerUserId);
    const existing = current.items.find((item) => item.variantId === input.variantId);
    if (existing && input.mode === 'ENSURE' && !input.schedule) return loadCart(tx, customerUserId);
    const items = existing
      ? current.items.map((item) =>
          item === existing && input.mode === 'ADD'
            ? { ...item, quantity: item.quantity + input.quantity }
            : item,
        )
      : [...current.items, { variantId: input.variantId, quantity: input.quantity }];
    await saveCart(tx, customerUserId, current, items, input.schedule);
    return loadCart(tx, customerUserId);
  }, transactionOptions);
}

export async function replaceCart(actor: AuthenticatedActor, input: ReplaceCartInput) {
  const customerUserId = await requireCustomer(actor);
  return prisma.$transaction(async (tx) => {
    if (input.schedule && !(await lockBranch(tx, input.schedule.pickupBranchId)))
      throw new AppError(409, 'BRANCH_UNAVAILABLE', 'The pickup branch is not available');
    const active = await lockActiveVariants(
      tx,
      input.items.map((item) => item.variantId),
    );
    const current = await lockCart(tx, customerUserId);
    if (current.version !== input.expectedVersion)
      throw new AppError(409, 'CART_CHANGED', 'The cart changed on another device');
    const existing = new Set(current.items.map((item) => item.variantId));
    // A retired costume may stay until the customer removes it, but cannot be added.
    if (input.items.some(({ variantId }) => !active.has(variantId) && !existing.has(variantId)))
      throw new AppError(409, 'VARIANT_INACTIVE', 'A variant is no longer available');
    await saveCart(tx, customerUserId, current, input.items, input.schedule);
    return loadCart(tx, customerUserId);
  }, transactionOptions);
}

/** Keeps the larger quantity of each variant, so repeating a merge cannot double the cart. */
export async function mergeCart(actor: AuthenticatedActor, input: MergeCartInput) {
  const customerUserId = await requireCustomer(actor);
  return prisma.$transaction(async (tx) => {
    const schedule =
      input.schedule && (await lockBranch(tx, input.schedule.pickupBranchId))
        ? input.schedule
        : undefined;
    const active = await lockActiveVariants(
      tx,
      input.items.map((item) => item.variantId),
    );
    const current = await lockCart(tx, customerUserId);
    const items: CartItemInput[] = current.items.map(({ variantId, quantity }) => ({
      variantId,
      quantity,
    }));
    const skipped: { variantId: string; reason: 'LIMIT' | 'INACTIVE' }[] = [];
    let remaining = cartUnitLimit - unitCount(items);
    for (const { variantId, quantity } of input.items) {
      if (!active.has(variantId)) {
        skipped.push({ variantId, reason: 'INACTIVE' });
        continue;
      }
      const existing = items.find((item) => item.variantId === variantId);
      const missing = quantity - (existing?.quantity ?? 0);
      if (missing <= 0) continue;
      const added = Math.min(missing, remaining);
      if (added < missing) skipped.push({ variantId, reason: 'LIMIT' });
      if (added <= 0) continue;
      remaining -= added;
      if (existing) existing.quantity += added;
      else items.push({ variantId, quantity: added });
    }
    await saveCart(tx, customerUserId, current, items, schedule);
    return { cart: await loadCart(tx, customerUserId), skipped };
  }, transactionOptions);
}

/** Runs inside order creation: items added from another device meanwhile stay in the cart. */
export async function removeOrderedCartItems(
  tx: Prisma.TransactionClient,
  customerUserId: string,
  variantIds: string[],
) {
  const rows = await tx.$queryRaw<
    { version: number }[]
  >`SELECT version FROM carts WHERE customer_user_id = ${customerUserId}::uuid FOR UPDATE`;
  if (!rows.length) return;
  const { count } = await tx.cartItem.deleteMany({
    where: { customerUserId, variantId: { in: variantIds } },
  });
  if (count)
    await tx.cart.update({ where: { customerUserId }, data: { version: { increment: 1 } } });
}
