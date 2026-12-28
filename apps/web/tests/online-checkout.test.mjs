const { afterEach, beforeEach, expect, it, vi } = globalThis;

const success = (data) =>
  new Response(JSON.stringify({ success: true, data }), {
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
  const store = new Map([['costume-rental.access-token', 'access-token']]);
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('asks for a new payment link when the remembered one was closed', async () => {
  const link = (status) =>
    success({ payment: { status }, checkoutUrl: `https://pay.example.test/${status}` });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      success({
        items: [{ id: 'order-1', orderCode: 'ORD-1', status: 'CONFIRMED', version: 1, items: [] }],
      }),
    )
    .mockResolvedValueOnce(link('PENDING'))
    .mockResolvedValueOnce(link('CANCELLED'))
    .mockResolvedValueOnce(link('PENDING'));
  vi.stubGlobal('fetch', fetch);
  const { createPaymentCheckout, listOrders } = await import('../src/api/client.ts');
  await listOrders({ loadPendingAvailability: false });
  await createPaymentCheckout('ORD-1', 'RENTAL', 700000);
  const second = await createPaymentCheckout('ORD-1', 'RENTAL', 700000);
  expect(second.payment.status).toBe('PENDING');
  const keys = fetch.mock.calls.slice(1).map(([, init]) => JSON.parse(init.body).idempotencyKey);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});
