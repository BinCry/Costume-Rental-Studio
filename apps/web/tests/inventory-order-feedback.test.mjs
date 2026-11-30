// Test the browser API adapter without a DOM or backend process.
const { afterEach, beforeEach, describe, expect, it, vi } = globalThis;

const accessTokenKey = 'costume-rental.access-token';
let values;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function success(data) {
  return jsonResponse({ success: true, data });
}

function error(status, code, message, details) {
  return jsonResponse({ success: false, error: { code, message, details } }, status);
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
  values = new Map();
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
      clear: () => values.clear(),
    },
  });
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('inventory and rental order feedback', () => {
  it('labels allocated units as rented while the order is active', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      success({
        items: [
          {
            id: 'order-1',
            orderCode: 'RT-ACTIVE-01',
            status: 'ACTIVE',
            version: 3,
            plannedStartAt: '2026-11-20T03:00:00.000Z',
            plannedDueAt: '2026-11-22T03:00:00.000Z',
            items: [
              {
                id: 'order-item-1',
                allocationStatus: 'ACTIVE',
                variantId: 'variant-1',
                variant: { sizeCode: 'M', colorCode: 'Đỏ', model: { name: 'Đầm thử' } },
                unit: { id: 'unit-1', unitCode: 'UNIT-009', operationalStatus: 'READY' },
              },
            ],
          },
        ],
        pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
      }),
    );
    const { listOrders } = await import('../src/api/client.ts');

    const [order] = await listOrders({ loadPendingAvailability: false });

    expect(order.items[0]).toMatchObject({ unitCode: 'UNIT-009', unitStatus: 'Đang ở khách' });
  });

  it.each([
    [
      'UNIT_SCHEDULE_CONFLICT',
      'Bộ đã có lịch xử lý trùng khoảng thời gian. Hãy chọn khung giờ khác hoặc kiểm tra lịch hiện có.',
    ],
    ['UNIT_CODE_CONFLICT', 'Barcode này đã được dùng cho một bộ khác. Hãy nhập mã khác.'],
    [
      'UNIT_UNAVAILABLE',
      'Bộ không còn sẵn sàng cho thao tác này. Hãy tải lại tồn kho và chọn bộ khác.',
    ],
    ['UNIT_NOT_FOUND', 'Không tìm thấy bộ trang phục này. Hãy kiểm tra lại barcode.'],
  ])('explains the reason for inventory conflict %s', async (code, message) => {
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch.mockResolvedValueOnce(error(409, code, 'Conflict'));
    const { createUnitBlock } = await import('../src/api/client.ts');

    await expect(
      createUnitBlock('unit-1', {
        type: 'CLEANING',
        from: '2026-12-01T10:00:00+07:00',
        until: '2026-12-01T12:00:00+07:00',
        reason: 'Kiểm tra',
      }),
    ).rejects.toMatchObject({ status: 409, code, message });
  });

  it('keeps a useful refresh instruction for conflicts without a specific mapping', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch.mockResolvedValueOnce(error(409, 'UNLISTED_CONFLICT', 'Conflict'));
    const { createUnitBlock } = await import('../src/api/client.ts');

    await expect(
      createUnitBlock('unit-1', {
        type: 'CLEANING',
        from: '2026-12-01T10:00:00+07:00',
        until: '2026-12-01T12:00:00+07:00',
        reason: 'Kiểm tra',
      }),
    ).rejects.toMatchObject({
      status: 409,
      message:
        'Thao tác chưa được thực hiện vì dữ liệu không còn ở trạng thái phù hợp. Hãy tải lại và kiểm tra trạng thái hiện tại trước khi thử lại.',
    });
  });
});
