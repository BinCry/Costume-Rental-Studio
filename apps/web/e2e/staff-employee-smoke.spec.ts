import { expect, test, type Page, type Route } from '@playwright/test';

const branchId = 'e2e-branch-q1';
const variantId = 'e2e-variant-m-red';
const branchName = 'Costume Studio Quận 1';

const staffIdentity = {
  id: 'e2e-staff-user',
  displayName: 'Nhân viên thử nghiệm',
  email: 'staff@example.test',
  roles: [
    {
      roleCode: 'SALES_STAFF',
      name: 'Nhân viên bán hàng',
      actorGroup: 'STAFF',
      branchId,
      permissions: [
        { code: 'rentals.read.branch', scope: 'BRANCH' },
        { code: 'rentals.manage.branch', scope: 'BRANCH' },
        { code: 'inventory.read.branch', scope: 'BRANCH' },
        { code: 'crm.read.branch', scope: 'BRANCH' },
        { code: 'reports.read.branch', scope: 'BRANCH' },
        { code: 'catalog.read.all', scope: 'ALL' },
      ],
    },
  ],
};

async function fulfillJson(route: Route, data: unknown) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data }),
  });
}

async function mockStaffSession(page: Page) {
  await page.route('**/api/v1/auth/refresh', (route) =>
    fulfillJson(route, { accessToken: 'e2e-staff-session' }),
  );
  await page.route('**/api/v1/auth/me', (route) => fulfillJson(route, staffIdentity));
  await page.route('**/api/v1/public/branches**', (route) =>
    fulfillJson(route, {
      items: [{ id: branchId, name: branchName, branchCode: 'Q1', status: 'ACTIVE' }],
    }),
  );
}

test('counter quote uses a real catalog variant and checks availability without creating an order', async ({
  page,
}) => {
  await mockStaffSession(page);
  await page.route('**/api/v1/customers**', (route) =>
    fulfillJson(route, {
      items: [
        {
          userId: 'e2e-customer-user',
          customerCode: 'KH-001',
          displayName: 'Khách thử nghiệm',
          phone: '0900000000',
          email: 'customer@example.test',
          preferredBranchId: branchId,
        },
      ],
    }),
  );
  await page.route('**/api/v1/public/catalog/variants**', (route) =>
    fulfillJson(route, {
      items: [
        {
          id: variantId,
          modelId: 'e2e-model-ao-dai',
          variantCode: 'AD-LOTUS-M-RED',
          sizeCode: 'M',
          colorCode: 'RED',
          dailyRentalPriceVnd: 120000,
          depositAmountVnd: 250000,
          model: {
            id: 'e2e-model-ao-dai',
            name: 'Áo dài Sen Việt',
            category: { name: 'Áo dài' },
          },
        },
      ],
    }),
  );

  let quotedVariantId: string | undefined;
  let availabilityVariantId: string | null = null;
  let quoteRequestCount = 0;
  await page.route('**/api/v1/rentals/quotes', async (route) => {
    const payload = JSON.parse(route.request().postData() ?? '{}') as {
      items?: { variantId?: string }[];
    };
    quotedVariantId = payload.items?.[0]?.variantId;
    quoteRequestCount += 1;
    await fulfillJson(route, {
      quoteExpiresAt: new Date(
        Date.now() + (quoteRequestCount === 1 ? -60_000 : 60 * 60_000),
      ).toISOString(),
      policy: { versionCode: 'E2E', billingDayMode: 'ROLLING_24_HOURS' },
      period: {
        billableDays: 2,
        plannedStartAt: '2026-11-04T09:00:00.000Z',
        plannedDueAt: '2026-11-06T09:00:00.000Z',
      },
      items: [
        {
          variantId,
          dailyRentalPriceVnd: 120000,
          depositAmountVnd: 250000,
          rentalAmountVnd: 240000,
          availableUnits: 1,
        },
      ],
      subtotalVnd: 240000,
      discountVnd: 0,
      rentalAmountVnd: 240000,
      depositVnd: 250000,
      totalDueVnd: 490000,
      available: true,
    });
  });
  await page.route('**/api/v1/rentals/availability**', async (route) => {
    availabilityVariantId = new URL(route.request().url()).searchParams.get('variantId');
    await fulfillJson(route, {
      available: true,
      units: [{ id: 'e2e-unit', unitCode: 'E2E-UNIT-01', conditionGrade: 'GOOD' }],
    });
  });

  await page.goto('/van-hanh/tao-don');
  await expect(page.getByRole('heading', { name: 'Tạo đơn thuê tại quầy' })).toBeVisible();
  await page.getByLabel('Mẫu trang phục').selectOption({ label: 'Áo dài Sen Việt' });
  await expect(page.getByLabel('Size / màu')).toHaveValue('');
  await page.getByLabel('Size / màu').selectOption(variantId);
  await page.getByRole('button', { name: 'Xem báo giá' }).click();

  const quotePanel = page.getByRole('region', { name: 'Báo giá và xác nhận đơn tại quầy' });
  await expect(quotePanel).toContainText('Báo giá đã hết hạn');
  await expect(quotePanel.getByRole('button', { name: 'Xem báo giá mới' })).toBeVisible();
  await expect(quotePanel).toContainText('E2E-UNIT-01');
  expect(quotedVariantId).toBe(variantId);
  expect(availabilityVariantId).toBe(variantId);
  await expect(page.getByRole('button', { name: 'Chỉ tạo yêu cầu chờ' })).toBeDisabled();
  await quotePanel.getByRole('button', { name: 'Xem báo giá mới' }).click();
  await expect(quotePanel).not.toContainText('Báo giá đã hết hạn');
  await expect(page.getByRole('button', { name: 'Chỉ tạo yêu cầu chờ' })).toBeEnabled();
  expect(quoteRequestCount).toBe(2);
});

test('counter confirm creates the request and assigns the selected unit', async ({ page }) => {
  await mockStaffSession(page);
  await page.route('**/api/v1/customers**', (route) =>
    fulfillJson(route, {
      items: [
        {
          userId: 'e2e-customer-user',
          customerCode: 'KH-001',
          displayName: 'Khách thử nghiệm',
          phone: '0900000000',
          email: 'customer@example.test',
          preferredBranchId: branchId,
        },
      ],
    }),
  );
  await page.route('**/api/v1/public/catalog/variants**', (route) =>
    fulfillJson(route, {
      items: [
        {
          id: variantId,
          modelId: 'e2e-model-ao-dai',
          variantCode: 'AD-LOTUS-M-RED',
          sizeCode: 'M',
          colorCode: 'RED',
          dailyRentalPriceVnd: 120000,
          depositAmountVnd: 250000,
          model: {
            id: 'e2e-model-ao-dai',
            name: 'Áo dài Sen Việt',
            category: { name: 'Áo dài' },
          },
        },
      ],
    }),
  );
  await page.route('**/api/v1/rentals/quotes', (route) =>
    fulfillJson(route, {
      quoteExpiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      policy: { versionCode: 'E2E', id: 'policy-e2e', billingDayMode: 'ROLLING_24_HOURS' },
      period: {
        billableDays: 2,
        plannedStartAt: '2026-12-01T09:00:00.000Z',
        plannedDueAt: '2026-12-03T09:00:00.000Z',
      },
      items: [
        {
          variantId,
          dailyRentalPriceVnd: 120000,
          depositAmountVnd: 250000,
          rentalAmountVnd: 240000,
          availableUnits: 1,
        },
      ],
      subtotalVnd: 240000,
      discountVnd: 0,
      rentalAmountVnd: 240000,
      depositVnd: 250000,
      totalDueVnd: 490000,
      available: true,
    }),
  );
  await page.route('**/api/v1/rentals/availability**', (route) =>
    fulfillJson(route, {
      available: true,
      units: [{ id: 'e2e-unit-id', unitCode: 'E2E-UNIT-01', conditionGrade: 'GOOD' }],
    }),
  );

  let createdOrderRequest: Record<string, unknown> | undefined;
  let confirmationRequest: Record<string, unknown> | undefined;
  await page.route(/\/api\/v1\/rentals\/orders(?:\?.*)?$/, async (route) => {
    if (route.request().method() === 'POST') {
      createdOrderRequest = JSON.parse(route.request().postData() ?? '{}') as Record<
        string,
        unknown
      >;
      await fulfillJson(route, {
        id: 'e2e-order-id',
        orderCode: 'ORD-E2E-01',
        status: 'PENDING_CONFIRMATION',
        version: 1,
        plannedStartAt: '2026-12-01T09:00:00.000Z',
        plannedDueAt: '2026-12-03T09:00:00.000Z',
        pickupBranch: { id: branchId, name: branchName },
        items: [{ id: 'e2e-order-item', variantId }],
      });
    } else {
      await fulfillJson(route, { items: [] });
    }
  });
  await page.route('**/api/v1/rentals/orders/e2e-order-id/confirm', async (route) => {
    confirmationRequest = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
    await fulfillJson(route, {
      id: 'e2e-order-id',
      orderCode: 'ORD-E2E-01',
      status: 'CONFIRMED',
      version: 2,
      items: [
        { id: 'e2e-order-item', variantId, unit: { id: 'e2e-unit-id', unitCode: 'E2E-UNIT-01' } },
      ],
    });
  });

  await page.goto('/van-hanh/tao-don');
  await page.getByLabel('Mẫu trang phục').selectOption({ label: 'Áo dài Sen Việt' });
  await expect(page.getByLabel('Size / màu')).toHaveValue('');
  await page.getByLabel('Size / màu').selectOption(variantId);
  await page.getByRole('button', { name: 'Xem báo giá' }).click();
  const unitPicker = page.getByLabel(/Chọn mã bộ 1/);
  await expect(unitPicker).toBeVisible();
  await unitPicker.selectOption('E2E-UNIT-01');
  await page.getByRole('button', { name: 'Tạo và xác nhận · E2E-UNIT-01' }).click();

  // A finished counter order opens in the order list instead of staying on the form.
  await expect(page).toHaveURL(/\/van-hanh\/don-thue/);
  expect(new URL(page.url()).href).toContain('ORD-E2E-01');
  expect(createdOrderRequest).toMatchObject({ customerUserId: 'e2e-customer-user' });
  expect(confirmationRequest).toMatchObject({
    expectedVersion: 1,
    allocations: [{ orderItemId: 'e2e-order-item', unitId: 'e2e-unit-id' }],
  });
});

test('inventory shows readable unit cards without page overflow at 320px', async ({ page }) => {
  await mockStaffSession(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.route('**/api/v1/inventory/units?**', (route) =>
    fulfillJson(route, {
      items: [
        {
          id: 'unit-1',
          unitCode: 'TEST-01',
          operationalStatus: 'READY',
          conditionGrade: 'GOOD',
          currentBranch: { id: branchId, name: branchName },
          variant: { variantCode: 'TEST-M', model: { name: 'Mẫu thử' } },
          orderItems: [{ order: { orderCode: 'ORD-TEST-01' } }],
        },
      ],
    }),
  );
  await page.goto('/van-hanh/kho');
  await expect(page.getByRole('heading', { name: 'Kho theo barcode' })).toBeVisible();
  const card = page.locator('.inventory-unit-card').filter({ hasText: 'TEST-01' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Đang thuê');
  await expect(card).toContainText('ORD-TEST-01');
  await expect(card.getByRole('button', { name: 'Chi tiết bộ TEST-01' })).toBeVisible();
  const pageWidth = await page.evaluate(() =>
    Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  );
  expect(pageWidth).toBeLessThanOrEqual(321);

  const menu = page.getByRole('button', { name: 'Mở menu chức năng' });
  await menu.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Điều hướng khu vận hành' });
  await expect(drawer).toBeVisible();
  await expect
    .poll(() => drawer.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
});

test('staff reports use operations wording and load branch-scoped metrics', async ({
  page,
}, testInfo) => {
  await mockStaffSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/reports/overview**', (route) =>
    fulfillJson(route, {
      from: '2026-10-05T00:00:00.000Z',
      to: '2026-11-04T00:00:00.000Z',
      branchId,
      ordersCreated: 1,
      overdueOrders: 0,
      rentalRevenueVnd: 120000,
      depositsHeldVnd: 250000,
      completedRefundVnd: 0,
    }),
  );
  await page.route('**/api/v1/reports/rentals**', (route) =>
    fulfillJson(route, { totalOrders: 1, overdueOrders: 0 }),
  );
  await page.route('**/api/v1/reports/payments**', (route) =>
    fulfillJson(route, { byStatus: [], byMethod: [] }),
  );
  const revenueGroups: (string | null)[] = [];
  await page.route('**/api/v1/reports/revenue**', (route) => {
    const groupBy = new URL(route.request().url()).searchParams.get('groupBy');
    revenueGroups.push(groupBy);
    // Bộ lọc mặc định là 30 ngày tính đến hôm nay theo giờ Việt Nam.
    const today = new Date(Date.now() + 7 * 3_600_000);
    const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86_400_000);
    const daysAgo = (days: number, base = today) =>
      new Date(base.getTime() - days * 86_400_000).toISOString().slice(0, 10);
    return fulfillJson(route, {
      totalRevenueVnd: 120000,
      periods: [
        [groupBy === 'week' ? daysAgo(21, monday) : daysAgo(20), 2_400_000],
        [groupBy === 'week' ? daysAgo(0, monday) : daysAgo(1), 700_000],
      ].map(([period, rentalVnd]) => ({ period, rentalVnd })),
    });
  });
  await page.route('**/api/v1/reports/inventory**', (route) =>
    fulfillJson(route, { totalUnits: 1, byOperationalStatus: [], byConditionGrade: [] }),
  );

  await page.goto('/van-hanh/bao-cao');
  await expect(page.getByRole('heading', { name: 'Báo cáo vận hành' })).toBeVisible();
  await expect(page.locator('.section-nav-brand')).toBeVisible();
  await expect(page.locator('.app-staff > .site-header')).toBeHidden();
  const sidebarHeight = await page
    .locator('.app-staff > .section-nav')
    .evaluate((element) => element.getBoundingClientRect().height);
  expect(sidebarHeight).toBe(900);

  const sidebar = page.locator('.app-staff > .section-nav');
  const sidebarWidth = () => sidebar.evaluate((element) => element.getBoundingClientRect().width);
  await page.getByRole('button', { name: 'Thu gọn thanh điều hướng' }).click();
  await expect.poll(sidebarWidth).toBe(72);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Báo cáo vận hành' })).toBeVisible();
  await expect.poll(sidebarWidth).toBe(72);
  await expect(sidebar.getByRole('link', { name: 'Báo cáo', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mở rộng thanh điều hướng' }).click();
  await expect.poll(sidebarWidth).toBe(256);

  // Smaller screens keep the sidebar as an icon rail instead of switching to a top bar.
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.app-staff > .site-header')).toBeHidden();
    await expect.poll(sidebarWidth).toBe(72);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
  await page.getByRole('button', { name: 'Mở rộng thanh điều hướng' }).click();
  await expect.poll(sidebarWidth).toBe(256);
  await page.keyboard.press('Escape');
  await expect.poll(sidebarWidth).toBe(72);
  await page.setViewportSize({ width: 1440, height: 900 });
  const reportFilter = page.getByRole('region', { name: 'Bộ lọc báo cáo' });
  await expect(reportFilter).not.toContainText(branchName);
  await reportFilter.getByRole('button', { name: 'Tùy chỉnh' }).click();
  await expect(reportFilter.getByRole('button', { name: 'Áp dụng', exact: true })).toBeVisible();

  // The axis covers every day of the range, and the middle money tick is exact.
  const chart = page.getByRole('group', { name: 'Biểu đồ doanh thu tiền thuê theo ngày' });
  const axisLabels = chart.locator('.report-chart-axis-label');
  await expect(axisLabels.nth(1)).toHaveText('1,25 tr');
  await expect(axisLabels.last()).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
  await expect(chart.locator('.report-chart-bar')).toHaveCount(30);

  // Regrouping reloads only the chart: the page keeps its place instead of flashing a skeleton.
  const weekly = page
    .getByRole('group', { name: 'Gom số liệu theo' })
    .getByRole('button', { name: 'Tuần' });
  await weekly.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await weekly.click();
  await expect(weekly).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => revenueGroups.at(-1)).toBe('week');
  const weekChart = page.getByRole('group', { name: 'Biểu đồ doanh thu tiền thuê theo tuần' });
  await expect(weekChart.locator('.report-chart-axis-label').last()).toHaveText(
    /^\d{2}\/\d{2} – \d{2}\/\d{2}$/,
  );
  expect(await weekChart.locator('.report-chart-bar').count()).toBeGreaterThanOrEqual(5);
  await expect(weekChart.getByRole('img', { name: /^Tuần .* · 0\sđ$/ }).first()).toBeAttached();
  await expect(weekly).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  await testInfo.attach('Doanh thu theo tuần', {
    body: await page.locator('.report-chart-panel').screenshot(),
    contentType: 'image/png',
  });
  await expect(
    page
      .locator('.feature-panel')
      .filter({ has: page.getByRole('heading', { name: 'Lượt thuê' }) }),
  ).toContainText('1');
  await expect(
    page
      .locator('.feature-panel')
      .filter({ has: page.getByRole('heading', { name: 'Doanh thu tiền thuê' }) }),
  ).toContainText('120.000');
  await expect(page.getByRole('heading', { name: 'Báo cáo quản trị' })).toHaveCount(0);

  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải CSV' }).click();
  await csvDownload;
  await expect(page.locator('.report-export-status')).toHaveText(
    'Đã tải báo cáo xuống dưới dạng tệp CSV.',
  );
});

test('warehouse staff open a transfer from its row and have an account page', async ({ page }) => {
  await mockStaffSession(page);
  await page.route('**/api/v1/auth/me', (route) =>
    fulfillJson(route, {
      ...staffIdentity,
      displayName: 'Nhân viên kho',
      roles: [
        {
          ...staffIdentity.roles[0],
          roleCode: 'INVENTORY_STAFF',
          name: 'Nhân viên kho',
          permissions: [
            { code: 'rentals.read.branch', scope: 'BRANCH' },
            { code: 'inventory.read.branch', scope: 'BRANCH' },
            { code: 'transfers.manage.branch', scope: 'BRANCH' },
          ],
        },
      ],
    }),
  );
  await page.route('**/api/v1/inventory/transfers**', (route) =>
    fulfillJson(route, {
      items: [
        {
          id: 'e2e-transfer',
          transferCode: 'DC-E2E-1',
          status: 'IN_TRANSIT',
          version: 1,
          requestNote: 'Phục vụ đơn cuối tuần',
          fromBranch: { id: branchId, name: branchName },
          toBranch: { id: 'e2e-branch-q3', name: 'Costume Studio Quận 3' },
          items: [{ unitId: 'u1', conditionOut: 'GOOD', unit: { unitCode: 'UNIT-006' } }],
        },
      ],
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/van-hanh/dieu-chuyen');
  await expect(page.getByRole('heading', { name: 'Điều chuyển chi nhánh' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Chi tiết' })).toHaveCount(0);
  await page.getByText('Phục vụ đơn cuối tuần').click();
  const detail = page.getByRole('dialog', { name: 'Phiếu điều chuyển DC-E2E-1' });
  await expect(detail).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await page.getByRole('button', { name: 'Chi tiết phiếu DC-E2E-1' }).press('Enter');
  await expect(detail).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'Tài khoản', exact: true }).click();
  await expect(page).toHaveURL('/van-hanh/tai-khoan');
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'Tài khoản' })).toBeVisible();
  await expect(main).toContainText('staff@example.test');
  await expect(page.locator('.section-nav')).toBeVisible();
});

test('a staff account that also rents does not link to the customer order page', async ({
  page,
}) => {
  await mockStaffSession(page);
  await page.route('**/api/v1/auth/me', (route) =>
    fulfillJson(route, {
      ...staffIdentity,
      roles: [
        { roleCode: 'CUSTOMER', name: 'Khách', actorGroup: 'CUSTOMER', permissions: [] },
        ...staffIdentity.roles,
      ],
    }),
  );
  await page.route('**/api/v1/customers/me', (route) =>
    fulfillJson(route, { displayName: staffIdentity.displayName, phone: null }),
  );
  await page.goto('/van-hanh/tai-khoan');
  await expect(page.getByRole('button', { name: 'Chỉnh sửa liên hệ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Đơn của tôi' })).toHaveCount(0);
});
