import { expect, test, type Page } from '@playwright/test';

const branches = [
  {
    id: 'branch-1',
    name: 'Studio Quận 1',
    address: '123 Nguyễn Huệ',
    latitude: 10.774,
    longitude: 106.7038,
  },
  {
    id: 'branch-2',
    name: 'Studio Quận 3',
    address: '45 Võ Văn Tần',
    latitude: 10.7785,
    longitude: 106.691,
  },
];
const modelId = '00000000-0000-4000-8000-000000000001';

async function mockCatalog(page: Page, items: object[] = branches) {
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'size-guide-test-token');
  });
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { success: true, data } });
    if (path.endsWith('/auth/me'))
      return json({
        id: 'customer-1',
        displayName: 'Khách thử',
        email: 'customer@example.test',
        roles: [
          { roleCode: 'CUSTOMER', name: 'Khách hàng', actorGroup: 'CUSTOMER', permissions: [] },
        ],
      });
    if (path.endsWith('/availability/batch'))
      return json(
        ['M', 'L'].map((size) => ({
          variantId: `variant-${size}`,
          pickupBranchId: 'branch-1',
          available: true,
          availableUnits: 2,
        })),
      );
    if (path.endsWith('/public/branches')) return json({ items });
    if (path.endsWith('/public/catalog/variants'))
      return json({
        items: ['M', 'L'].map((size) => ({
          id: `variant-${size}`,
          modelId,
          variantCode: `DRESS-${size}`,
          sizeCode: size,
          colorCode: 'RED',
          status: 'ACTIVE',
          dailyRentalPriceVnd: '450000',
          depositAmountVnd: '1250000',
          model: { id: modelId, name: 'Đầm Dạ Hội', category: { id: 'c-1', name: 'Dạ hội' } },
        })),
      });
    return route.fulfill({ status: 404, json: { success: false } });
  });
}

const branchField = (page: Page) =>
  page
    .getByRole('region', { name: 'Chi nhánh và thời gian thuê' })
    .getByLabel('Chi nhánh', { exact: true });

test('finds the branch closest to the customer', async ({ page, context }) => {
  await mockCatalog(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 10.779, longitude: 106.692 });
  await page.goto('/');
  const branch = branchField(page);
  await expect(branch).toHaveValue('Studio Quận 1');
  await page.getByRole('button', { name: 'Tìm chi nhánh gần tôi' }).click();
  await expect(branch).toHaveValue('Studio Quận 3');
  await expect(page.getByText('Gần bạn nhất, cách khoảng 100 m')).toBeVisible();
  await branch.selectOption('Studio Quận 1');
  await expect(page.getByText('Cách bạn khoảng 1,4 km')).toBeVisible();
});

test('explains a blocked location and hides the button without coordinates', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_done, fail) =>
      fail?.({ code: 1 } as GeolocationPositionError);
  });
  await mockCatalog(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Tìm chi nhánh gần tôi' }).click();
  await expect(page.getByText(/Trình duyệt đang chặn vị trí/)).toBeVisible();
  await expect(branchField(page)).toBeEnabled();

  await page.unroute('**/api/v1/**');
  await mockCatalog(
    page,
    branches.map(({ id, name, address }) => ({ id, name, address })),
  );
  await page.reload();
  await expect(branchField(page)).toHaveValue('Studio Quận 1');
  await expect(page.getByRole('button', { name: 'Tìm chi nhánh gần tôi' })).toHaveCount(0);
});

test('the size guide opens beside the size choices and fits a phone', async ({ page }) => {
  await mockCatalog(page);
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/trang-phuc/${modelId}`);
    await page.getByRole('button', { name: 'Gợi ý chọn size' }).click();
    const guide = page.getByRole('dialog', { name: 'Bảng size' });
    await expect(guide.getByRole('img', { name: 'Vị trí đo ngực, eo và hông' })).toBeVisible();
    await expect(guide.locator('tr.selected')).toHaveCount(2);
    await expect(guide.locator('tr.selected').first()).toContainText('M');
    const cut = await guide
      .locator('.size-guide-scroll')
      .evaluateAll((tables) => tables.some((table) => table.scrollWidth > table.clientWidth));
    expect(cut, `size table is cut off at ${width}px`).toBe(false);
    await page.keyboard.press('Escape');
    await expect(guide).toBeHidden();
  }
});
