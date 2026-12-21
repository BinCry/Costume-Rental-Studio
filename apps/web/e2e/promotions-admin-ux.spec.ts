import { expect, test, type Page, type Route } from '@playwright/test';

const branch = { id: 'branch-1', name: 'Chi nhánh Quận 1', status: 'ACTIVE' };
const promotion = {
  id: 'promotion-1',
  code: 'STUDIO10',
  name: 'Ưu đãi khách mới',
  discountType: 'PERCENT',
  discountValue: 10,
  maxDiscountVnd: null,
  minOrderAmountVnd: 0,
  startAt: '2026-11-01T00:00:00.000Z',
  endAt: '2030-12-31T23:59:59.999Z',
  totalUsageLimit: null,
  perCustomerLimit: 1,
  isActive: true,
};

async function fulfillJson(route: Route, data: unknown) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data }),
  });
}

async function mockPromotionAdmin(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'promotion-admin-token');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    fulfillJson(route, {
      id: 'admin-1',
      displayName: 'Quản trị',
      roles: [
        {
          roleCode: 'ADMIN',
          actorGroup: 'ADMIN',
          branchId: null,
          permissions: [
            { code: 'promotions.read.all', scope: 'ALL' },
            { code: 'promotions.manage.all', scope: 'ALL' },
          ],
        },
      ],
    }),
  );
  await page.route('**/api/v1/branches**', (route) => fulfillJson(route, { items: [branch] }));
  await page.route('**/api/v1/public/branches**', (route) =>
    fulfillJson(route, { items: [branch] }),
  );
}

test('requires confirmation before disabling a promotion', async ({ page }) => {
  await mockPromotionAdmin(page);
  let active = true;
  let deactivationRequests = 0;
  await page.route('**/api/v1/promotions**', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await fulfillJson(route, { items: [{ ...promotion, isActive: active }] });
  });
  await page.route('**/api/v1/promotions/promotion-1/deactivate', async (route) => {
    deactivationRequests += 1;
    active = false;
    await fulfillJson(route, { ...promotion, isActive: false });
  });

  await page.goto('/quan-tri/uu-dai');
  const row = page.locator('.promotion-admin-table tbody tr').filter({ hasText: 'STUDIO10' });
  const toggle = row.getByRole('switch', { name: 'Áp dụng mã STUDIO10' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();

  const confirmation = page.getByRole('dialog', { name: 'Tắt mã ưu đãi?' });
  await expect(confirmation).toBeVisible();
  expect(deactivationRequests).toBe(0);
  await confirmation.getByRole('button', { name: 'Tắt mã', exact: true }).click();

  await expect(page.getByText('Đã tắt mã ưu đãi.')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(deactivationRequests).toBe(1);
});

test('shows percentage validation beside the promotion field', async ({ page }) => {
  await mockPromotionAdmin(page);
  await page.route('**/api/v1/promotions**', (route) =>
    fulfillJson(route, { items: [{ ...promotion }] }),
  );
  let createRequests = 0;
  await page.route('**/api/v1/promotions', async (route) => {
    if (route.request().method() === 'POST') createRequests += 1;
    await route.fallback();
  });

  await page.goto('/quan-tri/uu-dai');
  await page.getByRole('button', { name: '+ Tạo mã', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tạo mã ưu đãi' });
  const percentage = dialog.getByLabel('Mức giảm (%)');
  await percentage.fill('101');

  await expect(dialog.getByText('Mức giảm phần trăm không được vượt quá 100%.')).toBeVisible();
  expect(createRequests).toBe(0);
});
