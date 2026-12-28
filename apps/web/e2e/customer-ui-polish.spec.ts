import { expect, test, type Page } from '@playwright/test';

const branch = {
  id: 'branch-1',
  name: 'Costume Studio Quận 1',
  address: '123 Nguyễn Huệ',
  phone: '+842873001001',
};

async function mockCatalog(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'ui-polish-test-token');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'customer-1',
          displayName: 'Khách thử',
          email: 'customer@example.test',
          roles: [
            { roleCode: 'CUSTOMER', name: 'Khách hàng', actorGroup: 'CUSTOMER', permissions: [] },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill({ json: { success: true, data: { items: [branch] } } }),
  );
  await page.route('**/api/v1/public/catalog/variants**', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: ['L', 'S', 'M'].map((size) => ({
            id: `variant-${size}`,
            modelId: 'model-1',
            variantCode: `DRESS-${size}`,
            sizeCode: size,
            colorCode: 'RED',
            dailyRentalPriceVnd: '450000',
            depositAmountVnd: '1250000',
            model: {
              id: 'model-1',
              name: 'Đầm Dạ Hội',
              category: { id: 'category-1', name: 'Dạ hội' },
              shortDescription: '',
            },
          })),
        },
      },
    }),
  );
  await page.route('**/api/v1/public/catalog/availability/batch', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: ['L', 'S', 'M'].map((size) => ({
          variantId: `variant-${size}`,
          pickupBranchId: branch.id,
          available: false,
          availableUnits: 0,
        })),
      },
    }),
  );
}

test('the unavailable note stays inside the costume card', async ({ page }) => {
  await mockCatalog(page);
  const query = new URLSearchParams({
    branch: branch.name,
    pickup: '2028-04-05T10:00',
    returnAt: '2028-04-06T10:00',
  });
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/?${query}`);
    const card = page.locator('.costume-card').first();
    await expect(card.getByText(/^Hết size\/màu trong kỳ này/)).toBeVisible();
    await expect(card.locator('.costume-variant')).toContainText('S, M, L');
    const overflow = await card.evaluate((element) => {
      const body = element.querySelector('.costume-body')!;
      const note = element.querySelector('.inline-status .status')!;
      const range = document.createRange();
      range.selectNodeContents(note);
      const text = range.getBoundingClientRect();
      const box = body.getBoundingClientRect();
      return Math.max(box.left - text.left, text.right - box.right);
    });
    expect(overflow, `note leaves the card at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test('the chat button leaves the checkout buttons and footer text uncovered', async ({ page }) => {
  await mockCatalog(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dat-thue?costume=ao-dai-lina&variant=M');
  const launcher = page.locator('.chat-launcher');
  await expect(launcher).toBeVisible();
  const box = (await launcher.boundingBox())!;
  expect(box.x + box.width).toBeLessThan(390 / 2);
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const copyright = (await page.getByText(/^© \d{4}/).boundingBox())!;
    expect(copyright.y + copyright.height, `footer text at ${width}px`).toBeLessThanOrEqual(
      (await launcher.boundingBox())!.y,
    );
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const chat = (await launcher.boundingBox())!;
  const note = (await page.getByText('Thuê trang phục tại TP. Hồ Chí Minh').boundingBox())!;
  expect(note.x + note.width).toBeLessThan(chat.x);
});
