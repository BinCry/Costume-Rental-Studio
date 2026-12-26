import { expect, test, type Page } from '@playwright/test';

// Build the standalone Try-On app into apps/web/public/try-on before running this spec locally.
const guestLinks = ['Trang chủ', 'Thử đồ ảo'];
const customerLinks = [...guestLinks, 'Đơn của tôi', 'Tài khoản'];

async function signIn(page: Page) {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'try-on-customer',
          displayName: 'Khách thử',
          roles: [
            { roleCode: 'CUSTOMER', name: 'Khách hàng', actorGroup: 'CUSTOMER', permissions: [] },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/cart', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          version: 1,
          items: [2, 1].map((quantity, index) => ({
            variantId: `variant-${index}`,
            modelId: `model-${index}`,
            variantCode: `MODEL-${index}-M`,
            sizeCode: 'M',
            colorCode: 'RED',
            quantity,
            modelName: `Mẫu ${index}`,
            active: true,
          })),
        },
      },
    }),
  );
}

test('opens the Try-On menu on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/try-on/index.html');
  const links = page.locator('#studio-navigation');
  await expect(links).toBeHidden();
  await page.locator('[aria-controls="studio-navigation"]').click();
  await expect(links).toBeVisible();
  await expect(links.getByRole('link', { name: 'Trang chủ', exact: true })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Giỏ thuê, 0 bộ' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(links).toBeHidden();
});

test('Try-On shows the same header as the main site', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mainNav = page.getByRole('navigation', { name: 'Điều hướng chính' }).locator('a:visible');
  const tryOnNav = page.locator('#studio-navigation a:visible');

  await page.goto('/');
  await expect(mainNav).toHaveText(guestLinks);
  await page.goto('/try-on/index.html');
  await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toBeVisible();
  await expect(tryOnNav).toHaveText(guestLinks);

  await signIn(page);
  await page.evaluate(() =>
    sessionStorage.setItem('costume-rental.access-token', 'try-on-header-token'),
  );
  await page.goto('/');
  await expect(mainNav).toHaveText(customerLinks);
  await expect(page.getByRole('banner')).toContainText('Khách thử');
  await expect(page.getByRole('link', { name: 'Giỏ thuê, 3 bộ' })).toBeVisible();
  await page.goto('/try-on/index.html');
  await expect(tryOnNav).toHaveText(customerLinks);
  await expect(page.locator('.studio-account')).toContainText('Khách thử');
  await expect(page.getByRole('link', { name: 'Giỏ thuê, 3 bộ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Đăng xuất' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toHaveCount(0);
});
