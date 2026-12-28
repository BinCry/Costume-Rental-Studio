const { afterEach, beforeEach, expect, it, vi } = globalThis;

const success = (data) =>
  new Response(JSON.stringify({ success: true, data }), {
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
  vi.stubGlobal('window', {
    sessionStorage: { getItem: () => 'access-token' },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('counts deposit deductions when reporting return fee status', async () => {
  const { extraFeeStatus } = await import('../src/api/client.ts');
  expect(extraFeeStatus(0, 0, 0, 0)).toBe('Không có');
  expect(extraFeeStatus(200000, 200000, 0, 0)).toBe('Đã trừ vào cọc');
  expect(extraFeeStatus(200000, 150000, 50000, 0)).toBe('Trừ cọc và thu thêm đủ');
  expect(extraFeeStatus(200000, 0, 200000, 0)).toBe('Đã thu đủ');
  expect(extraFeeStatus(200000, 100000, 0, 0)).toMatch(/^Còn thu 100\.000\sđ$/);
  expect(extraFeeStatus(200000, 0, 0, 0)).toBe('Chưa thu');
  expect(extraFeeStatus(200000, 0, 0, 200000)).toBe('Chờ thanh toán online');
});

it('explains a fee that was deducted from the deposit to the customer', async () => {
  const order = {
    id: 'order-uuid',
    orderCode: 'ORD-2026-2',
    status: 'COMPLETED',
    version: 9,
    plannedStartAt: '2026-12-09T05:15:00.000Z',
    plannedDueAt: '2026-12-10T05:15:00.000Z',
    depositDeductionVnd: '200000',
    items: [
      {
        id: 'item-1',
        unitDailyPriceVnd: '350000',
        unitDepositVnd: '1000000',
        billableDays: 1,
        damageFeeVnd: '200000',
        missingFeeVnd: '0',
        damageNotes: 'Vết xước nhỏ ở tà áo.',
      },
    ],
    payments: [
      { purpose: 'RENTAL', amountVnd: '350000', status: 'SUCCEEDED', refunds: [] },
      {
        purpose: 'DEPOSIT',
        amountVnd: '1000000',
        status: 'SUCCEEDED',
        refunds: [{ amountVnd: '800000', status: 'COMPLETED' }],
      },
    ],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const path = String(url);
      if (path.includes('/api/v1/rentals/orders?'))
        return Promise.resolve(success({ items: [order] }));
      if (path.includes('/api/v1/customers/me'))
        return Promise.resolve(success({ customerCode: 'KH-2' }));
      throw new Error('Unexpected request ' + path);
    }),
  );
  const { listCustomerOrders } = await import('../src/api/client.ts');
  const [mapped] = await listCustomerOrders();
  expect(mapped).toMatchObject({
    extra: 200000,
    extraStatus: 'Đã trừ vào cọc',
    refund: 800000,
  });
  expect(mapped.extraNote).toContain('Vết xước nhỏ ở tà áo');
  expect(mapped.extraNote).toContain('200.000 đ vào tiền cọc');
});
