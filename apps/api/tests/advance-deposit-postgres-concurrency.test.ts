import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { prisma as testPrisma } from '../src/database/prisma.js';
import type { AuthenticatedActor } from '../src/modules/auth/authorization.js';
import type * as paymentService from '../src/modules/payments/payment.service.js';
import type { createPayosCheckout } from '../src/modules/payments/payos.gateway.js';
import type * as rentalService from '../src/modules/rentals/rental.service.js';

const gateway = vi.hoisted(() => ({
  createPayosCheckout: vi.fn<typeof createPayosCheckout>(),
  getPayosCheckout: vi.fn(),
  cancelPayosCheckout: vi.fn(),
  findPayosCheckout: vi.fn(),
  verifyPayosWebhook: vi.fn(),
}));
vi.mock('../src/modules/payments/payos.gateway.js', () => gateway);

const databaseTestUrl = process.env.DATABASE_TEST_URL;
if (process.env.RUN_DATABASE_TESTS === '1' && !databaseTestUrl)
  throw new Error('DATABASE_TEST_URL is required for PostgreSQL tests');
if (databaseTestUrl) process.env.DATABASE_URL = databaseTestUrl;

describe.skipIf(!databaseTestUrl)('Rental payments with PostgreSQL', () => {
  let prisma: typeof testPrisma;
  let rentals: typeof rentalService;
  let payments: typeof paymentService;
  const customers: AuthenticatedActor[] = [];
  const marker = randomUUID();
  let branchId: string;
  let categoryId: string;
  let modelId: string;
  let variantId: string;
  let unitId: string;
  let createdPolicyId: string | undefined;
  let policyVersionId: string;
  let pickupStaff: AuthenticatedActor | undefined;
  const pickupUnitIds: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import('../src/database/prisma.js'));
    rentals = await import('../src/modules/rentals/rental.service.js');
    payments = await import('../src/modules/payments/payment.service.js');
    branchId = (
      await prisma.branch.create({
        data: { branchCode: `AD-${marker}`, name: 'Booking test branch', address: 'Test' },
      })
    ).id;
    categoryId = (await prisma.costumeCategory.create({ data: { name: `AD-${marker}` } })).id;
    modelId = (
      await prisma.costumeModel.create({
        data: { categoryId, modelCode: `AD-${marker}`, name: 'Booking test costume' },
      })
    ).id;
    variantId = (
      await prisma.costumeVariant.create({
        data: {
          modelId,
          variantCode: `AD-${marker}`,
          sizeCode: 'M',
          colorCode: 'RED',
          dailyRentalPriceVnd: 400_000n,
          depositAmountVnd: 800_000n,
          replacementValueVnd: 900_000n,
        },
      })
    ).id;
    unitId = (
      await prisma.costumeUnit.create({
        data: {
          unitCode: `AD-${marker}`,
          variantId,
          currentBranchId: branchId,
          conditionGrade: 'GOOD',
          operationalStatus: 'READY',
        },
      })
    ).id;
    const now = new Date();
    const policy = await prisma.rentalPolicyVersion.findFirst({
      where: {
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      },
    });
    if (!policy) {
      createdPolicyId = (
        await prisma.rentalPolicyVersion.create({
          data: {
            versionCode: `AD-${marker}`,
            effectiveFrom: now,
            billingDayMode: 'ROLLING_24_HOURS',
            quoteValidHours: 24,
            lateReturnBufferMinutes: 60,
            changeReason: 'Booking test',
          },
        })
      ).id;
    }
    policyVersionId = policy?.id ?? createdPolicyId!;
    for (const number of [1, 2]) {
      const user = await prisma.user.create({
        data: {
          displayName: `Booking test customer ${number}`,
          email: `deposit-${number}-${marker}@example.test`,
          status: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: { userId: user.id, customerCode: `AD-${number}-${marker}` },
      });
      customers.push({
        id: user.id,
        status: 'ACTIVE',
        employee: null,
        roleAssignments: [
          {
            branchId: null,
            branch: null,
            role: {
              isActive: true,
              roleCode: 'CUSTOMER',
              rolePermissions: [
                { permission: { module: 'rentals', action: 'manage', scope: 'OWN' } },
                { permission: { module: 'rentals', action: 'read', scope: 'OWN' } },
              ],
            },
          },
        ],
      } as AuthenticatedActor);
    }
  });

  beforeEach(() => {
    vi.resetAllMocks();
    gateway.createPayosCheckout.mockImplementation((input) =>
      Promise.resolve({
        paymentLinkId: `link-${input.orderCode}`,
        checkoutUrl: `https://pay.example.test/${input.orderCode}`,
        qrCode: 'test-qr',
        expiredAt: input.expiresAt ?? null,
        orderCode: input.orderCode,
        amountVnd: input.amountVnd,
        status: 'PENDING',
      }),
    );
  });

  afterAll(async () => {
    if (!prisma || !branchId) return;
    await prisma.providerWebhookEvent.deleteMany({
      where: { payment: { order: { pickupBranchId: branchId } } },
    });
    await prisma.payment.deleteMany({ where: { order: { pickupBranchId: branchId } } });
    await prisma.rentalOrder.deleteMany({ where: { pickupBranchId: branchId } });
    if (pickupStaff) await prisma.user.delete({ where: { id: pickupStaff.id } });
    await prisma.costumeUnit.deleteMany({ where: { id: { in: pickupUnitIds } } });
    if (unitId) await prisma.costumeUnit.delete({ where: { id: unitId } });
    if (variantId) await prisma.costumeVariant.delete({ where: { id: variantId } });
    if (modelId) await prisma.costumeModel.delete({ where: { id: modelId } });
    if (categoryId) await prisma.costumeCategory.delete({ where: { id: categoryId } });
    await prisma.branch.delete({ where: { id: branchId } });
    await prisma.user.deleteMany({ where: { id: { in: customers.map((actor) => actor.id) } } });
    if (createdPolicyId)
      await prisma.rentalPolicyVersion.delete({ where: { id: createdPolicyId } });
    await prisma.$disconnect();
  });

  async function booking(actor: AuthenticatedActor, day: number, quantity = 1) {
    const request = {
      customerUserId: actor.id,
      pickupBranchId: branchId,
      channel: 'ONLINE',
      plannedStartAt: new Date(Date.now() + day * 86_400_000),
      plannedDueAt: new Date(Date.now() + (day + 1) * 86_400_000 - 1_000),
      items: Array.from({ length: quantity }, () => ({ variantId, accessories: [] })),
    };
    const quote = await rentals.createQuote(actor, request);
    return {
      ...request,
      clientRequestId: randomUUID(),
      onlineDeposit: true,
      expectedQuote: {
        policyVersionId: quote.policy.id,
        subtotalVnd: quote.subtotalVnd,
        depositVnd: quote.depositVnd,
        advanceDepositVnd: quote.advanceDepositVnd,
        discountVnd: quote.discountVnd,
        totalDueVnd: quote.totalDueVnd,
        items: quote.items.map(({ variantId, dailyRentalPriceVnd, depositAmountVnd }) => ({
          variantId,
          dailyRentalPriceVnd,
          depositAmountVnd,
        })),
      },
    };
  }

  function checkout(actor: AuthenticatedActor, id: string, amountVnd = 200_000n) {
    return payments.createCheckout(actor, id, {
      purpose: 'DEPOSIT',
      amountVnd,
      idempotencyKey: `booking-deposit:${id}`,
    });
  }

  async function pickupFixture(advanceDeposit = 0n) {
    const customer = customers[0]!;
    if (!pickupStaff) {
      const employee = await prisma.user.create({
        data: {
          displayName: 'QR test cashier',
          email: `qr-${marker}@example.test`,
          status: 'ACTIVE',
        },
      });
      await prisma.employee.create({
        data: {
          userId: employee.id,
          employeeCode: `QR-${marker}`,
          joinedAt: new Date(),
          createdBy: customer.id,
        },
      });
      pickupStaff = {
        id: employee.id,
        status: 'ACTIVE',
        employee: { employmentStatus: 'ACTIVE' },
        roleAssignments: [
          {
            branchId,
            branch: { status: 'ACTIVE' },
            role: {
              isActive: true,
              roleCode: 'SALES_STAFF',
              rolePermissions: [
                { permission: { module: 'payments', action: 'collect', scope: 'BRANCH' } },
                { permission: { module: 'payments', action: 'read', scope: 'BRANCH' } },
                { permission: { module: 'rentals', action: 'handover', scope: 'BRANCH' } },
              ],
            },
          },
        ],
      } as AuthenticatedActor;
    }
    const unit = await prisma.costumeUnit.create({
      data: {
        unitCode: `QR-${randomUUID()}`,
        variantId,
        currentBranchId: branchId,
        conditionGrade: 'GOOD',
        operationalStatus: 'READY',
      },
    });
    pickupUnitIds.push(unit.id);
    const start = new Date(Date.now() - 60_000);
    const end = new Date(Date.now() + 3_600_000);
    const order = await prisma.rentalOrder.create({
      data: {
        orderCode: `QR-${randomUUID()}`,
        customerUserId: customer.id,
        pickupBranchId: branchId,
        policyVersionId,
        createdBy: pickupStaff.id,
        status: 'READY_FOR_PICKUP',
        channel: 'COUNTER',
        plannedStartAt: start,
        plannedDueAt: end,
        items: {
          create: {
            variantId,
            unitId: unit.id,
            occupiedFrom: start,
            occupiedUntil: end,
            allocationStatus: 'CONFIRMED',
            billableDays: 1,
            unitDailyPriceVnd: 400_000n,
            unitDepositVnd: 800_000n,
          },
        },
        ...(advanceDeposit > 0n && {
          payments: {
            create: {
              purpose: 'DEPOSIT',
              method: 'PAYMENT_GATEWAY',
              amountVnd: advanceDeposit,
              status: 'SUCCEEDED',
              provider: 'PAYOS',
              providerPaymentId: `fixture-prepaid-${randomUUID()}`,
              paidAt: new Date(),
              idempotencyKey: `advance-${randomUUID()}`,
            },
          },
        }),
      },
    });
    return { order, staff: pickupStaff, customer };
  }

  it('holds the last unit once, reuses checkout and credits the advance deposit', async () => {
    const [first, second] = customers;
    const [firstInput, secondInput] = await Promise.all([booking(first!, 4), booking(second!, 4)]);
    const outcomes = await Promise.allSettled([
      rentals.createOrder(first!, firstInput),
      rentals.createOrder(second!, secondInput),
    ]);
    const winners = outcomes.flatMap((result, index) =>
      result.status === 'fulfilled'
        ? [{ order: result.value, actor: customers[index]!, index }]
        : [],
    );
    expect(winners).toHaveLength(1);
    expect(outcomes.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'UNIT_UNAVAILABLE' },
    });
    const { order, actor, index } = winners[0]!;
    expect(order).toMatchObject({ status: 'PENDING_DEPOSIT', advanceDepositVnd: 200_000n });
    expect(order.items[0]).toMatchObject({ unitId, allocationStatus: 'HELD' });
    const accepted = [firstInput, secondInput][index]!;
    const retry = await rentals.createOrder(actor, accepted);
    expect(retry.id).toBe(order.id);
    const quote = await rentals.createQuote(actor, accepted);
    expect(quote.available).toBe(false);
    await expect(checkout(actor, order.id, 100_000n)).rejects.toMatchObject({
      code: 'PAYMENT_NOT_ALLOWED',
    });
    const created = await checkout(actor, order.id);
    expect((await checkout(actor, order.id)).payment.id).toBe(created.payment.id);
    expect(gateway.createPayosCheckout).toHaveBeenCalledTimes(1);
    const request = gateway.createPayosCheckout.mock.calls[0]?.[0];
    expect(request?.amountVnd).toBe(200_000);
    expect(request?.expiresAt).toEqual(order.depositHoldUntil);
    expect(request?.returnUrl).toContain(`/don-cua-toi/${order.orderCode}?checkout=return`);
    const notification = {
      code: '00',
      currency: 'VND',
      amount: 200_000,
      reference: 'advance-paid',
      orderCode: Number(created.payment.providerOrderCode),
      paymentLinkId: created.payment.providerPaymentId,
    };
    gateway.verifyPayosWebhook.mockResolvedValueOnce({
      ...notification,
      amount: 100_000,
      reference: 'underpaid',
    });
    expect(await payments.handlePayosWebhook({})).toMatchObject({
      processed: false,
      status: 'REVIEW_REQUIRED',
    });
    expect((await rentals.getOrder(actor, order.id)).status).toBe('PENDING_DEPOSIT');
    gateway.verifyPayosWebhook.mockResolvedValue(notification);
    expect(await payments.handlePayosWebhook({})).toMatchObject({ processed: true });
    expect(await payments.handlePayosWebhook({})).toMatchObject({
      processed: false,
      reason: 'duplicate',
    });
    expect(await rentals.getOrder(actor, order.id)).toMatchObject({
      status: 'CONFIRMED',
      depositHoldUntil: null,
      items: [{ allocationStatus: 'CONFIRMED' }],
    });
    const summary = await payments.getSettlement(actor, order.id);
    expect(summary.deposit).toMatchObject({ dueVnd: 800_000n, paidVnd: 200_000n });
    expect(summary.deposit.dueVnd - summary.deposit.paidVnd).toBe(600_000n);
    expect(summary.canPickup).toBe(false);
  });

  it('rolls back a partial allocation when the requested quantity is unavailable', async () => {
    const actor = customers[0]!;
    const input = await booking(actor, 7, 2);
    await expect(rentals.createOrder(actor, input)).rejects.toMatchObject({
      code: 'UNIT_UNAVAILABLE',
    });
    expect(
      await prisma.rentalOrder.findUnique({ where: { clientRequestId: input.clientRequestId } }),
    ).toBeNull();
  });

  it('releases an expired hold after payOS confirms a zero-paid cancellation', async () => {
    const actor = customers[0]!;
    const input = await booking(actor, 9);
    const order = await rentals.createOrder(actor, input);
    const { payment } = await checkout(actor, order.id);
    const provider = {
      paymentLinkId: payment.providerPaymentId,
      orderCode: Number(payment.providerOrderCode),
      amountVnd: 200_000,
      amountPaidVnd: 0,
    };
    gateway.findPayosCheckout.mockResolvedValue({ ...provider, status: 'PENDING' });
    gateway.cancelPayosCheckout.mockResolvedValue({ ...provider, status: 'CANCELLED' });
    const expiry = new Date(order.depositHoldUntil!.getTime() + 1_000);
    expect(await payments.processExpiredAdvanceDeposits(expiry)).toMatchObject({ processed: 1 });
    expect(await rentals.getOrder(actor, order.id)).toMatchObject({
      status: 'CANCELLED',
      items: [{ allocationStatus: 'RELEASED' }],
      payments: [{ status: 'CANCELLED' }],
    });
    expect((await rentals.createQuote(actor, input)).available).toBe(true);
    expect(await payments.processExpiredAdvanceDeposits(expiry)).toMatchObject({ processed: 0 });
  });

  it('keeps stock when the provider is unreachable and confirms a late verified payment', async () => {
    const actor = customers[0]!;
    const input = await booking(actor, 12);
    const order = await rentals.createOrder(actor, input);
    const { payment } = await checkout(actor, order.id);
    const expiry = new Date(order.depositHoldUntil!.getTime() + 1_000);
    gateway.findPayosCheckout.mockRejectedValueOnce(new Error('mock network timeout'));
    expect(await payments.processExpiredAdvanceDeposits(expiry)).toMatchObject({ processed: 0 });
    expect((await rentals.createQuote(actor, input)).available).toBe(false);
    gateway.findPayosCheckout.mockResolvedValue({
      paymentLinkId: payment.providerPaymentId,
      orderCode: Number(payment.providerOrderCode),
      amountVnd: 200_000,
      amountPaidVnd: 200_000,
      status: 'PAID',
    });
    expect(await payments.processExpiredAdvanceDeposits(expiry)).toMatchObject({ processed: 1 });
    expect(await rentals.getOrder(actor, order.id)).toMatchObject({
      status: 'CONFIRMED',
      items: [{ allocationStatus: 'CONFIRMED' }],
      payments: [{ status: 'SUCCEEDED', amountVnd: 200_000n }],
    });
    expect(gateway.cancelPayosCheckout).not.toHaveBeenCalled();
  });

  it('flags a partial payment for reconciliation and keeps the hold', async () => {
    const actor = customers[0]!;
    const input = await booking(actor, 14);
    const order = await rentals.createOrder(actor, input);
    const { payment } = await checkout(actor, order.id);
    gateway.findPayosCheckout.mockResolvedValue({
      paymentLinkId: payment.providerPaymentId,
      orderCode: Number(payment.providerOrderCode),
      amountVnd: 200_000,
      amountPaidVnd: 100_000,
      status: 'PENDING',
    });
    const summary = await payments.refreshAdvanceDeposit(actor, order.id);
    expect(summary.status).toBe('PENDING_DEPOSIT');
    expect(summary.advanceDepositIssue).toContain('đối soát');
    expect((await rentals.createQuote(actor, input)).available).toBe(false);
    expect(gateway.cancelPayosCheckout).not.toHaveBeenCalled();
  });

  it('confirms an available zero-deposit booking without calling the provider', async () => {
    const actor = customers[0]!;
    await prisma.costumeVariant.update({
      where: { id: variantId },
      data: { depositAmountVnd: 0n },
    });
    const order = await rentals.createOrder(actor, await booking(actor, 16));
    expect(order).toMatchObject({
      status: 'CONFIRMED',
      advanceDepositVnd: 0n,
      depositHoldUntil: null,
      items: [{ unitId, allocationStatus: 'CONFIRMED' }],
    });
    expect(gateway.createPayosCheckout).not.toHaveBeenCalled();
  });

  it('uses one QR for both balances, credits the advance deposit, and settles only after exact provider confirmation', async () => {
    const { order, staff, customer } = await pickupFixture(200_000n);
    await expect(
      payments.createPickupCheckout(customer, order.id, order.version),
    ).rejects.toMatchObject({
      code: 'EMPLOYEE_REQUIRED',
    });
    const [first, second] = await Promise.all([
      payments.createPickupCheckout(staff, order.id, order.version),
      payments.createPickupCheckout(staff, order.id, order.version),
    ]);
    const checkoutId = first.pickupCheckout!.id;
    expect(second.pickupCheckout?.id).toBe(checkoutId);
    expect(first.pickupCheckout).toMatchObject({
      amountVnd: 1_000_000n,
      status: 'PENDING',
      qrCode: 'test-qr',
    });
    expect(await payments.getSettlement(customer, order.id)).toMatchObject({
      pickupCheckout: null,
    });
    const providerCodes = new Set(
      gateway.createPayosCheckout.mock.calls.map(([request]) => request.orderCode),
    );
    expect(providerCodes.size).toBe(1);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: checkoutId } });
    const provider = {
      paymentLinkId: payment.providerPaymentId,
      orderCode: Number(payment.providerOrderCode),
      amountVnd: 1_000_000,
    };
    gateway.findPayosCheckout.mockResolvedValue({
      ...provider,
      status: 'PENDING',
      amountPaidVnd: 100_000,
    });
    const underpaid = await payments.reconcilePickupCheckout(staff, order.id, {
      checkoutId,
      action: 'CANCEL',
    });
    expect(underpaid).toMatchObject({ canPickup: false, pendingPickupCollection: true });
    expect(underpaid.pickupCheckout?.issue).toContain('chưa khớp');
    expect(gateway.cancelPayosCheckout).not.toHaveBeenCalled();
    await expect(
      rentals.pickupOrder(staff, order.id, { expectedVersion: order.version, items: [] }),
    ).rejects.toMatchObject({ code: 'PAYMENT_REQUIRED' });

    gateway.getPayosCheckout.mockResolvedValue({
      ...provider,
      status: 'PAID',
      amountPaidVnd: 1_000_000,
    });
    gateway.verifyPayosWebhook.mockResolvedValue({
      ...provider,
      amount: 900_000,
      code: '00',
      currency: 'VND',
      reference: 'remaining-pickup-payment',
    });
    expect(await payments.handlePayosWebhook({})).toMatchObject({
      processed: true,
      status: 'PROCESSED',
    });
    expect(await payments.handlePayosWebhook({})).toMatchObject({
      processed: false,
      reason: 'duplicate',
    });
    expect(await payments.getSettlement(staff, order.id)).toMatchObject({
      canPickup: true,
      pendingPickupCollection: false,
      rental: { paidVnd: 400_000n },
      deposit: { paidVnd: 800_000n },
      pickupCheckout: { status: 'SUCCEEDED' },
    });
    expect(await prisma.payment.count({ where: { orderId: order.id, status: 'SUCCEEDED' } })).toBe(
      3,
    );
  });

  it('closes both unpaid balances after the provider cancels, so cash can be accepted', async () => {
    const { order, staff } = await pickupFixture();
    const created = await payments.createPickupCheckout(staff, order.id, order.version);
    const checkoutId = created.pickupCheckout!.id;
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: checkoutId } });
    const provider = {
      paymentLinkId: payment.providerPaymentId,
      orderCode: Number(payment.providerOrderCode),
      amountVnd: 1_200_000,
      amountPaidVnd: 0,
    };
    gateway.findPayosCheckout.mockResolvedValue({ ...provider, status: 'PENDING' });
    gateway.cancelPayosCheckout.mockResolvedValue({ ...provider, status: 'CANCELLED' });
    const cancelled = await payments.reconcilePickupCheckout(staff, order.id, {
      checkoutId,
      action: 'CANCEL',
    });
    expect(cancelled).toMatchObject({
      pendingPickupCollection: false,
      canPickup: false,
      pickupCheckout: { status: 'CANCELLED' },
    });
    expect(await prisma.payment.count({ where: { orderId: order.id, status: 'CANCELLED' } })).toBe(
      2,
    );
    const cash = await payments.createCashPayment(staff, order.id, {
      purpose: 'RENTAL',
      amountVnd: 400_000n,
      idempotencyKey: `cash-qr-${order.id}`,
    });
    expect(cash).toMatchObject({ status: 'SUCCEEDED', method: 'CASH' });
  });

  async function onlineRentalLink(customer: AuthenticatedActor, orderId: string, key = 'link') {
    const { payment } = await payments.createCheckout(customer, orderId, {
      purpose: 'RENTAL',
      amountVnd: 400_000n,
      idempotencyKey: `${key}-${orderId}`,
    });
    return {
      payment,
      provider: {
        paymentLinkId: payment.providerPaymentId,
        orderCode: Number(payment.providerOrderCode),
        amountVnd: 400_000,
        amountPaidVnd: 0,
      },
    };
  }

  it('gives an online rental link an expiry and brings the customer back to the order', async () => {
    const { order, customer } = await pickupFixture();
    const { payment } = await onlineRentalLink(customer, order.id);
    const lifetime = payment.expiresAt!.getTime() - Date.now();
    expect(lifetime).toBeGreaterThan(14 * 60_000);
    expect(lifetime).toBeLessThanOrEqual(15 * 60_000);
    expect(gateway.createPayosCheckout.mock.calls[0]![0].returnUrl).toContain(
      `/don-cua-toi/${order.orderCode}`,
    );
  });

  it('lets the counter close an unpaid online link and collect cash', async () => {
    const { order, staff, customer } = await pickupFixture();
    const { payment, provider } = await onlineRentalLink(customer, order.id);
    await expect(
      payments.reconcileOnlineCheckouts(customers[1]!, order.id, { action: 'CANCEL' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    gateway.findPayosCheckout.mockResolvedValue({ ...provider, status: 'PENDING' });
    expect(
      await payments.reconcileOnlineCheckouts(staff, order.id, { action: 'REFRESH' }),
    ).toMatchObject({ pendingPickupCollection: true, onlineCheckouts: [{ id: payment.id }] });
    expect(gateway.cancelPayosCheckout).not.toHaveBeenCalled();

    gateway.cancelPayosCheckout.mockResolvedValue({ ...provider, status: 'CANCELLED' });
    expect(
      await payments.reconcileOnlineCheckouts(staff, order.id, { action: 'CANCEL' }),
    ).toMatchObject({ pendingPickupCollection: false, onlineCheckouts: [] });
    expect(
      await payments.createCashPayment(staff, order.id, {
        purpose: 'RENTAL',
        amountVnd: 400_000n,
        idempotencyKey: `cash-link-${order.id}`,
      }),
    ).toMatchObject({ status: 'SUCCEEDED' });
  });

  it('credits an online payment whose webhook was lost, even when asked to close it', async () => {
    const { order, staff, customer } = await pickupFixture();
    const { provider } = await onlineRentalLink(customer, order.id);
    gateway.findPayosCheckout.mockResolvedValueOnce({ ...provider, status: 'PENDING' });
    gateway.cancelPayosCheckout.mockRejectedValue(new Error('already paid'));
    gateway.findPayosCheckout.mockResolvedValue({
      ...provider,
      status: 'PAID',
      amountPaidVnd: 400_000,
    });
    expect(
      await payments.reconcileOnlineCheckouts(staff, order.id, { action: 'CANCEL' }),
    ).toMatchObject({
      pendingPickupCollection: false,
      rental: { paidVnd: 400_000n, remainingVnd: 0n },
    });
  });

  it('keeps a partly paid online link open and explains why', async () => {
    const { order, staff, customer } = await pickupFixture();
    const { provider } = await onlineRentalLink(customer, order.id);
    gateway.findPayosCheckout.mockResolvedValue({
      ...provider,
      status: 'PENDING',
      amountPaidVnd: 100_000,
    });
    const snapshot = await payments.reconcileOnlineCheckouts(staff, order.id, { action: 'CANCEL' });
    expect(snapshot.pendingPickupCollection).toBe(true);
    expect(snapshot.onlineCheckouts[0]?.issue).toContain('chưa khớp');
    expect(gateway.cancelPayosCheckout).not.toHaveBeenCalled();
  });

  it('closes abandoned links and pickup QR codes automatically once they expire', async () => {
    const online = await pickupFixture();
    const counter = await pickupFixture();
    const { payment, provider } = await onlineRentalLink(online.customer, online.order.id);
    const qr = await payments.createPickupCheckout(
      counter.staff,
      counter.order.id,
      counter.order.version,
    );
    const qrPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: qr.pickupCheckout!.id },
    });
    const states = new Map([
      [provider.orderCode, provider],
      [
        Number(qrPayment.providerOrderCode),
        {
          paymentLinkId: qrPayment.providerPaymentId,
          orderCode: Number(qrPayment.providerOrderCode),
          amountVnd: 1_200_000,
          amountPaidVnd: 0,
        },
      ],
    ]);
    gateway.findPayosCheckout.mockImplementation((code: number) =>
      Promise.resolve(states.has(code) ? { ...states.get(code), status: 'PENDING' } : null),
    );
    gateway.cancelPayosCheckout.mockImplementation((link: string) =>
      Promise.resolve({
        ...[...states.values()].find((state) => state.paymentLinkId === link),
        status: 'CANCELLED',
      }),
    );
    const statuses = () =>
      prisma.payment.findMany({
        where: { orderId: { in: [online.order.id, counter.order.id] } },
        select: { status: true },
      });
    await payments.processExpiredCheckouts();
    expect((await statuses()).every(({ status }) => status === 'PENDING')).toBe(true);

    // Links created before expiry was recorded are closed by their age.
    await prisma.payment.update({
      where: { id: payment.id },
      data: { expiresAt: null, createdAt: new Date(Date.now() - 16 * 60_000) },
    });
    await prisma.payment.updateMany({
      where: { orderId: counter.order.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await payments.processExpiredCheckouts();
    expect((await statuses()).map(({ status }) => status)).toEqual([
      'CANCELLED',
      'CANCELLED',
      'CANCELLED',
    ]);
  });

  it('does not hand out an expired online link again', async () => {
    const { order, customer } = await pickupFixture();
    const { payment, provider } = await onlineRentalLink(customer, order.id);
    await prisma.payment.update({
      where: { id: payment.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    gateway.findPayosCheckout.mockResolvedValue({ ...provider, status: 'EXPIRED' });
    expect((await onlineRentalLink(customer, order.id)).payment.status).toBe('CANCELLED');
    expect((await onlineRentalLink(customer, order.id, 'retry')).payment.status).toBe('PENDING');
  });

  it('refuses a cheaper costume once the higher rental is already paid', async () => {
    const { order, staff } = await pickupFixture();
    const manager = structuredClone(staff);
    manager.roleAssignments[0]!.role.rolePermissions.push({
      permission: { module: 'rentals', action: 'manage', scope: 'BRANCH' },
    } as never);
    await prisma.rentalOrder.update({ where: { id: order.id }, data: { status: 'CONFIRMED' } });
    await payments.createCashPayment(staff, order.id, {
      purpose: 'RENTAL',
      amountVnd: 400_000n,
      idempotencyKey: `full-${order.id}`,
    });
    const cheaper = await prisma.costumeVariant.create({
      data: {
        modelId,
        variantCode: `CHEAP-${marker}`,
        sizeCode: 'S',
        colorCode: 'RED',
        dailyRentalPriceVnd: 300_000n,
        depositAmountVnd: 800_000n,
        replacementValueVnd: 900_000n,
      },
    });
    const unit = await prisma.costumeUnit.create({
      data: {
        unitCode: `CHEAP-${marker}`,
        variantId: cheaper.id,
        currentBranchId: branchId,
        conditionGrade: 'GOOD',
        operationalStatus: 'READY',
      },
    });
    const item = await prisma.rentalOrderItem.findFirstOrThrow({ where: { orderId: order.id } });
    try {
      await expect(
        rentals.amendOrderItem(manager, order.id, item.id, {
          expectedVersion: order.version,
          newVariantId: cheaper.id,
          newUnitId: unit.id,
          reason: 'Smaller size',
        }),
      ).rejects.toMatchObject({ code: 'AMENDMENT_BELOW_PAID_RENTAL' });
    } finally {
      await prisma.costumeUnit.delete({ where: { id: unit.id } });
      await prisma.costumeVariant.delete({ where: { id: cheaper.id } });
    }
  });

  it('blocks online and transfer fee collection until the return is assessed', async () => {
    const { order, staff, customer } = await pickupFixture();
    await prisma.rentalOrder.update({
      where: { id: order.id },
      data: {
        status: 'RETURN_INSPECTION',
        inspectionStatus: 'PENDING_ASSESSMENT',
        lateFeeVnd: 50_000n,
      },
    });
    const fee = { purpose: 'EXTRA', amountVnd: 50_000n } as const;
    await expect(
      payments.createCheckout(customer, order.id, { ...fee, idempotencyKey: `x1-${order.id}` }),
    ).rejects.toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    await expect(
      payments.createBankTransferPayment(staff, order.id, {
        ...fee,
        idempotencyKey: `x2-${order.id}`,
        transactionReference: `x2-${order.id}`,
      }),
    ).rejects.toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
  });
});
