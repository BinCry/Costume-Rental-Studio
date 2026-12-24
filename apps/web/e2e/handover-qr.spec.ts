import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('hands over a rental only after the single remaining-balance QR is confirmed', async ({
  page,
  baseURL,
}, testInfo) => {
  const branch = { id: 'branch-qr', name: 'Studio Quận 1', branchCode: 'HCM-Q1' };
  const orderId = '00000000-0000-4000-8000-000000000041';
  const checkoutId = '00000000-0000-4000-8000-000000000042';
  const orderCode = 'ORD-QR-TEST';
  const unitCode = 'UNIT-QR-TEST';
  const paymentPath = `/api/v1/payments/orders/${orderId}`;
  const orderPath = `/api/v1/rentals/orders/${orderId}`;
  const uploadUrl = new URL('/test-pickup-upload', baseURL).href;
  let status = 'READY_FOR_PICKUP';
  let checkoutCreated = false;
  let providerPaid = false;
  let handovers = 0;
  const order = () => ({
    id: orderId,
    orderCode,
    status,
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
      paidVnd: providerPaid ? '350000' : '0',
      remainingVnd: providerPaid ? '0' : '350000',
    },
    deposit: {
      dueVnd: '1000000',
      paidVnd: providerPaid ? '1000000' : '200000',
      deductionVnd: '0',
      refundedVnd: '0',
      refundRemainingVnd: providerPaid ? '1000000' : '200000',
    },
    extra: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
    outstandingVnd: providerPaid ? '0' : '350000',
    canPickup: providerPaid,
    pendingPickupCollection: checkoutCreated && !providerPaid,
    pickupQrAvailable: true,
    pickupCheckout: checkoutCreated
      ? {
          id: checkoutId,
          status: providerPaid ? 'SUCCEEDED' : 'PENDING',
          providerStatus: providerPaid ? 'PAID' : 'PENDING',
          amountVnd: '1150000',
          qrCode: 'OOAD-QR-FIXTURE-NOT-A-BANK-TRANSACTION',
          checkoutUrl: null,
          expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          issue: null,
        }
      : null,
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
    if (pathname === `${paymentPath}/pickup-checkout`) {
      expect(route.request().postDataJSON()).toEqual({ expectedVersion: 7 });
      checkoutCreated = true;
      return fulfill(summary());
    }
    if (pathname === `${orderPath}/pickup-check`) return fulfill({ ready: true, unitCount: 1 });
    if (pathname === '/api/v1/uploads/presign')
      return fulfill({ uploadUrl, fields: {}, objectKey: 'test/pickup/evidence' });
    if (pathname === `${orderPath}/pickup`) {
      expect(providerPaid).toBe(true);
      handovers += 1;
      status = 'ACTIVE';
      return fulfill(order());
    }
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
  await page.getByLabel('Phương thức thu', { exact: true }).selectOption('BANK_TRANSFER');
  const finish = page.getByRole('button', { name: 'Xác nhận giao đồ', exact: true });
  const qrPanel = page.getByRole('region', { name: 'Thanh toán bằng mã QR' });
  await expect(qrPanel).toContainText('1.150.000');
  await expect(page.getByLabel('Mã giao dịch tiền thuê', { exact: true })).toHaveCount(0);
  await expect(finish).toBeDisabled();
  await qrPanel.getByRole('button', { name: 'Tạo mã QR', exact: true }).click();
  await expect(qrPanel.getByRole('img', { name: /Mã VietQR/ })).toBeVisible();
  await expect(qrPanel).toContainText('Chờ thanh toán');
  await expect(finish).toBeDisabled();
  await testInfo.attach('QR ở bước giao đồ trên desktop', {
    body: await qrPanel.screenshot(),
    contentType: 'image/png',
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#staff-navigation')).toBeHidden();
  await expect(qrPanel.getByRole('img', { name: /Mã VietQR/ })).toBeVisible();
  expect(await qrPanel.evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  await testInfo.attach('QR ở bước giao đồ trên mobile', {
    body: await qrPanel.screenshot(),
    contentType: 'image/png',
  });

  providerPaid = true;
  await expect(page.getByText('payOS đã xác nhận thanh toán', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${handoverUrl}$`));
  await expect(finish).toBeEnabled();
  await finish.click();
  await page.getByRole('button', { name: 'Xác nhận giao', exact: true }).click();
  await expect(page.getByText('Đã giao trang phục', { exact: true })).toBeVisible();
  expect(handovers).toBe(1);
});
