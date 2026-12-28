import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const branch = { id: 'branch-return', name: 'Studio Quận 1', branchCode: 'HCM-Q1' };
const orderId = '00000000-0000-4000-8000-000000000051';
const orderCode = 'ORD-LOST-TEST';
const lostItemId = '00000000-0000-4000-8000-000000000052';
const accessoryId = '00000000-0000-4000-8000-000000000053';
const keptItemId = '00000000-0000-4000-8000-000000000054';

test('reports a lost costume that cannot be scanned and keeps the rest rented', async ({
  page,
  baseURL,
}, testInfo) => {
  const uploadUrl = new URL('/test-return-upload', baseURL).href;
  let returned = false;
  let payload: Record<string, unknown> | undefined;
  const item = (
    id: string,
    unitCode: string,
    allocationStatus: string,
    accessories: unknown[],
  ) => ({
    id,
    unit: { id: `unit-${unitCode}`, unitCode, operationalStatus: 'READY' },
    variant: { sizeCode: 'M', colorCode: 'RED', model: { name: 'Áo dài mẫu' } },
    allocationStatus,
    billableDays: 1,
    unitDailyPriceVnd: '350000',
    unitDepositVnd: '1000000',
    accessories,
  });
  const order = () => ({
    id: orderId,
    orderCode,
    status: 'ACTIVE',
    version: returned ? 8 : 7,
    pickupBranch: branch,
    plannedStartAt: new Date(Date.now() - 86_400_000).toISOString(),
    plannedDueAt: new Date(Date.now() + 3_600_000).toISOString(),
    payments: [],
    customer: { user: { displayName: 'Khách thử nghiệm' } },
    items: [
      item(lostItemId, 'UNIT-LOST', returned ? 'RETURNED' : 'ACTIVE', [
        { id: accessoryId, accessoryName: 'Mấn', quantityOut: 1 },
      ]),
      item(keptItemId, 'UNIT-KEPT', 'ACTIVE', []),
    ],
  });

  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'return-lost-test-token');
  });
  await page.route(uploadUrl, (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const fulfill = (data: unknown) => route.fulfill({ json: { success: true, data } });
    if (pathname === '/api/v1/auth/me')
      return fulfill({
        id: 'staff-return',
        displayName: 'Nhân viên thử nghiệm',
        roles: [
          {
            actorGroup: 'STAFF',
            roleCode: 'SALES_STAFF',
            branchId: branch.id,
            permissions: ['rentals.read.branch', 'rentals.return.branch'].map((code) => ({
              code,
              scope: 'BRANCH',
            })),
          },
        ],
      });
    if (pathname === '/api/v1/branches' || pathname === '/api/v1/public/branches')
      return fulfill({ items: [branch] });
    if (pathname === '/api/v1/rentals/orders') return fulfill({ items: [order()] });
    if (pathname === `/api/v1/rentals/orders/${orderId}`) return fulfill(order());
    if (pathname === `/api/v1/rentals/orders/${orderId}/return`) {
      payload = route.request().postDataJSON() as Record<string, unknown>;
      returned = true;
      return fulfill(order());
    }
    if (pathname === '/api/v1/uploads/presign')
      return fulfill({ uploadUrl, fields: {}, objectKey: 'test/return/evidence' });
    return fulfill({ items: [] });
  });

  await page.goto(`/van-hanh/don-thue/${orderCode}/tra`);
  const next = page.getByRole('button', { name: 'Tiếp tục kiểm tra' });
  await expect(next).toBeDisabled();
  await expect(page.getByText('Quét hoặc báo thất lạc ít nhất một bộ để tiếp tục.')).toBeVisible();

  // Quét nhầm thì gỡ được, không phải tải lại trang.
  await page.getByLabel('Barcode bộ trang phục', { exact: true }).fill('UNIT-KEPT');
  await page.getByRole('button', { name: /Tra cứu/ }).click();
  await expect(next).toBeEnabled();
  await page.getByRole('button', { name: 'Bỏ quét UNIT-KEPT' }).click();
  await expect(next).toBeDisabled();

  await page.getByRole('button', { name: 'Báo thất lạc UNIT-LOST', exact: true }).click();
  // Rời màn rồi quay lại vẫn giữ báo thất lạc dù chưa quét mã nào.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Bỏ báo thất lạc UNIT-LOST' })).toBeVisible();
  for (const [name, width] of [
    ['desktop', 1280],
    ['mobile', 390],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width + 1);
    await testInfo.attach(`Báo thất lạc trên ${name}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  }
  await next.click();

  const settle = page.getByRole('button', { name: 'Tiếp tục quyết toán' });
  await expect(page.getByText('Bộ UNIT-LOST: ghi chú việc thất lạc.')).toBeVisible();
  await page.getByLabel('Ghi chú về bộ thất lạc').fill('Khách báo mất trên xe khách');
  await expect(page.getByText('Bộ UNIT-LOST: tick ô xác nhận thất lạc.')).toBeVisible();
  await page.getByLabel(/Tôi đã xác minh/).check();
  await expect(page.getByText('Bộ UNIT-LOST: chọn ít nhất một ảnh bằng chứng.')).toBeVisible();
  await expect(settle).toBeDisabled();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fileURLToPath(new URL('../public/brand-mark.png', import.meta.url)));
  // Phụ kiện của bộ mất không phải đếm, ô mô tả chung không bắt buộc.
  await settle.click();
  await expect(page.getByText('Còn ở khách: UNIT-KEPT', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận thất lạc 1 bộ' }).click();

  await expect(page.getByText('Đã nhận trả một phần')).toBeVisible();
  expect(payload).toMatchObject({
    expectedVersion: 7,
    partial: true,
    items: [
      {
        orderItemId: lostItemId,
        isMissing: true,
        damageNotes: 'Khách báo mất trên xe khách',
        accessories: [{ accessoryId, quantityReturned: 0, conditionIn: null }],
      },
    ],
  });
  await expect(page.getByRole('button', { name: 'Báo thất lạc UNIT-KEPT' })).toBeVisible();
  await expect(page.getByRole('button', { name: /UNIT-LOST/ })).toHaveCount(0);
});
