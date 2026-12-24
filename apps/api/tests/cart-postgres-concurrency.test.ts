import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { prisma as testPrisma } from '../src/database/prisma.js';
import type { AuthenticatedActor } from '../src/modules/auth/authorization.js';
import type * as cartService from '../src/modules/cart/cart.service.js';
import type * as rentalService from '../src/modules/rentals/rental.service.js';

const databaseTestUrl = process.env.DATABASE_TEST_URL;
if (process.env.RUN_DATABASE_TESTS === '1' && !databaseTestUrl)
  throw new Error('DATABASE_TEST_URL is required for PostgreSQL tests');
if (databaseTestUrl) process.env.DATABASE_URL = databaseTestUrl;

describe.skipIf(!databaseTestUrl)('Rental cart with PostgreSQL', () => {
  let prisma: typeof testPrisma;
  let carts: typeof cartService;
  let rentals: typeof rentalService;
  const marker = randomUUID();
  let branchId: string;
  let categoryId: string;
  let modelId: string;
  let policyId: string | undefined;
  let red: string;
  let blue: string;
  let retired: string;
  let customer: AuthenticatedActor;
  let otherCustomer: AuthenticatedActor;
  let employee: AuthenticatedActor;

  function actor(id: string, staff = false) {
    return {
      id,
      status: 'ACTIVE',
      employee: staff ? { employmentStatus: 'ACTIVE' } : null,
      roleAssignments: [
        {
          branchId: staff ? branchId : null,
          branch: staff ? { status: 'ACTIVE' } : null,
          role: {
            isActive: true,
            roleCode: staff ? 'SALES_STAFF' : 'CUSTOMER',
            actorGroup: staff ? 'STAFF' : 'CUSTOMER',
            rolePermissions: ['manage', 'read'].map((action) => ({
              permission: { module: 'rentals', action, scope: staff ? 'BRANCH' : 'OWN' },
            })),
          },
        },
      ],
    } as unknown as AuthenticatedActor;
  }

  beforeAll(async () => {
    ({ prisma } = await import('../src/database/prisma.js'));
    carts = await import('../src/modules/cart/cart.service.js');
    rentals = await import('../src/modules/rentals/rental.service.js');
    branchId = (
      await prisma.branch.create({
        data: { branchCode: `CT-${marker}`, name: 'Cart test branch', address: 'Test' },
      })
    ).id;
    categoryId = (await prisma.costumeCategory.create({ data: { name: `CT-${marker}` } })).id;
    modelId = (
      await prisma.costumeModel.create({
        data: { categoryId, modelCode: `CT-${marker}`, name: 'Cart test costume' },
      })
    ).id;
    const variant = async (colorCode: string) =>
      (
        await prisma.costumeVariant.create({
          data: {
            modelId,
            variantCode: `${colorCode}-${marker}`,
            sizeCode: 'M',
            colorCode,
            dailyRentalPriceVnd: 400_000n,
            depositAmountVnd: 800_000n,
            replacementValueVnd: 900_000n,
          },
        })
      ).id;
    red = await variant('RED');
    blue = await variant('BLUE');
    retired = await variant('GRAY');
    await prisma.costumeUnit.createMany({
      data: [1, 2, 3].map((number) => ({
        unitCode: `CT-${number}-${marker}`,
        variantId: red,
        currentBranchId: branchId,
        conditionGrade: 'GOOD' as const,
        operationalStatus: 'READY' as const,
      })),
    });
    const now = new Date();
    const policy = await prisma.rentalPolicyVersion.findFirst({
      where: {
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      },
    });
    if (!policy)
      policyId = (
        await prisma.rentalPolicyVersion.create({
          data: {
            versionCode: `CT-${marker}`,
            effectiveFrom: now,
            billingDayMode: 'ROLLING_24_HOURS',
            quoteValidHours: 24,
            lateReturnBufferMinutes: 60,
            changeReason: 'Cart test',
          },
        })
      ).id;
    const user = async (name: string) =>
      (
        await prisma.user.create({
          data: { displayName: name, email: `${name}-${marker}@example.test`, status: 'ACTIVE' },
        })
      ).id;
    customer = actor(await user('cart-one'));
    otherCustomer = actor(await user('cart-two'));
    employee = actor(await user('cart-staff'), true);
    for (const [index, { id }] of [customer, otherCustomer].entries())
      await prisma.customer.create({
        data: { userId: id, customerCode: `CT-${index}-${marker}` },
      });
  });

  beforeEach(async () => {
    await prisma.cart.deleteMany({
      where: { customerUserId: { in: [customer.id, otherCustomer.id] } },
    });
    await prisma.costumeVariant.update({ where: { id: retired }, data: { status: 'ACTIVE' } });
  });

  afterAll(async () => {
    if (!prisma || !branchId) return;
    await prisma.rentalOrder.deleteMany({ where: { pickupBranchId: branchId } });
    await prisma.user.deleteMany({
      where: { id: { in: [customer.id, otherCustomer.id, employee.id] } },
    });
    await prisma.costumeUnit.deleteMany({ where: { currentBranchId: branchId } });
    await prisma.costumeVariant.deleteMany({ where: { modelId } });
    await prisma.costumeModel.delete({ where: { id: modelId } });
    await prisma.costumeCategory.delete({ where: { id: categoryId } });
    await prisma.branch.delete({ where: { id: branchId } });
    if (policyId) await prisma.rentalPolicyVersion.delete({ where: { id: policyId } });
    await prisma.$disconnect();
  });

  const add = (variantId: string, quantity = 1, mode: 'ADD' | 'ENSURE' = 'ADD') =>
    carts.addCartItem(customer, { variantId, quantity, mode });
  const lines = (cart: Awaited<ReturnType<typeof carts.getCart>>) =>
    Object.fromEntries(cart.items.map((item) => [item.variantId, item.quantity]));
  const schedule = (day = 5) => ({
    pickupBranchId: branchId,
    plannedStartAt: new Date(Date.now() + day * 86_400_000),
    plannedDueAt: new Date(Date.now() + (day + 1) * 86_400_000 - 1_000),
  });

  async function booking(variantId: string, day: number, onlineDeposit = false) {
    const input = {
      customerUserId: customer.id,
      channel: 'ONLINE',
      ...schedule(day),
      items: [{ variantId, accessories: [] }],
    };
    const quote = await rentals.createQuote(customer, input);
    return {
      ...input,
      clientRequestId: randomUUID(),
      fromCart: true,
      ...(onlineDeposit && { onlineDeposit: true }),
      expectedQuote: {
        policyVersionId: quote.policy.id,
        subtotalVnd: quote.subtotalVnd,
        depositVnd: quote.depositVnd,
        ...(onlineDeposit && { advanceDepositVnd: quote.advanceDepositVnd }),
        discountVnd: quote.discountVnd,
        totalDueVnd: quote.totalDueVnd,
        items: quote.items.map((item) => ({
          variantId: item.variantId,
          dailyRentalPriceVnd: item.dailyRentalPriceVnd,
          depositAmountVnd: item.depositAmountVnd,
        })),
      },
    };
  }

  it('keeps both costumes when two devices add to a new cart at once', async () => {
    await Promise.all([add(red), add(blue)]);
    const cart = await carts.getCart(customer);
    expect(lines(cart)).toEqual({ [red]: 1, [blue]: 1 });
    expect(cart.version).toBe(2);
  });

  it('counts two simultaneous additions of the same variant', async () => {
    await Promise.all([add(red), add(red)]);
    expect(lines(await carts.getCart(customer))).toEqual({ [red]: 2 });
  });

  it('does not add another unit when a costume is only ensured', async () => {
    await add(red, 1, 'ENSURE');
    expect(lines(await add(red, 1, 'ENSURE'))).toEqual({ [red]: 1 });
  });

  it('stores one schedule and returns costume details in the order added', async () => {
    const period = schedule();
    await carts.addCartItem(customer, {
      variantId: blue,
      quantity: 1,
      mode: 'ADD',
      schedule: period,
    });
    const cart = await add(red);
    expect(cart).toMatchObject({
      pickupBranchId: branchId,
      pickupBranchName: 'Cart test branch',
      plannedStartAt: period.plannedStartAt,
      plannedDueAt: period.plannedDueAt,
    });
    expect(cart.items.map((item) => item.variantId)).toEqual([blue, red]);
    expect(cart.items[1]).toMatchObject({
      modelId,
      modelName: 'Cart test costume',
      sizeCode: 'M',
      colorCode: 'RED',
      active: true,
    });
  });

  it('refuses more than 50 units and leaves the cart unchanged', async () => {
    await add(red, 49);
    await expect(add(blue, 2)).rejects.toMatchObject({ statusCode: 422, code: 'CART_LIMIT' });
    expect(lines(await carts.getCart(customer))).toEqual({ [red]: 49 });
  });

  it('refuses to save over a newer cart', async () => {
    const { version } = await add(red);
    await add(blue);
    await expect(
      carts.replaceCart(customer, { expectedVersion: version, schedule: null, items: [] }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CART_CHANGED' });
    expect(lines(await carts.getCart(customer))).toEqual({ [red]: 1, [blue]: 1 });
  });

  it('replaces lines, order and schedule at the current version', async () => {
    await add(red);
    const { version } = await add(blue);
    const cart = await carts.replaceCart(customer, {
      expectedVersion: version,
      schedule: schedule(),
      items: [
        { variantId: blue, quantity: 3 },
        { variantId: red, quantity: 1 },
      ],
    });
    expect(cart.items.map(({ variantId, quantity }) => [variantId, quantity])).toEqual([
      [blue, 3],
      [red, 1],
    ]);
    expect(cart).toMatchObject({ version: version + 1, pickupBranchId: branchId });
  });

  it('gives the same cart when a guest merge is repeated', async () => {
    await add(red, 2);
    const merge = () =>
      carts.mergeCart(customer, { items: [{ variantId: red, quantity: 3 }], schedule: schedule() });
    expect(lines((await merge()).cart)).toEqual({ [red]: 3 });
    const repeated = await merge();
    expect(lines(repeated.cart)).toEqual({ [red]: 3 });
    expect(repeated.skipped).toEqual([]);
  });

  it('merges what fits and reports the rest', async () => {
    await prisma.costumeVariant.update({ where: { id: retired }, data: { status: 'INACTIVE' } });
    await add(red, 48);
    const { cart, skipped } = await carts.mergeCart(customer, {
      items: [
        { variantId: retired, quantity: 1 },
        { variantId: blue, quantity: 5 },
      ],
    });
    expect(lines(cart)).toEqual({ [red]: 48, [blue]: 2 });
    expect(skipped).toEqual([
      { variantId: retired, reason: 'INACTIVE' },
      { variantId: blue, reason: 'LIMIT' },
    ]);
  });

  it('keeps a retired costume visible but does not let it be added', async () => {
    const { version } = await add(retired);
    await prisma.costumeVariant.update({ where: { id: retired }, data: { status: 'INACTIVE' } });
    const cart = await carts.replaceCart(customer, {
      expectedVersion: version,
      schedule: null,
      items: [{ variantId: retired, quantity: 1 }],
    });
    expect(cart.items).toMatchObject([{ variantId: retired, active: false }]);
    await expect(add(retired)).rejects.toMatchObject({ code: 'VARIANT_INACTIVE' });
    await expect(
      carts.replaceCart(otherCustomer, {
        expectedVersion: 0,
        schedule: null,
        items: [{ variantId: retired, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'VARIANT_INACTIVE' });
  });

  it('keeps carts private and refuses accounts without a customer profile', async () => {
    await add(red);
    expect(await carts.getCart(otherCustomer)).toMatchObject({ version: 0, items: [] });
    await expect(carts.getCart(employee)).rejects.toMatchObject({
      statusCode: 403,
      code: 'CUSTOMER_REQUIRED',
    });
  });

  it('removes only the ordered costumes, once', async () => {
    await add(red, 2);
    const { version } = await add(blue);
    const input = await booking(red, 5);
    const order = await rentals.createOrder(customer, input);
    const cart = await carts.getCart(customer);
    expect(lines(cart)).toEqual({ [blue]: 1 });
    expect(cart.version).toBe(version + 1);

    await add(red);
    expect((await rentals.createOrder(customer, input)).id).toBe(order.id);
    expect(lines(await carts.getCart(customer))).toEqual({ [blue]: 1, [red]: 1 });
  });

  it('removes a costume booked with an online deposit', async () => {
    await add(red);
    await rentals.createOrder(customer, await booking(red, 9, true));
    expect((await carts.getCart(customer)).items).toEqual([]);
  });

  it('keeps the same costume in the cart when it is rented directly', async () => {
    await add(red, 2);
    await rentals.createOrder(customer, { ...(await booking(red, 11)), fromCart: undefined });
    expect(lines(await carts.getCart(customer))).toEqual({ [red]: 2 });
  });

  it('keeps the cart when the order fails or staff create it', async () => {
    await add(red);
    const input = await booking(red, 13);
    await expect(
      rentals.createOrder(customer, {
        ...input,
        expectedQuote: { ...input.expectedQuote, subtotalVnd: 1n },
      }),
    ).rejects.toMatchObject({ code: 'QUOTE_CHANGED' });
    await rentals.createOrder(employee, { ...input, channel: 'STAFF' });
    expect(lines(await carts.getCart(customer))).toEqual({ [red]: 1 });
  });

  it('orders and edits the cart at the same time without a deadlock', async () => {
    for (let round = 0; round < 5; round += 1) {
      await add(red);
      const input = await booking(red, 20 + round * 3);
      await Promise.all([
        rentals.createOrder(customer, input),
        carts.addCartItem(customer, {
          variantId: blue,
          quantity: 1,
          mode: 'ENSURE',
          schedule: schedule(),
        }),
      ]);
      expect(lines(await carts.getCart(customer))).toEqual({ [blue]: 1 });
    }
  });
});
