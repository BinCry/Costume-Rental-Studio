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

it('shows active rental times in Vietnam across midnight', async () => {
  values.set(accessTokenKey, 'access-token');
  globalThis.fetch.mockResolvedValueOnce(
    success({
      items: [
        {
          unit: { unitCode: 'UNIT-1' },
          order: {
            orderCode: 'ORD-1',
            plannedStartAt: '2026-03-05T17:00:00.000Z',
            plannedDueAt: '2026-03-05T18:30:00.000Z',
          },
        },
      ],
    }),
  );
  const { listActiveRentals } = await import('../src/api/client.ts');
  const [rental] = await listActiveRentals();
  expect(rental).toMatchObject({ pickedUp: '06/03/2026 00:00', due: '06/03/2026 01:30' });
});

it('shows inventory unit events in Vietnamese time with readable event names', async () => {
  values.set(accessTokenKey, 'access-token');
  globalThis.fetch.mockResolvedValueOnce(
    success({
      items: [
        {
          occurredAt: '2026-03-05T17:00:00.000Z',
          eventType: 'TRANSFER_RECEIVED',
          notes: 'Kho Quận 3',
        },
        { occurredAt: '2026-03-05T15:00:00.000Z', eventType: 'NEW_EVENT' },
      ],
      pagination: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1 },
    }),
  );
  const { listInventoryUnitEvents } = await import('../src/api/client.ts');
  await expect(listInventoryUnitEvents('unit-1')).resolves.toEqual([
    '06/03/2026 00:00 · Nhận điều chuyển · Kho Quận 3',
    '05/03/2026 22:00 · Cập nhật bộ',
  ]);
});

function stubQuoteApi() {
  const variant = {
    id: 'variant-pearl-l',
    modelId: 'model-pearl',
    variantCode: 'AD-PEARL-L',
    sizeCode: 'L',
    colorCode: 'BLACK',
    dailyRentalPriceVnd: 450000,
    depositAmountVnd: 1250000,
    model: { id: 'model-pearl', name: 'Áo dài Ngọc Trai', category: { name: 'Áo dài' } },
  };
  const page = (items) =>
    success({ items, pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 } });
  const state = {
    quote: () => jsonResponse({}),
    order: () => jsonResponse({}),
    orderLookup: () => error(404, 'RENTAL_ORDER_NOT_FOUND', 'Rental order not found'),
  };
  globalThis.fetch.mockImplementation((url) => {
    const path = String(url);
    if (path.includes('/api/v1/public/catalog/variants')) return Promise.resolve(page([variant]));
    if (path.includes('/api/v1/public/branches'))
      return Promise.resolve(page([{ id: 'branch-3', name: 'Costume Studio Quận 3' }]));
    if (path.includes('/api/v1/auth/me'))
      return Promise.resolve(
        success({ id: 'user-1', displayName: 'Chou', email: 'chou@example.test', roles: [] }),
      );
    if (path.includes('/api/v1/rentals/quotes')) return Promise.resolve(state.quote());
    if (path.includes('/api/v1/public/rental-estimate')) return Promise.resolve(state.quote());
    if (path.includes('/api/v1/rentals/orders/by-request/'))
      return Promise.resolve(state.orderLookup());
    if (path.includes('/api/v1/rentals/orders')) return Promise.resolve(state.order());
    throw new Error('Unexpected request ' + path);
  });
  return state;
}

const quoteDraft = {
  costumeId: 'model-pearl',
  variant: 'L / BLACK',
  quantity: 1,
  branch: 'Costume Studio Quận 3',
  pickup: '2026-11-20T10:00',
  returnAt: '2026-11-22T10:00',
  name: 'Chou',
  phone: '0123456789',
  note: '',
};

describe('web API client session and error handling', () => {
  it('uploads a catalog image with progress and the requested display order', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const listeners = new Map();
    let formData;
    class TestXMLHttpRequest {
      upload = {
        addEventListener: (event, callback) => listeners.set(`upload:${event}`, callback),
      };
      status = 204;
      open = vi.fn();
      addEventListener = (event, callback) => listeners.set(event, callback);
      send = vi.fn((body) => {
        formData = body;
        listeners.get('upload:progress')({ lengthComputable: true, loaded: 50, total: 100 });
        listeners.get('load')();
      });
    }
    vi.stubGlobal('XMLHttpRequest', TestXMLHttpRequest);
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          objectKey: 'catalog-staging/models/model-1/image.webp',
          uploadUrl: 'https://s3.example.test/upload',
          fields: { key: 'catalog-staging/models/model-1/image.webp', policy: 'signed-policy' },
        }),
      )
      .mockResolvedValueOnce(success({ id: 'media-1' }));
    const progress = [];

    const { uploadCatalogMedia } = await import('../src/api/client.ts');
    await uploadCatalogMedia(
      'model',
      'model-1',
      new File(['image-content'], 'look.webp', { type: 'image/webp' }),
      'Áo dài xanh',
      4,
      (value) => progress.push(value),
    );

    expect(progress).toEqual([48, 100]);
    expect(formData.get('key')).toBe('catalog-staging/models/model-1/image.webp');
    expect(formData.get('file').name).toBe('look.webp');
    expect(globalThis.fetch.mock.calls[0][0]).toBe(
      'https://api.example.test/api/v1/uploads/presign',
    );
    expect(JSON.parse(globalThis.fetch.mock.calls[1][1].body)).toEqual({
      uploadKey: 'catalog-staging/models/model-1/image.webp',
      sortOrder: 4,
      altText: 'Áo dài xanh',
    });
  });

  it('lists, reorders, and deletes catalog images using the API media contract', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const media = {
      id: 'media-1',
      objectKey: 'catalog/models/model-1/cover.webp',
      mediaUrl: 'https://cdn.example.test/cover.webp',
      sortOrder: 2,
      altText: 'Áo dài màu xanh',
      modelId: 'model-1',
    };
    globalThis.fetch
      .mockResolvedValueOnce(success([media]))
      .mockResolvedValueOnce(success({ ...media, sortOrder: 0 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const { deleteCatalogMedia, listCatalogMedia, updateCatalogMedia } =
      await import('../src/api/client.ts');
    await expect(listCatalogMedia('model', 'model/1')).resolves.toEqual([media]);
    await expect(updateCatalogMedia('media-1', { sortOrder: 0 })).resolves.toMatchObject({
      id: 'media-1',
      sortOrder: 0,
    });
    await expect(deleteCatalogMedia('media-1')).resolves.toBeUndefined();

    expect(globalThis.fetch.mock.calls.map(([url, init]) => [url, init.method ?? 'GET'])).toEqual([
      ['https://api.example.test/api/v1/catalog/models/model%2F1/media', 'GET'],
      ['https://api.example.test/api/v1/catalog/media/media-1', 'PATCH'],
      ['https://api.example.test/api/v1/catalog/media/media-1', 'DELETE'],
    ]);
    expect(JSON.parse(globalThis.fetch.mock.calls[1][1].body)).toEqual({ sortOrder: 0 });
    expect(new Headers(globalThis.fetch.mock.calls[2][1].headers).get('Authorization')).toBe(
      'Bearer studio-access-token',
    );
  });

  it('localizes permission text from the action, module and scope', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      success([
        {
          id: 'permission-1',
          code: 'rentals.handover.branch',
          module: 'rentals',
          action: 'handover',
          scope: 'BRANCH',
          description: 'Hand over rentals at the branch',
        },
      ]),
    );
    const { listRbacPermissions } = await import('../src/api/client.ts');
    await expect(listRbacPermissions()).resolves.toMatchObject([
      {
        code: 'rentals.handover.branch',
        label: 'Giao · Đơn thuê',
        description: 'Phạm vi: Chi nhánh được phân công',
      },
    ]);
  });

  it('requests every report for the selected branch and date range', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [{ id: 'branch-1', name: 'Chi nhánh Quận 1' }],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        success({
          from: '2026-10-01T00:00:00.000Z',
          to: '2026-10-08T00:00:00.000Z',
          branchId: 'branch-1',
          ordersCreated: 2,
          overdueOrders: 1,
          rentalRevenueVnd: '1200000',
          depositsHeldVnd: '800000',
          completedRefundVnd: '100000',
        }),
      )
      .mockResolvedValueOnce(success({ totalOrders: 2, overdueOrders: 1 }))
      .mockResolvedValueOnce(
        success({ byStatus: [{ status: 'SUCCEEDED', count: 2 }], byMethod: [] }),
      )
      .mockResolvedValueOnce(
        success({
          totalRevenueVnd: '1200000',
          periods: [
            {
              period: '2026-10-03',
              rentalVnd: '1200000',
              extraVnd: '0',
              totalVnd: '1200000',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        success({
          totalUnits: 8,
          byOperationalStatus: [
            { operationalStatus: 'READY', count: 6 },
            { operationalStatus: 'REPAIR', count: 2 },
          ],
          byConditionGrade: [
            { conditionGrade: 'GOOD', count: 7 },
            { conditionGrade: 'FAIR', count: 1 },
          ],
        }),
      );

    const { listReports } = await import('../src/api/client.ts');
    await expect(
      listReports('Chi nhánh Quận 1', {
        from: '2026-10-01',
        to: '2026-10-07',
        groupBy: 'day',
      }),
    ).resolves.toMatchObject([
      {
        branch: 'Chi nhánh Quận 1',
        period: '01/10/2026 → 07/10/2026',
        rentalCount: 2,
        rentalRevenue: 1200000,
        revenuePeriods: [{ period: '2026-10-03', rentalVnd: 1200000 }],
      },
    ]);

    const reportCalls = globalThis.fetch.mock.calls.slice(1);
    expect(reportCalls).toHaveLength(5);
    for (const [url] of reportCalls) {
      const parsed = new URL(url);
      expect(parsed.searchParams.get('branchId')).toBe('branch-1');
      expect(parsed.searchParams.get('from')).toBe('2026-09-30T17:00:00.000Z');
      expect(parsed.searchParams.get('to')).toBe('2026-10-07T17:00:00.000Z');
      expect(parsed.searchParams.get('groupBy')).toBe('day');
    }
  });

  it('does not fall back to a chain-wide report when the selected branch is unknown', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      success({
        items: [],
        pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 },
      }),
    );
    const { listReports } = await import('../src/api/client.ts');

    await expect(listReports('Chi nhánh chưa tải được')).rejects.toMatchObject({
      code: 'BRANCH_CONTEXT_MISSING',
    });
    expect(globalThis.fetch).toHaveBeenCalledOnce();
  });

  it('does not fall back to a chain-wide inventory query when the selected branch is unknown', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      success({ items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 } }),
    );
    const { listInventoryUnits } = await import('../src/api/client.ts');

    await expect(listInventoryUnits('Chi nhánh chưa tải được')).rejects.toMatchObject({
      code: 'BRANCH_CONTEXT_MISSING',
    });
    expect(globalThis.fetch).toHaveBeenCalledOnce();
  });

  it('deletes a capacity window using the authenticated scheduling contract', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch.mockResolvedValueOnce(success({ id: 'window-1' }));
    const { deleteCapacityWindow } = await import('../src/api/client.ts');

    await expect(deleteCapacityWindow('window-1')).resolves.toBeUndefined();
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/scheduling/capacity-windows/window-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('sends Ops Agent chat through the authenticated public Agent endpoint', async () => {
    const agentResult = {
      caseId: '10000000-0000-4000-8000-000000000001',
      state: 'SUCCEEDED',
      message: 'Đơn đang chờ xác nhận.',
      evidence: [
        {
          sourceType: 'live_tool',
          sourceId: 'get_rental_order',
          citation: 'RT-TEST-01 · phiên bản 2',
          observedAt: '2026-10-17T09:00:00.000Z',
        },
      ],
      completed: true,
    };
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch.mockResolvedValueOnce(success(agentResult));
    const { sendOpsAgentMessage } = await import('../src/api/client.ts');
    const branchId = '20000000-0000-4000-8000-000000000001';

    await expect(
      sendOpsAgentMessage('Kiểm tra đơn RT-TEST-01', branchId, agentResult.caseId),
    ).resolves.toEqual(agentResult);

    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(new URL(url).pathname).toBe('/api/v1/agent/messages');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      message: 'Kiểm tra đơn RT-TEST-01',
      branchId,
      caseId: agentResult.caseId,
    });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer studio-access-token');
  });

  it('sends the selected branch header with Ops Agent case and approval requests', async () => {
    const result = {
      caseId: '10000000-0000-4000-8000-000000000001',
      state: 'SUCCEEDED',
      message: 'Đã cập nhật.',
      evidence: [],
      completed: true,
    };
    const branchId = '20000000-0000-4000-8000-000000000001';
    globalThis.fetch.mockImplementation(() => Promise.resolve(success(result)));
    const {
      getOpsAgentCase,
      confirmOpsAgentCase,
      rejectOpsAgentConfirmation,
      approveOpsAgentAction,
      rejectOpsAgentAction,
      cancelOpsAgentCase,
    } = await import('../src/api/client.ts');

    await getOpsAgentCase(result.caseId, branchId);
    await confirmOpsAgentCase(result.caseId, 'confirmation-1', branchId);
    await rejectOpsAgentConfirmation(result.caseId, 'confirmation-1', branchId);
    await approveOpsAgentAction('approval-1', branchId);
    await rejectOpsAgentAction('approval-1', branchId);
    await cancelOpsAgentCase(result.caseId, branchId);

    expect(globalThis.fetch).toHaveBeenCalledTimes(6);
    for (const [, init] of globalThis.fetch.mock.calls) {
      expect(new Headers(init.headers).get('X-Branch-Id')).toBe(branchId);
    }
  });

  it('explains an unconfigured Agent service without falling back to fixture answers', async () => {
    globalThis.fetch.mockResolvedValueOnce(error(503, 'AI_SERVICE_NOT_CONFIGURED', 'Unavailable'));
    const { sendOpsAgentMessage } = await import('../src/api/client.ts');

    await expect(
      sendOpsAgentMessage('Quy trình nhận đồ trả là gì?', '20000000-0000-4000-8000-000000000001'),
    ).rejects.toMatchObject({
      status: 503,
      code: 'AI_SERVICE_NOT_CONFIGURED',
      message:
        'Ops Agent chưa được cấu hình dịch vụ AI. Hãy giữ nguyên câu hỏi và kiểm tra cấu hình máy chủ.',
    });
  });

  it('explains when Ops Agent case analysis is disabled instead of showing a generic server error', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      error(503, 'AGENT_READINESS_ANALYSIS_DISABLED', 'Rental readiness analysis is disabled'),
    );
    const { listOpsAgentCases } = await import('../src/api/client.ts');

    await expect(listOpsAgentCases('20000000-0000-4000-8000-000000000001')).rejects.toMatchObject({
      status: 503,
      code: 'AGENT_READINESS_ANALYSIS_DISABLED',
      message:
        'Tính năng phân tích tình huống đang tắt trên hệ thống. Chưa có phân tích nào được tạo; quản trị viên cần bật tính năng này trong cấu hình máy chủ.',
    });
  });

  it('explains why an existing account cannot be linked to a staff profile', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      error(409, 'STAFF_CONFLICT', 'Account is not eligible for staff linking'),
    );
    const { listStaff } = await import('../src/api/client.ts');

    await expect(listStaff()).rejects.toMatchObject({
      status: 409,
      code: 'STAFF_CONFLICT',
      message:
        'Không thể liên kết tài khoản này với nhân viên. Kiểm tra trạng thái và xác minh email của tài khoản, hoặc kiểm tra mã nhân viên và số điện thoại có bị trùng không.',
    });
  });

  it('loads Agent case state and exposes only the current case actions supported by Studio API', async () => {
    const result = {
      caseId: '10000000-0000-4000-8000-000000000002',
      state: 'WAITING_CONFIRMATION',
      message: 'Đang chờ người vận hành xác nhận.',
      evidence: [],
      pendingConfirmation: {
        confirmationId: '10000000-0000-4000-8000-000000000003',
        summary: 'Tạo yêu cầu chặn lịch vệ sinh.',
        expiresAt: '2026-10-17T10:00:00.000Z',
      },
      completed: false,
    };
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch
      .mockResolvedValueOnce(success(result))
      .mockResolvedValueOnce(
        success({ ...result, state: 'WAITING_APPROVAL', pendingConfirmation: null }),
      )
      .mockResolvedValueOnce(
        success({ ...result, state: 'REJECTED', pendingConfirmation: null, completed: true }),
      )
      .mockResolvedValueOnce(
        success({ ...result, state: 'SUCCEEDED', pendingConfirmation: null, completed: true }),
      )
      .mockResolvedValueOnce(
        success({ ...result, state: 'REJECTED', pendingConfirmation: null, completed: true }),
      )
      .mockResolvedValueOnce(
        success({ ...result, state: 'CANCELLED', pendingConfirmation: null, completed: true }),
      );
    const {
      getOpsAgentCase,
      confirmOpsAgentCase,
      rejectOpsAgentConfirmation,
      approveOpsAgentAction,
      rejectOpsAgentAction,
      cancelOpsAgentCase,
    } = await import('../src/api/client.ts');

    const branchId = '20000000-0000-4000-8000-000000000001';
    await expect(getOpsAgentCase(result.caseId, branchId)).resolves.toEqual(result);
    await confirmOpsAgentCase(result.caseId, result.pendingConfirmation.confirmationId, branchId);
    await rejectOpsAgentConfirmation(
      result.caseId,
      result.pendingConfirmation.confirmationId,
      branchId,
    );
    await approveOpsAgentAction('10000000-0000-4000-8000-000000000004', branchId);
    await rejectOpsAgentAction('10000000-0000-4000-8000-000000000005', branchId);
    await cancelOpsAgentCase(result.caseId, branchId);

    expect(
      globalThis.fetch.mock.calls.map(([url, init]) => [new URL(url).pathname, init.method]),
    ).toEqual([
      ['/api/v1/agent/cases/' + result.caseId, undefined],
      [
        '/api/v1/agent/cases/' +
          result.caseId +
          '/confirmations/' +
          result.pendingConfirmation.confirmationId +
          '/confirm',
        'POST',
      ],
      [
        '/api/v1/agent/cases/' +
          result.caseId +
          '/confirmations/' +
          result.pendingConfirmation.confirmationId +
          '/reject',
        'POST',
      ],
      ['/api/v1/agent/approvals/10000000-0000-4000-8000-000000000004/approve', 'POST'],
      ['/api/v1/agent/approvals/10000000-0000-4000-8000-000000000005/reject', 'POST'],
      ['/api/v1/agent/cases/' + result.caseId + '/cancel', 'POST'],
    ]);
    expect(JSON.parse(globalThis.fetch.mock.calls[3][1].body)).toEqual({});
    expect(JSON.parse(globalThis.fetch.mock.calls[4][1].body)).toEqual({});
    for (const [, init] of globalThis.fetch.mock.calls) {
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer studio-access-token');
    }
  });

  it('asks the live knowledge answer endpoint and preserves citation metadata', async () => {
    const answer = {
      outcome: 'answered',
      answer: 'Đây là câu trả lời có căn cứ.',
      provisional: true,
      sources: [
        {
          documentId: 'policy-doc-1',
          heading: 'Chính sách trả đồ',
          citation: 'Mục 4 · trang 2',
          domain: 'staff_internal',
          status: 'UNVERIFIED',
          businessAuthority: false,
        },
      ],
    };
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch.mockResolvedValueOnce(success({ result: answer }));
    const { answerOpsKnowledge } = await import('../src/api/client.ts');

    await expect(answerOpsKnowledge('Chính sách trả đồ?', 4)).resolves.toEqual(answer);

    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(new URL(url).pathname).toBe('/api/v1/knowledge/answer');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ query: 'Chính sách trả đồ?', topK: 4 });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer studio-access-token');
  });

  it('groups public catalog variants under one model and follows API pagination', async () => {
    const model = {
      id: 'model-1',
      name: 'Đầm thử',
      category: { name: 'Đầm' },
      media: [{ mediaUrl: 'https://img.example.test/dam.jpg', altText: 'Đầm xanh' }],
    };
    const variant = (id, size, code) => ({
      id,
      modelId: 'model-1',
      variantCode: code,
      sizeCode: size,
      colorCode: 'Xanh',
      dailyRentalPriceVnd: 150000,
      depositAmountVnd: 500000,
      model,
    });
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [variant('variant-s', 'S', 'DAM-S-XANH')],
          pagination: { page: 1, pageSize: 1, totalItems: 2, totalPages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        success({
          items: [variant('variant-m', 'M', 'DAM-M-XANH')],
          pagination: { page: 2, pageSize: 1, totalItems: 2, totalPages: 2 },
        }),
      );
    const { listCatalog } = await import('../src/api/client.ts');

    const catalog = await listCatalog();

    expect(catalog).toHaveLength(1);
    expect(catalog[0]).toMatchObject({
      id: 'model-1',
      imageUrl: 'https://img.example.test/dam.jpg',
      sizes: ['S', 'M'],
      apiVariants: [
        { id: 'variant-s', code: 'DAM-S-XANH', size: 'S', color: 'Xanh' },
        { id: 'variant-m', code: 'DAM-M-XANH', size: 'M', color: 'Xanh' },
      ],
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('maps the rental accessory row id and allocation status for return scanning', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      success({
        items: [
          {
            id: 'order-1',
            orderCode: 'RT-TEST-01',
            contactName: 'Người nhận đồ',
            contactPhone: '+84909998877',
            customer: { user: { displayName: 'Tên hồ sơ mới', phone: '+84901111111' } },
            policyVersion: { versionCode: 'V2', billingDayMode: 'ROLLING_24_HOURS' },
            status: 'ACTIVE',
            version: 3,
            plannedStartAt: '2026-10-14T03:00:00.000Z',
            plannedDueAt: '2026-10-15T03:00:00.000Z',
            pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
            items: [
              {
                id: 'order-item-1',
                allocationStatus: 'ACTIVE',
                returnConditionGrade: null,
                variantId: 'variant-1',
                variant: { sizeCode: 'M', colorCode: 'Đỏ', model: { name: 'Đầm thử' } },
                unit: { id: 'unit-1', unitCode: 'BC-TEST-01', operationalStatus: 'ACTIVE' },
                unitDailyPriceVnd: 100000,
                unitDepositVnd: 300000,
                billableDays: 1,
                accessories: [
                  {
                    id: 'rental-accessory-row-1',
                    modelAccessoryId: 'catalog-accessory-id',
                    accessoryName: 'Khăn',
                    quantityOut: 1,
                    quantityReturned: null,
                  },
                ],
              },
            ],
            payments: [],
          },
        ],
        pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
      }),
    );
    const { listOrders } = await import('../src/api/client.ts');

    const [order] = await listOrders({ loadPendingAvailability: false });

    expect(order.dayPolicy).toBe('Tính theo mỗi 24 giờ từ giờ nhận');
    expect(order.customer).toBe('Người nhận đồ');
    expect(order.phone).toBe('+84909998877');
    expect(order.items[0]).toMatchObject({
      id: 'order-item-1',
      apiAllocationStatus: 'ACTIVE',
      accessories: [{ id: 'rental-accessory-row-1', name: 'Khăn', quantityOut: 1 }],
    });
  });

  it('loads availability for every order variant and allocates units to matching lines', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-19T03:00:00.000Z'));
    const order = {
      id: 'order-mixed',
      orderCode: 'RT-MIXED-01',
      status: 'PENDING_CONFIRMATION',
      version: 3,
      plannedStartAt: '2026-10-20T03:00:00.000Z',
      plannedDueAt: '2026-10-21T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [
        {
          id: 'order-item-s',
          variantId: 'variant-s',
          variant: { sizeCode: 'S', colorCode: 'Đỏ', model: { name: 'Đầm thử' } },
        },
        {
          id: 'order-item-m',
          variantId: 'variant-m',
          variant: { sizeCode: 'M', colorCode: 'Xanh', model: { name: 'Áo dài' } },
        },
      ],
      payments: [
        { purpose: 'RENTAL', amountVnd: '100000', status: 'SUCCEEDED' },
        { purpose: 'RENTAL', amountVnd: '50000', status: 'PENDING' },
      ],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [order],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        success({ available: true, units: [{ id: 'unit-s', unitCode: 'BC-S' }] }),
      )
      .mockResolvedValueOnce(
        success({ available: true, units: [{ id: 'unit-m', unitCode: 'BC-M' }] }),
      )
      .mockResolvedValueOnce(success({ ...order, status: 'CONFIRMED', version: 4 }));
    const { confirmOrder, listOrders } = await import('../src/api/client.ts');

    const [mapped] = await listOrders();
    expect(mapped.items.map((item) => item.apiVariantId)).toEqual(['variant-s', 'variant-m']);
    expect(mapped.eligibleUnits).toEqual([
      {
        code: 'BC-S',
        variant: 'Đầm thử · S · Đỏ',
        apiVariantId: 'variant-s',
        status: 'READY',
        availableAtFixturePeriod: true,
      },
      {
        code: 'BC-M',
        variant: 'Áo dài · M · Xanh',
        apiVariantId: 'variant-m',
        status: 'READY',
        availableAtFixturePeriod: true,
      },
    ]);
    expect(mapped.money.find((line) => line.label === 'Tiền thuê')).toMatchObject({
      status: 'Có giao dịch đang xác minh',
      tone: 'warning',
    });

    const availabilityRequests = globalThis.fetch.mock.calls.slice(1, 3);
    expect(availabilityRequests.map(([url]) => new URL(url).searchParams.get('variantId'))).toEqual(
      ['variant-s', 'variant-m'],
    );
    await confirmOrder('RT-MIXED-01', 3, ['BC-M', 'BC-S']);
    expect(JSON.parse(globalThis.fetch.mock.calls[3][1].body)).toEqual({
      expectedVersion: 3,
      allocations: [
        { orderItemId: 'order-item-m', unitId: 'unit-m' },
        { orderItemId: 'order-item-s', unitId: 'unit-s' },
      ],
    });
  });

  it('skips availability checks for a pending order once its pickup time has passed', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-20T03:00:00.000Z'));
    globalThis.fetch.mockResolvedValueOnce(
      success({
        items: [
          {
            id: 'order-expired',
            orderCode: 'RT-EXPIRED-01',
            status: 'PENDING_CONFIRMATION',
            plannedStartAt: '2026-10-20T03:00:00.000Z',
            plannedDueAt: '2026-10-21T03:00:00.000Z',
            pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
            items: [{ id: 'line-1', variantId: 'variant-1' }],
          },
        ],
        pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
      }),
    );
    const { listOrders } = await import('../src/api/client.ts');

    const [order] = await listOrders();
    expect(order).toMatchObject({ pickupExpired: true, eligibleUnits: [] });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('extends an active rental through the existing API contract with the current version', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [
            {
              id: 'rental-order-id',
              orderCode: 'RT-EXTEND-01',
              status: 'ACTIVE',
              version: 7,
              plannedStartAt: '2026-10-20T03:00:00.000Z',
              plannedDueAt: '2026-10-21T03:00:00.000Z',
              pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
              items: [],
            },
          ],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success({ id: 'rental-order-id', version: 8 }));
    const { extendOrder, listOrders } = await import('../src/api/client.ts');

    await listOrders({ loadPendingAvailability: false });
    await extendOrder(
      'RT-EXTEND-01',
      7,
      '2026-10-23T03:30:00.000Z',
      'Khách cần thêm thời gian sử dụng',
    );

    const [url, init] = globalThis.fetch.mock.calls[1];
    expect(new URL(url).pathname).toBe('/api/v1/rentals/orders/rental-order-id/extend');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      expectedVersion: 7,
      newDueAt: '2026-10-23T03:30:00.000Z',
      reason: 'Khách cần thêm thời gian sử dụng',
    });
  });

  it('keeps cash payment retries idempotent while allowing a later collection attempt', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-CASH-01',
      status: 'RETURN_INSPECTION',
      version: 2,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [],
      payments: [],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [order],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success({ id: 'payment-1' }))
      .mockResolvedValueOnce(success({ id: 'payment-1' }))
      .mockResolvedValueOnce(success({ id: 'payment-2' }));
    const { listOrders, recordCashPayment } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    await recordCashPayment('RT-CASH-01', 'EXTRA', 125_000, 'attempt-1');
    await recordCashPayment('RT-CASH-01', 'EXTRA', 125_000, 'attempt-1');
    await recordCashPayment('RT-CASH-01', 'EXTRA', 125_000, 'attempt-2');

    const firstKey = JSON.parse(globalThis.fetch.mock.calls[1][1].body).idempotencyKey;
    const retryKey = JSON.parse(globalThis.fetch.mock.calls[2][1].body).idempotencyKey;
    const nextKey = JSON.parse(globalThis.fetch.mock.calls[3][1].body).idempotencyKey;
    expect(retryKey).toBe(firstKey);
    expect(nextKey).not.toBe(firstKey);
  });

  it('sends a missing return without pretending the costume was physically inspected', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-MISSING-01',
      status: 'ACTIVE',
      version: 4,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [],
      payments: [],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [order],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success({ ...order, status: 'RETURN_INSPECTION', version: 5 }));
    const { listOrders, returnOrder } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    await returnOrder('RT-MISSING-01', 4, false, 'Đã xác minh với khách', [
      {
        orderItemId: 'item-1',
        isMissing: true,
        damageNotes: 'Khách báo thất lạc trong quá trình sử dụng.',
        evidence: [
          {
            uploadKey: 'rental-staging/case.jpg',
            contentType: 'image/jpeg',
            size: 10,
          },
        ],
        accessories: [],
      },
    ]);

    expect(JSON.parse(globalThis.fetch.mock.calls[1][1].body)).toEqual({
      expectedVersion: 4,
      partial: false,
      returnNotes: 'Đã xác minh với khách',
      items: [
        {
          orderItemId: 'item-1',
          isMissing: true,
          damageNotes: 'Khách báo thất lạc trong quá trình sử dụng.',
          evidence: [
            {
              uploadKey: 'rental-staging/case.jpg',
              contentType: 'image/jpeg',
              size: 10,
            },
          ],
          accessories: [],
        },
      ],
    });
  });

  it('stores a login token and attaches it to later requests', async () => {
    const fetchMock = globalThis.fetch;
    fetchMock
      .mockResolvedValueOnce(success({ accessToken: 'access-1', user: { id: 'user-1' } }))
      .mockResolvedValueOnce(
        success({
          id: 'user-1',
          displayName: 'Khách thử nghiệm',
          email: 'khach@example.com',
          roles: [],
        }),
      );

    const { login, currentUser } = await import('../src/api/client.ts');
    await login('khach@example.com', 'password-test');
    const user = await currentUser();

    expect(user.id).toBe('user-1');
    expect(values.get(accessTokenKey)).toBe('access-1');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/api/v1/auth/login');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      email: 'khach@example.com',
      password: 'password-test',
    });
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get('Authorization')).toBe(
      'Bearer access-1',
    );
  });

  it('maps validation errors to a safe Vietnamese message and keeps structured details', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      error(422, 'VALIDATION_ERROR', 'Email chưa hợp lệ', {
        email: 'Kiểm tra định dạng email',
      }),
    );
    const { ApiClientError, login } = await import('../src/api/client.ts');

    await expect(login('sai-email', 'password-test')).rejects.toMatchObject({
      name: ApiClientError.name,
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Thông tin chưa hợp lệ. Hãy kiểm tra các trường đã nhập.',
      details: { email: 'Kiểm tra định dạng email' },
    });
  });

  it.each(['RATE_LIMITED', 'AUTH_RATE_LIMITED', 'API_REQUEST_FAILED'])(
    'explains login rate limits in Vietnamese (%s)',
    async (code) => {
      globalThis.fetch.mockResolvedValueOnce(
        code === 'API_REQUEST_FAILED'
          ? new Response('Too many requests', { status: 429 })
          : error(429, code, 'Too many requests'),
      );
      const { login } = await import('../src/api/client.ts');

      await expect(login('khach@example.com', 'password-test')).rejects.toMatchObject({
        status: 429,
        code,
        message: 'Đăng nhập tạm thời bị giới hạn. Vui lòng chờ tối đa 15 phút rồi thử lại.',
      });
    },
  );

  it('preserves a rate-limit error while restoring a cookie-backed session', async () => {
    globalThis.fetch.mockResolvedValueOnce(error(429, 'RATE_LIMITED', 'Too many requests'));
    const { restoreSession } = await import('../src/api/client.ts');

    await expect(restoreSession()).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      message:
        'Studio đang nhận quá nhiều yêu cầu từ kết nối này. Hãy chờ tối đa 15 phút rồi thử lại; tránh gửi liên tiếp.',
    });
    expect(globalThis.fetch.mock.calls[0][0]).toBe('https://api.example.test/api/v1/auth/refresh');
  });

  it('explains a CRM case status change the workflow does not allow', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      error(409, 'INVALID_CRM_CASE_TRANSITION', 'Case status transition is not allowed'),
    );
    const { login } = await import('../src/api/client.ts');

    await expect(login('khach@example.com', 'password-test')).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_CRM_CASE_TRANSITION',
      message:
        'Yêu cầu hỗ trợ không thể chuyển thẳng sang trạng thái này. Muốn đóng yêu cầu, hãy chuyển sang "Đã giải quyết" trước.',
    });
  });

  it('explains a phone or email that belongs to another account', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      error(409, 'CONTACT_CONFLICT', 'Email or phone is already in use'),
    );
    const { login } = await import('../src/api/client.ts');

    await expect(login('khach@example.com', 'password-test')).rejects.toMatchObject({
      status: 409,
      code: 'CONTACT_CONFLICT',
      message:
        'Số điện thoại hoặc email này đã được dùng cho tài khoản khác. Hãy tìm hồ sơ khách sẵn có hoặc nhập thông tin khác.',
    });
  });

  it('explains choosing the same CRM case owner again', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      error(409, 'CRM_CASE_OWNER_UNCHANGED', 'Case already has this owner'),
    );
    const { login } = await import('../src/api/client.ts');

    await expect(login('khach@example.com', 'password-test')).rejects.toMatchObject({
      status: 409,
      code: 'CRM_CASE_OWNER_UNCHANGED',
      message:
        'Yêu cầu hỗ trợ đã được giao cho người này. Hãy chọn người phụ trách khác nếu muốn đổi.',
    });
  });

  it('does not send the screen history line with a fixed date as a CRM case note', async () => {
    values.set(accessTokenKey, 'access-token');
    const branchId = '10000000-0000-4000-8000-000000000001';
    const caseId = '10000000-0000-4000-8000-000000000002';
    const apiCase = {
      id: caseId,
      caseCode: 'CASE-1',
      customerUserId: '10000000-0000-4000-8000-000000000003',
      branchId,
      subject: 'Hỏi lịch thử đồ',
      priority: 'NORMAL',
      status: 'IN_PROGRESS',
      dueAt: '2026-11-19T03:00:00.000Z',
    };
    globalThis.fetch.mockImplementation(async (url) => {
      const { pathname } = new URL(url);
      if (pathname === '/api/v1/public/branches')
        return success({ items: [{ id: branchId, name: 'Quận 1' }] });
      if (pathname === '/api/v1/crm/cases') return success({ items: [apiCase] });
      if (pathname.endsWith('/status')) return success({ ...apiCase, status: 'RESOLVED' });
      return success(apiCase);
    });
    const { listCrmCases, saveCrmCase } = await import('../src/api/client.ts');
    const [current] = await listCrmCases('Quận 1');
    expect(new Date(current.dueAt).toISOString()).toBe(apiCase.dueAt);

    await saveCrmCase({
      ...current,
      status: 'RESOLVED',
      history: ['03/10 · Cập nhật RESOLVED', ...current.history],
    });

    const statusCall = globalThis.fetch.mock.calls.find(([url]) => url.endsWith('/status'));
    expect(JSON.parse(statusCall[1].body)).toEqual({ status: 'RESOLVED' });
    const casePatch = globalThis.fetch.mock.calls.find(
      ([url, init]) => url.endsWith(`/crm/cases/${caseId}`) && init?.method === 'PATCH',
    );
    expect(JSON.parse(casePatch[1].body).dueAt).toBe(apiCase.dueAt);
    for (const [, init] of globalThis.fetch.mock.calls)
      expect(String(init?.body ?? '')).not.toContain('03/10');
  });

  it('handles a non-JSON server error without exposing its body', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      new Response('<html>secret stack trace</html>', { status: 502 }),
    );
    const { login } = await import('../src/api/client.ts');

    await expect(login('khach@example.com', 'password-test')).rejects.toMatchObject({
      status: 502,
      code: 'API_REQUEST_FAILED',
      message: 'Máy chủ đang gặp sự cố. Thử lại sau ít phút.',
    });
  });

  it('refreshes an expired session once and retries the original request', async () => {
    globalThis.fetch
      .mockResolvedValueOnce(error(401, 'SESSION_EXPIRED', 'Phiên hết hạn'))
      .mockResolvedValueOnce(success({ accessToken: 'access-refreshed' }))
      .mockResolvedValueOnce(
        success({
          id: 'user-1',
          displayName: 'Khách thử nghiệm',
          email: 'khach@example.com',
          roles: [],
        }),
      );

    const { currentUser } = await import('../src/api/client.ts');
    const user = await currentUser();

    expect(user.id).toBe('user-1');
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(globalThis.fetch.mock.calls[1][0]).toBe('https://api.example.test/api/v1/auth/refresh');
    expect(new Headers(globalThis.fetch.mock.calls[2][1].headers).get('Authorization')).toBe(
      'Bearer access-refreshed',
    );
    expect(values.get(accessTokenKey)).toBe('access-refreshed');
  });

  it('clears an old access token before restoring the Google callback session', async () => {
    values.set(accessTokenKey, 'stale-account-token');
    globalThis.fetch
      .mockResolvedValueOnce(error(401, 'SESSION_EXPIRED', 'Phiên hết hạn'))
      .mockResolvedValueOnce(success({ accessToken: 'google-account-token' }))
      .mockResolvedValueOnce(
        success({
          id: 'google-user',
          displayName: 'Admin Studio',
          email: 'adminstudio@gmail.com',
          roles: [{ actorGroup: 'ADMIN' }],
        }),
      );

    const { clearAccessToken, currentUser } = await import('../src/api/client.ts');
    clearAccessToken();
    const user = await currentUser();

    expect(user.id).toBe('google-user');
    expect(values.get(accessTokenKey)).toBe('google-account-token');
    expect(new Headers(globalThis.fetch.mock.calls[0][1].headers).get('Authorization')).toBeNull();
    expect(globalThis.fetch.mock.calls[1][0]).toBe('https://api.example.test/api/v1/auth/refresh');
  });

  it('does not loop refresh requests when the retried request remains unauthorized', async () => {
    globalThis.fetch
      .mockResolvedValueOnce(error(401, 'SESSION_EXPIRED', 'Phiên hết hạn'))
      .mockResolvedValueOnce(success({ accessToken: 'access-refreshed' }))
      .mockResolvedValueOnce(error(401, 'NO_ACCESS', 'Không có quyền'));

    const { currentUser } = await import('../src/api/client.ts');

    await expect(currentUser()).rejects.toMatchObject({ status: 401, code: 'NO_ACCESS' });
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
  });

  it('does not POST completion unless the latest server snapshot explicitly allows it', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-TEST-01',
      status: 'RETURN_INSPECTION',
      version: 4,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      inspectionStatus: 'PASSED',
      depositDeductionVnd: '0',
      otherFeeVnd: '0',
      items: [],
      payments: [],
    };
    const snapshot = {
      orderId: 'order-1',
      status: 'RETURN_INSPECTION',
      rental: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
      deposit: {
        dueVnd: '0',
        paidVnd: '0',
        deductionVnd: '0',
        refundedVnd: '0',
        refundRemainingVnd: '0',
      },
      extra: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
      outstandingVnd: '0',
      canPickup: true,
      canComplete: false,
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [{ ...order, items: [] }],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success(order))
      .mockResolvedValueOnce(success(snapshot));
    const { ApiClientError, completeOrderSettlement, listOrders } =
      await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });

    await expect(completeOrderSettlement('RT-TEST-01')).rejects.toMatchObject({
      name: ApiClientError.name,
      status: 409,
      code: 'SETTLEMENT_NOT_READY',
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(globalThis.fetch.mock.calls[2][0]).toBe(
      'https://api.example.test/api/v1/payments/orders/order-1/summary',
    );
  });

  it('fetches current order and snapshot, then sends the exact prepared values only when eligible', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-TEST-02',
      status: 'RETURN_INSPECTION',
      version: 7,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      inspectionStatus: 'HAS_DAMAGE',
      depositDeductionVnd: '9007199254740993',
      otherFeeVnd: '12',
      settlementNote: 'Đã đối chiếu',
      items: [],
      payments: [],
    };
    const snapshot = {
      orderId: 'order-1',
      status: 'RETURN_INSPECTION',
      rental: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
      deposit: {
        dueVnd: '0',
        paidVnd: '0',
        deductionVnd: '9007199254740993',
        refundedVnd: '0',
        refundRemainingVnd: '0',
      },
      extra: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
      outstandingVnd: '0',
      canPickup: true,
      canComplete: true,
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [{ ...order, items: [] }],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success(order))
      .mockResolvedValueOnce(success(snapshot))
      .mockResolvedValueOnce(success({ ...order, status: 'COMPLETED', version: 8 }));
    const { completeOrderSettlement, listOrders } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    await completeOrderSettlement('RT-TEST-02');

    expect(globalThis.fetch).toHaveBeenCalledTimes(4);
    expect(globalThis.fetch.mock.calls[1][0]).toBe(
      'https://api.example.test/api/v1/rentals/orders/order-1',
    );
    expect(globalThis.fetch.mock.calls[2][0]).toBe(
      'https://api.example.test/api/v1/payments/orders/order-1/summary',
    );
    expect(globalThis.fetch.mock.calls[3][0]).toBe(
      'https://api.example.test/api/v1/rentals/orders/order-1/complete',
    );
    expect(JSON.parse(globalThis.fetch.mock.calls[3][1].body)).toEqual({
      expectedVersion: 7,
      depositDeductionVnd: '9007199254740993',
      otherFeeVnd: '12',
      settlementNote: 'Đã đối chiếu',
    });
  });

  it('posts a complete assessment with each order item and accessory row exactly once', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-TEST-04',
      status: 'RETURN_INSPECTION',
      version: 5,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [],
      payments: [],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [order],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success({ ...order, version: 6 }));
    const { assessOrderReturn, listOrders } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    await assessOrderReturn('RT-TEST-04', 5, [
      {
        orderItemId: 'item-1',
        damageFeeVnd: '1200',
        missingFeeVnd: '0',
        accessories: [
          { accessoryId: 'rental-accessory-row-1', damageFeeVnd: '0', missingFeeVnd: '250' },
        ],
      },
    ]);

    expect(globalThis.fetch.mock.calls[1][0]).toBe(
      'https://api.example.test/api/v1/rentals/orders/order-1/assessment',
    );
    expect(JSON.parse(globalThis.fetch.mock.calls[1][1].body)).toEqual({
      expectedVersion: 5,
      items: [
        {
          orderItemId: 'item-1',
          damageFeeVnd: '1200',
          missingFeeVnd: '0',
          accessories: [
            { accessoryId: 'rental-accessory-row-1', damageFeeVnd: '0', missingFeeVnd: '250' },
          ],
        },
      ],
    });
  });

  it('retains accessory return condition from order detail and maps it to a readable label', async () => {
    const listedOrder = {
      id: 'order-1',
      orderCode: 'RT-TEST-06',
      status: 'RETURN_INSPECTION',
      version: 3,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [],
      payments: [],
    };
    const detail = {
      ...listedOrder,
      inspectionStatus: 'PENDING_ASSESSMENT',
      items: [
        {
          id: 'order-item-1',
          accessories: [
            {
              id: 'accessory-row-1',
              accessoryName: 'Khăn choàng',
              quantityOut: 2,
              quantityReturned: 1,
              conditionIn: 'FAIR',
              damageFeeVnd: '0',
              missingFeeVnd: '0',
            },
          ],
        },
      ],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [listedOrder],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success(detail));
    const { getReturnSettlementOrder, listOrders } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    const loaded = await getReturnSettlementOrder('RT-TEST-06');
    const { returnConditionLabel } = await import('../src/components/support.ts');

    expect(loaded.items[0].accessories[0]).toMatchObject({
      id: 'accessory-row-1',
      quantityReturned: 1,
      quantityOut: 2,
      conditionIn: 'FAIR',
    });
    expect(returnConditionLabel(loaded.items[0].accessories[0].conditionIn)).toBe('Trầy xước nhẹ');
    expect(returnConditionLabel(null)).toBe('Chưa ghi nhận');
  });

  it('reads refund rows with GET only', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-TEST-05',
      status: 'RETURN_INSPECTION',
      version: 3,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [],
      payments: [],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [order],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        success([
          {
            id: 'refund-1',
            paymentId: 'payment-1',
            amountVnd: '5000',
            status: 'PROCESSING',
          },
        ]),
      );
    const { listOrderRefunds, listOrders } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    await expect(listOrderRefunds('RT-TEST-05')).resolves.toMatchObject([
      { id: 'refund-1', amountVnd: '5000', status: 'PROCESSING' },
    ]);

    expect(globalThis.fetch.mock.calls[1][0]).toBe(
      'https://api.example.test/api/v1/payments/orders/order-1/refunds',
    );
    expect(globalThis.fetch.mock.calls[1][1].method).toBeUndefined();
  });

  it('reuses the refund creation key on retry and sends the transfer reference when confirming', async () => {
    const refund = { id: 'refund-1', status: 'REQUESTED' };
    globalThis.fetch
      .mockResolvedValueOnce(success(refund))
      .mockResolvedValueOnce(success(refund))
      .mockResolvedValueOnce(success({ ...refund, status: 'COMPLETED' }));
    const { createDepositRefund, completeDepositRefund } = await import('../src/api/client.ts');

    const confirmation = { method: 'BANK_TRANSFER', transactionReference: 'TRANSFER-1' };
    await createDepositRefund('payment-1', 2000000, confirmation);
    await createDepositRefund('payment-1', 2000000, confirmation);
    await expect(completeDepositRefund('refund-1', confirmation)).resolves.toMatchObject({
      status: 'COMPLETED',
    });

    const [[createUrl, first], [, retry], [completeUrl, completion]] = globalThis.fetch.mock.calls;
    expect(createUrl).toBe('https://api.example.test/api/v1/payments/payment-1/refunds');
    expect(first.method).toBe('POST');
    expect(JSON.parse(first.body)).toMatchObject({
      amountVnd: '2000000',
      idempotencyKey: expect.any(String),
    });
    expect(retry.body).toBe(first.body);
    expect(completeUrl).toBe('https://api.example.test/api/v1/payments/refunds/refund-1/complete');
    expect(completion.method).toBe('POST');
    expect(JSON.parse(completion.body)).toEqual(confirmation);
  });

  it('confirms a cash refund without a transfer reference', async () => {
    globalThis.fetch.mockResolvedValueOnce(
      success({ id: 'refund-1', method: 'CASH', status: 'COMPLETED' }),
    );
    const { completeDepositRefund } = await import('../src/api/client.ts');

    await expect(completeDepositRefund('refund-1', { method: 'CASH' })).resolves.toMatchObject({
      method: 'CASH',
      status: 'COMPLETED',
    });
    expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body)).toEqual({ method: 'CASH' });
  });

  it('preserves large string amounts when preparing settlement instead of rounding them in the browser', async () => {
    const order = {
      id: 'order-1',
      orderCode: 'RT-TEST-03',
      status: 'RETURN_INSPECTION',
      version: 2,
      plannedStartAt: '2026-10-14T03:00:00.000Z',
      plannedDueAt: '2026-10-15T03:00:00.000Z',
      pickupBranch: { id: 'branch-1', name: 'Chi nhánh Quận 1' },
      items: [],
      payments: [],
    };
    globalThis.fetch
      .mockResolvedValueOnce(
        success({
          items: [order],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
      )
      .mockResolvedValueOnce(success({ ...order, version: 3 }));
    const { listOrders, prepareOrderSettlement } = await import('../src/api/client.ts');
    await listOrders({ loadPendingAvailability: false });
    await prepareOrderSettlement(
      'RT-TEST-03',
      2,
      '9007199254740993',
      '1200',
      'Theo policy đã duyệt',
    );

    expect(JSON.parse(globalThis.fetch.mock.calls[1][1].body)).toEqual({
      expectedVersion: 2,
      depositDeductionVnd: '9007199254740993',
      otherFeeVnd: '1200',
      settlementNote: 'Theo policy đã duyệt',
    });
  });

  it('clears the local session even when logout cannot reach the API', async () => {
    values.set(accessTokenKey, 'access-before-logout');
    globalThis.fetch.mockRejectedValueOnce(new Error('network down'));
    const { hasAccessToken, logout } = await import('../src/api/client.ts');

    expect(hasAccessToken()).toBe(true);
    await expect(logout()).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
    });
    expect(hasAccessToken()).toBe(false);
    expect(values.has(accessTokenKey)).toBe(false);
  });

  it('shows the rental before discount so a voucher is not subtracted twice on screen', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const api = stubQuoteApi();
    api.quote = () =>
      success({
        quoteExpiresAt: '2026-11-13T15:38:00.000Z',
        policy: { versionCode: 'POLICY-2026-BUFFER-01', billingDayMode: 'ROLLING_24_HOURS' },
        period: { billableDays: 2 },
        items: [
          {
            variantId: 'variant-pearl-l',
            dailyRentalPriceVnd: '450000',
            depositAmountVnd: '1250000',
            rentalAmountVnd: '900000',
            availableUnits: 2,
          },
        ],
        promotion: { id: 'promo-1', code: 'WELCOME10', discountVnd: '90000' },
        subtotalVnd: '900000',
        discountVnd: '90000',
        rentalAmountVnd: '810000',
        depositVnd: '1250000',
        totalDueVnd: '2060000',
        available: true,
      });
    const { getQuote, listCatalog } = await import('../src/api/client.ts');
    await listCatalog();

    const quote = await getQuote(quoteDraft, { promotionCode: 'welcome10' });

    expect(quote.rental).toBe(900000);
    expect(quote.discount).toBe(90000);
    expect(quote.deposit).toBe(1250000);
    expect(quote.amountDueAtPickup).toBe(2060000);
    expect(quote.rental - quote.discount + quote.deposit).toBe(quote.amountDueAtPickup);
  });

  it('lets a guest see a server estimate without attaching customer identity', async () => {
    const api = stubQuoteApi();
    api.quote = () =>
      success({
        quoteExpiresAt: '2099-11-13T15:38:00.000Z',
        policy: { versionCode: 'POLICY-2026-BUFFER-01', billingDayMode: 'ROLLING_24_HOURS' },
        period: { billableDays: 2 },
        items: [
          {
            variantId: 'variant-pearl-l',
            dailyRentalPriceVnd: '450000',
            depositAmountVnd: '1250000',
            rentalAmountVnd: '900000',
            availableUnits: 2,
          },
        ],
        promotion: null,
        subtotalVnd: '900000',
        discountVnd: '0',
        rentalAmountVnd: '900000',
        depositVnd: '1250000',
        totalDueVnd: '2150000',
        available: true,
      });
    const { getQuote, listCatalog, createOrder } = await import('../src/api/client.ts');
    await listCatalog();
    const quote = await getQuote(quoteDraft, { publicEstimate: true });
    expect(quote.amountDueAtPickup).toBe(2150000);
    const request = globalThis.fetch.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/public/rental-estimate'),
    );
    expect(request).toBeDefined();
    const body = JSON.parse(request[1].body);
    expect(body).not.toHaveProperty('customerUserId');
    expect(body).not.toHaveProperty('promotionCode');
    expect(
      globalThis.fetch.mock.calls.some(([url]) => String(url).includes('/api/v1/auth/me')),
    ).toBe(false);
    await expect(createOrder(quoteDraft, quote)).rejects.toMatchObject({
      code: 'API_CONTEXT_MISSING',
    });
  });

  it('sends the chosen contact with this rental order', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const api = stubQuoteApi();
    api.quote = () =>
      success({
        quoteExpiresAt: '2099-11-13T15:38:00.000Z',
        policy: {
          id: '10000000-0000-4000-8000-000000000006',
          versionCode: 'POLICY-1',
          billingDayMode: 'ROLLING_24_HOURS',
        },
        period: { billableDays: 2 },
        items: [
          {
            variantId: 'variant-pearl-l',
            dailyRentalPriceVnd: '450000',
            depositAmountVnd: '1250000',
            rentalAmountVnd: '900000',
            availableUnits: 1,
          },
        ],
        promotion: null,
        subtotalVnd: '900000',
        discountVnd: '0',
        rentalAmountVnd: '900000',
        depositVnd: '1250000',
        totalDueVnd: '2150000',
        available: true,
      });
    api.order = () => error(409, 'QUOTE_CHANGED', 'Rental quote changed before order creation');
    const { getQuote, listCatalog, createOrder } = await import('../src/api/client.ts');
    await listCatalog();
    const quote = await getQuote(quoteDraft);
    const draft = { ...quoteDraft, name: 'Người nhận', phone: '0909 998 877' };
    await expect(createOrder(draft, quote)).rejects.toMatchObject({
      code: 'QUOTE_CHANGED',
      message: 'Báo giá đã đổi trước khi tạo yêu cầu. Hãy xem lại giá mới rồi gửi lại.',
    });
    api.order = () => success({ id: 'order-id', orderCode: 'ORD-CONTACT-1', items: [] });
    await expect(createOrder(draft, quote)).resolves.toBe('ORD-CONTACT-1');
    const request = globalThis.fetch.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/rentals/orders'),
    );
    expect(JSON.parse(request[1].body)).toMatchObject({
      contactName: 'Người nhận',
      contactPhone: '0909 998 877',
      expectedQuote: {
        policyVersionId: '10000000-0000-4000-8000-000000000006',
        subtotalVnd: 900000,
        depositVnd: 1250000,
        totalDueVnd: 2150000,
        items: [
          { variantId: 'variant-pearl-l', dailyRentalPriceVnd: 450000, depositAmountVnd: 1250000 },
        ],
      },
    });
  });

  it('recovers an order from its request id after an uncertain response without posting twice', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const api = stubQuoteApi();
    api.quote = () =>
      success({
        quoteExpiresAt: '2099-11-13T15:38:00.000Z',
        policy: { id: '10000000-0000-4000-8000-000000000006', versionCode: 'P1' },
        period: { billableDays: 2 },
        items: [
          {
            variantId: 'variant-pearl-l',
            dailyRentalPriceVnd: '450000',
            depositAmountVnd: '1250000',
            rentalAmountVnd: '900000',
            availableUnits: 1,
          },
        ],
        subtotalVnd: '900000',
        discountVnd: '0',
        depositVnd: '1250000',
        totalDueVnd: '2150000',
        available: true,
      });
    const created = {
      id: 'order-1',
      orderCode: 'ORD-RETRIED',
      plannedStartAt: '2026-11-20T03:00:00.000Z',
      plannedDueAt: '2026-11-22T03:00:00.000Z',
      pickupBranch: { name: 'Costume Studio Quận 3' },
      items: [{ id: 'item-1' }],
    };
    api.order = () => error(500, 'INTERNAL_ERROR', 'Response lost after creation');
    api.orderLookup = () => success(created);
    const { getQuote, listCatalog, createOrder, hasPendingRentalOrder, recoverPendingRentalOrder } =
      await import('../src/api/client.ts');
    await listCatalog();
    const quote = await getQuote(quoteDraft);
    await expect(createOrder(quoteDraft, quote)).rejects.toMatchObject({ status: 500 });
    expect(hasPendingRentalOrder()).toBe(true);
    await expect(recoverPendingRentalOrder()).resolves.toMatchObject({
      code: 'ORD-RETRIED',
      branch: 'Costume Studio Quận 3',
      quantity: 1,
    });
    expect(hasPendingRentalOrder()).toBe(false);
    const posts = globalThis.fetch.mock.calls.filter(
      ([url, init]) => String(url).endsWith('/api/v1/rentals/orders') && init?.method === 'POST',
    );
    expect(posts).toHaveLength(1);
  });

  it('retries the exact original body when the first POST never reached the API', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const api = stubQuoteApi();
    api.quote = () =>
      success({
        quoteExpiresAt: '2099-11-13T15:38:00.000Z',
        policy: { id: '10000000-0000-4000-8000-000000000006', versionCode: 'P1' },
        period: { billableDays: 2 },
        items: [
          {
            variantId: 'variant-pearl-l',
            dailyRentalPriceVnd: '450000',
            depositAmountVnd: '1250000',
            rentalAmountVnd: '900000',
            availableUnits: 1,
          },
        ],
        subtotalVnd: '900000',
        discountVnd: '0',
        depositVnd: '1250000',
        totalDueVnd: '2150000',
        available: true,
      });
    let posts = 0;
    api.order = () => {
      posts += 1;
      if (posts === 1) throw new Error('network disconnected');
      return success({
        id: 'order-2',
        orderCode: 'ORD-ONCE',
        plannedStartAt: '2026-11-20T03:00:00.000Z',
        plannedDueAt: '2026-11-22T03:00:00.000Z',
        items: [],
      });
    };
    const { getQuote, listCatalog, createOrder, recoverPendingRentalOrder } =
      await import('../src/api/client.ts');
    await listCatalog();
    const quote = await getQuote(quoteDraft);
    await expect(createOrder(quoteDraft, quote)).rejects.toMatchObject({ status: 0 });
    await expect(recoverPendingRentalOrder()).resolves.toMatchObject({ code: 'ORD-ONCE' });
    const requestBodies = globalThis.fetch.mock.calls
      .filter(
        ([url, init]) => String(url).endsWith('/api/v1/rentals/orders') && init?.method === 'POST',
      )
      .map(([, init]) => init.body);
    expect(requestBodies).toHaveLength(2);
    expect(requestBodies[1]).toBe(requestBodies[0]);
    expect(JSON.parse(requestBodies[0]).clientRequestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('tells the customer why a promotion code was rejected', async () => {
    values.set(accessTokenKey, 'studio-access-token');
    const api = stubQuoteApi();
    const { getQuote, listCatalog } = await import('../src/api/client.ts');
    await listCatalog();
    const cases = [
      [{ reason: 'NOT_STARTED', startAt: '2026-11-24T17:00:00.000Z' }, 'Mã áp dụng từ 25/11/2026.'],
      [{ reason: 'INACTIVE' }, 'Mã đã ngừng áp dụng.'],
      [{ reason: 'EXPIRED' }, 'Mã đã hết hạn.'],
      [{ reason: 'NOT_FOUND' }, 'Không tìm thấy mã ưu đãi này.'],
      [
        { reason: 'BELOW_MINIMUM', minOrderAmountVnd: '600000' },
        'Đơn cần tối thiểu 600.000 đ tiền thuê để dùng mã này.',
      ],
      [
        undefined,
        'Mã ưu đãi không hợp lệ, chưa đến hạn, đã hết hạn hoặc đơn chưa đạt mức tối thiểu.',
      ],
    ];

    for (const [details, message] of cases) {
      api.quote = () => error(409, 'PROMOTION_INVALID', 'Promotion is invalid', details);
      await expect(getQuote(quoteDraft, { promotionCode: 'TESTT1V' })).rejects.toMatchObject({
        status: 409,
        code: 'PROMOTION_INVALID',
        message,
      });
    }
  });
});

it('sends the cart with branch ids and exact times, and reads it back unchanged', async () => {
  values.set(accessTokenKey, 'access-token');
  const schedule = {
    branch: 'Chi nhánh Quận 1',
    pickup: '2099-01-02T10:00',
    returnAt: '2099-01-04T18:30',
  };
  const line = {
    variantId: 'variant-1',
    costumeId: 'model-1',
    variant: 'LINA-M',
    quantity: 2,
    name: 'Lina',
    label: 'M / Đỏ',
    active: true,
  };
  globalThis.fetch.mockImplementation((url, init) => {
    if (url.includes('/public/branches'))
      return Promise.resolve(success({ items: [{ id: 'branch-1', name: schedule.branch }] }));
    const body = JSON.parse(init.body);
    return Promise.resolve(
      success({
        version: body.expectedVersion + 1,
        pickupBranchName: schedule.branch,
        ...body.schedule,
        items: [
          {
            ...body.items[0],
            variantCode: 'LINA-M',
            modelId: 'model-1',
            modelName: 'Lina',
            sizeCode: 'M',
            colorCode: 'RED',
            active: true,
          },
        ],
      }),
    );
  });
  const { cartApi } = await import('../src/api/client.ts');
  const saved = await cartApi.replace({ version: 4, schedule, lines: [line] });
  const [url, init] = globalThis.fetch.mock.calls.at(-1);
  expect(url).toBe('https://api.example.test/api/v1/cart');
  expect(init.method).toBe('PUT');
  expect(init.keepalive).toBe(true);
  expect(JSON.parse(init.body)).toEqual({
    expectedVersion: 4,
    schedule: {
      pickupBranchId: 'branch-1',
      plannedStartAt: new Date(schedule.pickup).toISOString(),
      plannedDueAt: new Date(schedule.returnAt).toISOString(),
    },
    items: [{ variantId: 'variant-1', quantity: 2 }],
  });
  expect(saved).toMatchObject({ version: 5, schedule, lines: [{ costumeId: 'model-1' }] });
});
