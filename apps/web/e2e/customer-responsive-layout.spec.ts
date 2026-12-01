import { expect, test } from '@playwright/test';

const customerRoutes = [
  '/',
  '/dat-thue',
  '/dang-nhap',
  '/dang-ky',
  '/quen-mat-khau',
  '/tai-khoan',
  '/don-cua-toi',
  '/try-on/',
];

const viewportWidths = [320, 360, 375, 390, 414, 768, 1024, 1280, 1440];

test('public footer shows all social channels while links are pending', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo', { name: 'Thông tin Studio' });
  const social = footer.getByRole('region', { name: 'Kết nối với Studio' });
  await expect(social.getByRole('listitem')).toHaveText([
    'Facebook',
    'Instagram',
    'TikTok',
    'Zalo',
  ]);
  await expect(footer.getByRole('link', { name: /về trang chủ/i })).toHaveAttribute('href', '/');
});

test('customer pages do not clip content or overflow at common viewport widths', async ({
  page,
}) => {
  for (const route of customerRoutes) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });

    for (const width of viewportWidths) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      const result = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        const pageWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
        const clippedText = [...document.querySelectorAll<HTMLElement>('body *')]
          .filter((element) => {
            if (!element.textContent?.trim() || element.children.length > 0) return false;
            const style = getComputedStyle(element);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            if (style.textOverflow === 'ellipsis') return false;
            if (style.overflowX === 'auto' || style.overflowX === 'scroll') return false;
            return element.scrollWidth > element.clientWidth + 2;
          })
          .slice(0, 5)
          .map((element) => ({
            text: element.textContent?.trim().replace(/\s+/g, ' ').slice(0, 80),
            tag: element.tagName.toLowerCase(),
            className: typeof element.className === 'string' ? element.className : '',
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
          }));

        return { viewportWidth, pageWidth, clippedText };
      });

      expect(
        result.pageWidth,
        `${route} overflows horizontally at ${width}px: ${JSON.stringify(result)}`,
      ).toBeLessThanOrEqual(result.viewportWidth + 1);
      expect(
        result.clippedText,
        `${route} has clipped text at ${width}px: ${JSON.stringify(result.clippedText)}`,
      ).toEqual([]);
    }
  }
});

test('customer navigation menu supports keyboard dismissal and closes on outside interaction', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/');

  const menuButton = page.locator('button.mobile-menu');
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });

  await menuButton.click();
  await expect(navigation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(navigation).toBeHidden();
  await expect(menuButton).toBeFocused();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');

  await menuButton.click();
  await expect(navigation).toBeVisible();
  await page.locator('.header-inner').click({ position: { x: 200, y: 32 } });
  await expect(navigation).toBeHidden();
});

test('auth screens offer a home link on desktop and through the mobile menu', async ({ page }) => {
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
  const home = navigation.getByRole('link', { name: 'Trang chủ', exact: true });
  const menu = page.locator('button.mobile-menu');

  for (const route of ['/dang-nhap', '/dang-ky', '/quen-mat-khau', '/dang-nhap?portal=STAFF']) {
    await page.setViewportSize({ width: 1080, height: 800 });
    await page.goto(route);
    await expect(menu).toBeHidden();
    await expect(home).toHaveAttribute('href', '/');
    await home.click();
    await expect(page).toHaveURL((url) => url.pathname === '/');
    await expect(home).toHaveAttribute('aria-current', 'page');

    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(route);
    await expect(menu).toBeInViewport();
    await expect(navigation).toBeHidden();
    await menu.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(home).toBeFocused();
    await expect(navigation.getByRole('link', { name: 'Đặt thuê', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(navigation).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.click();
    await home.click();
    await expect(page).toHaveURL((url) => url.pathname === '/');
    await expect(navigation).toBeHidden();
  }
});

test('guest navigation keeps private destinations out and shows one desktop auth pair', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/auth/refresh', async (route) => {
    await route.fulfill({ status: 401, body: 'unauthorized' });
  });

  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(navigation.getByRole('link', { name: 'Trang chủ', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Đặt thuê', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Đơn của tôi', exact: true })).toHaveCount(0);
  await expect(navigation.getByRole('link', { name: 'Tài khoản', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Tạo tài khoản', exact: true })).toHaveCount(1);
});

test('login from a costume detail page returns to the same detail after authentication', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/refresh', async (route) => {
    await route.fulfill({ status: 401, body: 'unauthorized' });
  });

  await page.goto('/trang-phuc/ao-dai-lina');
  const loginLink = page.getByRole('link', { name: 'Đăng nhập', exact: true });
  const loginHref = await loginLink.getAttribute('href');
  expect(loginHref).toBeTruthy();
  expect(new URL(loginHref!, page.url()).searchParams.get('next')).toBe('/trang-phuc/ao-dai-lina');

  await loginLink.click();
  await expect(page).toHaveURL(/dang-nhap/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/trang-phuc/ao-dai-lina');

  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { accessToken: 'e2e-login-token', user: { id: 'e2e-customer' } },
      },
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
  await page.getByLabel('Email', { exact: true }).fill('customer@example.test');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/trang-phuc\/ao-dai-lina/);
});

test('signed-in desktop navigation removes auth calls to action', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/auth/refresh', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { accessToken: 'e2e-customer-token' } }),
    });
  });
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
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
      }),
    });
  });

  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(navigation.getByRole('link', { name: 'Đơn của tôi', exact: true })).toHaveCount(1);
  await expect(navigation.getByRole('link', { name: 'Tài khoản', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Tạo tài khoản', exact: true })).toHaveCount(0);
  await expect(page.locator('.header-actions .header-logout')).toBeVisible();
});

test('signed-in mobile customer keeps sign-out inside the navigation menu', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.route('**/api/v1/auth/refresh', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { accessToken: 'e2e-customer-token' } }),
    });
  });
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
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
      }),
    });
  });

  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
  const menuButton = page.locator('button.mobile-menu');
  const headerLogout = page.locator('.header-actions .header-logout');

  await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toHaveCount(0);
  await expect(headerLogout).toBeHidden();
  await menuButton.click();
  await expect(navigation.getByRole('button', { name: 'Đăng xuất' })).toHaveCount(1);
});
