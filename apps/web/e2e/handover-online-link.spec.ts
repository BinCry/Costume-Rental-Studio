import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('closes an unfinished online link so the counter can collect cash', async ({
  page,
  baseURL,
}, testInfo) => {
  const branch = { id: 'branch-qr', name: 'Studio Quận 1', branchCode: 'HCM-Q1' };
  const orderId = '00000000-0000-4000-8000-000000000041';
  const checkoutId = '00000000-0000-4000-8000-000000000042';
  const orderCode = 'ORD-LINK-TEST';
  const unitCode = 'UNIT-QR-TEST';
  const paymentPath = `/api/v1/payments/orders/${orderId}`;
  const orderPath = `/api/v1/rentals/orders/${orderId}`;
  const uploadUrl = new URL('/test-pickup-upload', baseURL).href;
  const status = 'READY_FOR_PICKUP';
  let linkOpen = true;
  const actions: string[] = [];
  const order = () => ({
    id: orderId,
    orderCode,
    status,
    advanceDepositVnd: '200000',
    version: 7,
    pickupBranch: branch,
    plannedStartAt: new Date(Date.now() - 60_000).toISOString(),
    plannedDueAt: new Date(Date.now() + 3_600_000).toISOString(),
    payments: [{ purpose: 'DEPOSIT', amountVnd: '200000', status: 'SUCCEEDED' }],
    customer: { user: { displayName: 'Khách thử nghiệm' } },
    items: [
      {
        id: 'item-qr',
        unit: { id: 'unit-qr', unitCode, operationalStatus: 'READY' },
        variant: { sizeCode: 'M', colorCode: 'RED', model: { name: 'Áo dài mẫu' } },
        allocationStatus: 'CONFIRMED',
        billableDays: 1,
        unitDailyPriceVnd: '350000',
        unitDepositVnd: '1000000',
        accessories: [],
      },
    ],
  });
  const summary = () => ({
    orderId,
    status,
    rental: {
      dueVnd: '350000',
      paidVnd: '0',
      remainingVnd: '350000',
    },
    deposit: {
      dueVnd: '1000000',
      paidVnd: '200000',
      deductionVnd: '0',
      refundedVnd: '0',
      refundRemainingVnd: '200000',
    },
    extra: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
    outstandingVnd: '350000',
    canPickup: false,
    pendingPickupCollection: linkOpen,
    pickupQrAvailable: true,
    pickupCheckout: null,
    onlineCheckouts: linkOpen
      ? [
          {
            id: checkoutId,
            purpose: 'RENTAL',
            amountVnd: '350000',
            expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
            issue: null,
          },
        ]
      : [],
  });

  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'pickup-qr-test-token');
  });
  await page.route(uploadUrl, (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const fulfill = (data: unknown) => route.fulfill({ json: { success: true, data } });
    if (pathname === '/api/v1/auth/me') {
      return fulfill({
        id: 'staff-qr',
        displayName: 'Nhân viên thử nghiệm',
        roles: [
          {
            actorGroup: 'STAFF',
            roleCode: 'SALES_STAFF',
            branchId: branch.id,
            permissions: [
              'rentals.read.branch',
              'rentals.handover.branch',
              'payments.read.branch',
              'payments.collect.branch',
            ].map((code) => ({ code, scope: 'BRANCH' })),
          },
        ],
      });
    }
    if (pathname === '/api/v1/branches' || pathname === '/api/v1/public/branches')
      return fulfill({ items: [branch] });
    // Cùng một bộ còn được đặt cho đơn khác; đơn đó đứng trước trong danh sách.
    if (pathname === '/api/v1/rentals/orders')
      return fulfill({
        items: [
          {
            ...order(),
            id: '00000000-0000-4000-8000-000000000043',
            orderCode: 'ORD-QR-OTHER',
            status: 'CONFIRMED',
          },
          order(),
        ],
      });
    if (pathname === orderPath) return fulfill(order());
    if (pathname === `${paymentPath}/summary`) return fulfill(summary());
    if (pathname === `${paymentPath}/checkouts/reconcile`) {
      const { action } = route.request().postDataJSON() as { action: string };
      actions.push(action);
      if (action === 'CANCEL') linkOpen = false;
      return fulfill(summary());
    }
    if (pathname === `${orderPath}/pickup-check`) return fulfill({ ready: true, unitCount: 1 });
    if (pathname === '/api/v1/uploads/presign')
      return fulfill({ uploadUrl, fields: {}, objectKey: 'test/pickup/evidence' });
    expect(pathname).not.toMatch(/\/(cash|bank-transfer)$/);
    return fulfill({ items: [] });
  });

  const handoverUrl = `/van-hanh/don-thue/${orderCode}/giao`;
  await page.goto(handoverUrl);
  await expect(page.getByRole('heading', { name: 'Giao trang phục' })).toBeVisible();
  await page.getByLabel('Barcode bộ trang phục', { exact: true }).fill(unitCode);
  await page.getByRole('button', { name: /Tra cứu/ }).click();
  await page.getByRole('button', { name: 'Tiếp tục kiểm tra' }).click();
  await page.getByLabel(`Kiểm tra tình trạng xuất ${unitCode}`, { exact: true }).check();
  await page.getByLabel(`Đối chiếu phụ kiện ${unitCode}`, { exact: true }).check();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fileURLToPath(new URL('../public/brand-mark.png', import.meta.url)));
  await page.getByRole('button', { name: 'Tiếp tục thu tiền' }).click();
  await expect(page.getByText('Khoản chờ: tiền thuê 350.000', { exact: false })).toBeVisible();
  const moneyPanel = page.getByRole('region', { name: 'Trạng thái tiền của đơn' });
  const moneyRow = (label: string) =>
    moneyPanel.locator('.money-row').filter({ has: page.getByText(label, { exact: true }) });
  await expect(moneyRow('Tiền thuê')).toContainText('Chờ thanh toán online');
  await expect(moneyRow('Tiền cọc')).toContainText(/Còn thu 800\.000\sđ/);
  await expect(moneyRow('Cọc giữ chỗ')).toContainText(/200\.000\sđĐã thu đủ/);
  await expect(moneyRow('Cọc còn lại')).toContainText(/800\.000\sđChưa thu/);
  const rentCash = page.getByLabel('Đã nhận phần tiền thuê còn phải thu bằng tiền mặt');
  await expect(rentCash).toBeDisabled();
  await page.getByRole('button', { name: 'Kiểm tra thanh toán', exact: true }).click();
  await expect(page.getByText('payOS chưa ghi nhận đủ tiền cho link này.')).toBeVisible();
  for (const [name, width] of [
    ['desktop', 1280],
    ['mobile', 390],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    if (width < 768) await expect(page.locator('#staff-navigation')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width + 1);
    await testInfo.attach(`Link online đang mở trên ${name}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  }
  await page.getByRole('button', { name: 'Đóng link, thu tại quầy', exact: true }).click();
  await expect(page.getByText('Khoản chờ:', { exact: false })).toHaveCount(0);
  await expect(rentCash).toBeEnabled();
  expect(actions).toEqual(['REFRESH', 'CANCEL']);
});
