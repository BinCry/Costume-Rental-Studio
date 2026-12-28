const { afterEach, beforeEach, describe, expect, it, vi } = globalThis;

const now = new Date('2026-12-28T03:00:00.000Z');
const order = (status, plannedStartAt) => ({
  id: `id-${status}`,
  orderCode: `ORD-${status}`,
  status,
  plannedStartAt,
  plannedDueAt: '2026-12-31T03:00:00.000Z',
  items: [],
});

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now });
  vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
  vi.stubGlobal('window', {
    sessionStorage: { getItem: () => 'access-token', setItem() {}, removeItem() {}, clear() {} },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function serve(orders) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      const status = new URL(url).searchParams.get('status');
      const items = orders.filter((entry) => entry.status === status);
      return new Response(
        JSON.stringify({ success: true, data: { items, pagination: { totalPages: 1 } } }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    }),
  );
}

describe('work list for confirmed orders', () => {
  it('asks staff to prepare confirmed orders before pickup', async () => {
    serve([
      order('CONFIRMED', '2026-12-28T09:00:00.000Z'),
      order('PREPARING', '2026-12-28T09:00:00.000Z'),
    ]);
    const { listDashboardTasks } = await import('../src/api/client.ts');
    const tasks = await listDashboardTasks();
    expect(tasks.map(({ orderId, kind, group }) => [orderId, kind, group])).toEqual([
      ['ORD-CONFIRMED', 'handover', 'Hôm nay'],
      ['ORD-PREPARING', 'handover', 'Hôm nay'],
    ]);
    expect(tasks[0].task).toBe('Chuẩn bị đồ trước giờ nhận 28/12/2026 16:00');
  });

  it('flags a confirmed order whose customer missed the pickup time', async () => {
    serve([order('CONFIRMED', '2026-11-18T01:12:00.000Z')]);
    const { listDashboardTasks } = await import('../src/api/client.ts');
    const [task] = await listDashboardTasks();
    expect(task.group).toBe('Quá hạn');
    expect(task.task).toContain('Khách chưa đến nhận');
  });
});

describe('work list for returned orders', () => {
  it('keeps an order on the board until it is inspected and settled', async () => {
    serve([
      {
        ...order('RETURN_INSPECTION', '2026-12-20T03:00:00.000Z'),
        plannedDueAt: '2026-12-26T03:00:00.000Z',
        returnedAt: '2026-12-26T02:00:00.000Z',
      },
    ]);
    const { listDashboardTasks } = await import('../src/api/client.ts');
    const [task] = await listDashboardTasks();
    expect([task.kind, task.group, task.workDate, task.status]).toEqual([
      'inspection',
      'Hôm nay',
      '2026-12-28',
      'Cần xử lý',
    ]);
    expect(task.task).toBe('Khách trả đồ lúc 26/12/2026 09:00: kiểm đồ, quyết toán và hoàn cọc');
  });
});
