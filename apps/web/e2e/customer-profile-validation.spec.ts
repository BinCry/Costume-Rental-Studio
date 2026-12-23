import { expect, test } from '@playwright/test';

test('shows invalid contact phone on the field before sending the profile update', async ({
  page,
}) => {
  let profileUpdates = 0;
  await page.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill({
      json: { success: true, data: { accessToken: 'e2e-customer-token' } },
    }),
  );
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'e2e-customer',
          displayName: 'Khách thử nghiệm',
          email: 'customer@example.test',
          roles: [
            {
              roleCode: 'CUSTOMER',
              name: 'Khách hàng',
              actorGroup: 'CUSTOMER',
              branchId: null,
              permissions: [],
            },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/customers/me', (route) => {
    if (route.request().method() === 'PATCH') {
      profileUpdates += 1;
      return route.fulfill({
        json: {
          success: true,
          data: { id: 'customer-1', customerCode: 'CUST-001', displayName: 'Khách thử nghiệm' },
        },
      });
    }
    return route.fulfill({
      json: {
        success: true,
        data: {
          id: 'customer-1',
          customerCode: 'CUST-001',
          displayName: 'Khách thử nghiệm',
          phone: '0912345678',
        },
      },
    });
  });

  await page.goto('/tai-khoan');
  await page.getByRole('button', { name: 'Chỉnh sửa liên hệ' }).click();
  await expect(page.getByRole('dialog', { name: 'Chỉnh sửa liên hệ' })).toBeVisible();
  const phone = page.getByLabel('Số điện thoại liên hệ (không bắt buộc)');
  await phone.fill('123');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();

  await expect(phone).toHaveAttribute('aria-invalid', 'true');
  await expect(phone).toHaveAccessibleDescription(
    'Số điện thoại chưa đúng. Nhập 10 số, ví dụ 0912 345 678.',
  );
  expect(profileUpdates).toBe(0);

  await phone.fill('0912345678');
  await expect(phone).toHaveAttribute('aria-invalid', 'false');
  expect(profileUpdates).toBe(0);
});
