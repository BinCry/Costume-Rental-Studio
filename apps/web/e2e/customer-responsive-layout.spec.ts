import { expect, test, type Page } from '@playwright/test';

const customerRoutes = [
  '/',
  '/gio-thue',
  '/dat-thue?costume=ao-dai-lina&variant=M',
  '/dang-nhap',
  '/dang-ky',
  '/quen-mat-khau',
  '/tai-khoan',
  '/don-cua-toi',
  '/try-on/',
];

const viewportWidths = [320, 360, 375, 390, 414, 768, 1024, 1280, 1440];

test('public footer links to each social channel', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo', { name: 'Thông tin Studio' });
  const social = footer.getByRole('region', { name: 'Kết nối với Studio' });
  const destinations = {
    Facebook: 'https://www.facebook.com/yody.vn',
    Instagram: 'https://www.instagram.com/yody.official/',
    TikTok: 'https://www.tiktok.com/@yodyofficial.studio',
    Zalo: 'https://zalo.me/330373955557900892',
  };
  await expect(social.getByRole('link')).toHaveCount(4);
  for (const [name, url] of Object.entries(destinations)) {
    const link = social.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('target', '_blank');
  }
  await expect(footer.getByRole('link', { name: /về trang chủ/i })).toHaveAttribute('href', '/');
});

test('customer pages do not clip content or overflow at common viewport widths', async ({
  page,
}) => {
  test.slow(); // Ten pages at nine widths.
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
            if (element.classList.contains('sr-only')) return false;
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

test('auth screens go home through the logo and keep the mobile menu', async ({ page }) => {
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
  const home = page
    .getByRole('banner')
    .getByRole('link', { name: 'Studio Trang Phục, về trang chủ' });
  const menu = page.locator('button.mobile-menu');

  for (const route of ['/dang-nhap', '/dang-ky', '/quen-mat-khau', '/dang-nhap?portal=STAFF']) {
    await page.setViewportSize({ width: 1080, height: 800 });
    await page.goto(route);
    await expect(menu).toBeHidden();
    await expect(home).toHaveAttribute('href', '/');
    await home.click();
    await expect(page).toHaveURL((url) => url.pathname === '/');

    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(route);
    await expect(menu).toBeInViewport();
    const recoveryLink = page.getByRole('link', { name: 'Quên mật khẩu?', exact: true });
    if (route.startsWith('/dang-nhap')) {
      expect((await recoveryLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await expect(navigation).toBeHidden();
    await menu.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(navigation.getByRole('link', { name: 'Thử đồ ảo', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(navigation).toBeHidden();
    await expect(menu).toBeFocused();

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
  await expect(navigation.getByRole('link', { name: 'Trang chủ', exact: true })).toHaveCount(0);
  await expect(navigation.getByRole('link', { name: 'Thử đồ ảo', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Đặt thuê', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Giỏ thuê, 0 bộ', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Đơn của tôi', exact: true })).toHaveCount(0);
  await expect(navigation.getByRole('link', { name: 'Tài khoản', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Tạo tài khoản', exact: true })).toHaveCount(1);
});

test.describe('customer login navigation', () => {
  const accessToken = 'e2e-login-token';
  const customer = {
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
  };

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/auth/refresh', (route) => route.fulfill({ status: 401 }));
    await page.route('**/api/v1/auth/me', (route) => {
      if (route.request().headers().authorization !== `Bearer ${accessToken}`) {
        return route.fulfill({ status: 401 });
      }
      return route.fulfill({ json: { success: true, data: customer } });
    });
  });

  const submitPasswordLogin = async (page: Page) => {
    await page.route('**/api/v1/auth/login', (route) =>
      route.fulfill({
        json: { success: true, data: { accessToken, user: { id: customer.id } } },
      }),
    );
    await page.getByLabel('Email', { exact: true }).fill(customer.email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('test-password');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  };

  test('direct password login opens the home page', async ({ page }) => {
    await page.goto('/dang-nhap');
    await submitPasswordLogin(page);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('link', { name: 'Tài khoản', exact: true })).toBeVisible();
  });

  test('login from a costume detail page returns to the same detail', async ({ page }) => {
    const detailPath = '/trang-phuc/ao-dai-lina';
    await page.goto(detailPath);
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    // The page may already have added the default size and dates to its own address.
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/dang-nhap' &&
        new URL(url.searchParams.get('next') ?? '', url).pathname === detailPath,
    );

    await submitPasswordLogin(page);
    await expect(page).toHaveURL((url) => url.pathname === detailPath);
  });

  for (const { label, next } of [
    { label: 'opens the home page without a return path', next: '' },
    {
      label: 'returns to an in-progress booking',
      next: '/dat-thue?costume=model-1&variant=CODE-1',
    },
  ]) {
    test(`Google login ${label}`, async ({ page, baseURL }) => {
      let googleSignedIn = false;
      const callbackUrl = new URL('/auth/google/callback?status=success', baseURL);
      await page.route('**/api/v1/auth/google', (route) => {
        googleSignedIn = true;
        return route.fulfill({
          status: 302,
          headers: { location: callbackUrl.href },
        });
      });
      await page.route('**/api/v1/auth/refresh', (route) => {
        if (!googleSignedIn) return route.fallback();
        return route.fulfill({ json: { success: true, data: { accessToken } } });
      });
      await page.route('**/api/v1/auth/me', async (route) => {
        // Let the app's session recovery finish before the callback verifies the session.
        if (googleSignedIn && !route.request().headers().authorization) {
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        return route.fallback();
      });

      await page.goto(next ? `/dang-nhap?next=${encodeURIComponent(next)}` : '/dang-nhap');
      await page.getByRole('link', { name: 'Google', exact: true }).click();
      if (next) {
        await expect(page).toHaveURL(next);
      } else {
        await expect(page).toHaveURL(
          (url) => url.origin === callbackUrl.origin && url.pathname === '/',
        );
      }
      await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
    });
  }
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
