import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    sessionStorage.setItem('costume-rental.access-token', 'admin-test-token'),
  );
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'admin-1',
          displayName: 'Quản trị',
          roles: [
            {
              roleCode: 'ADMIN',
              actorGroup: 'ADMIN',
              branchId: 'branch-1',
              permissions: [{ code: 'catalog.read.all' }, { code: 'catalog.manage.all' }],
            },
          ],
        },
      },
    }),
  );
  const branches = { items: [{ id: 'branch-1', name: 'Chi nhánh thử', status: 'ACTIVE' }] };
  await page.route('**/api/v1/branches?**', (route) =>
    route.fulfill({ json: { success: true, data: branches } }),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill({ json: { success: true, data: branches } }),
  );
  const model = {
    id: 'model-1',
    modelCode: 'TEST-01',
    name: 'Mẫu thử',
    categoryId: 'category-1',
    category: { id: 'category-1', name: 'Trang phục' },
    status: 'ACTIVE',
  };
  await page.route(/\/api\/v1\/catalog\/models\?/, (route) =>
    route.fulfill({ json: { success: true, data: { items: [model] } } }),
  );
  await page.route('**/api/v1/catalog/models/model-1/media', (route) =>
    route.fulfill({ json: { success: true, data: [] } }),
  );
  await page.route('**/api/v1/catalog/categories**', (route) =>
    route.fulfill({
      json: { success: true, data: { items: [{ id: 'category-1', name: 'Trang phục' }] } },
    }),
  );
  await page.route('**/api/v1/catalog/models/model-1/accessories', (route) =>
    route.fulfill({ json: { success: true, data: [] } }),
  );
});

test('explains unsupported images at the file input', async ({ page }) => {
  await page.route(/\/api\/v1\/catalog\/variants\?/, (route) =>
    route.fulfill({ json: { success: true, data: { items: [] } } }),
  );
  await page.goto('/quan-tri/danh-muc');
  await page.getByRole('button', { name: 'Chi tiết mẫu Mẫu thử' }).click();
  const detail = page.getByRole('dialog').first();
  await detail.getByRole('button', { name: 'Ảnh sản phẩm' }).click();
  const input = page.getByLabel('Chọn ảnh', { exact: true });
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: 'test.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from('GIF89a'),
  });
  await expect(input).toHaveAccessibleDescription('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.');
  const upload = page.getByRole('button', { name: 'Thêm ảnh', exact: true });
  await expect(upload).toBeDisabled();
  await input.setInputFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from('PNG'),
  });
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(upload).toBeEnabled();
});

test('catalog can hide a variant from new rentals without deleting its history', async ({
  page,
}) => {
  let variantStatus = 'ACTIVE';
  await page.route(/\/api\/v1\/catalog\/variants\?/, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: [
            {
              id: 'variant-1',
              modelId: 'model-1',
              variantCode: 'TEST-01-M-RED',
              sizeCode: 'M',
              colorCode: 'Đỏ',
              dailyRentalPriceVnd: 100000,
              depositAmountVnd: 250000,
              status: variantStatus,
            },
          ],
        },
      },
    }),
  );
  let deactivationCount = 0;
  await page.route('**/api/v1/catalog/variants/variant-1/deactivate', async (route) => {
    deactivationCount += 1;
    variantStatus = 'INACTIVE';
    await route.fulfill({ json: { success: true, data: { status: variantStatus } } });
  });

  await page.goto('/quan-tri/danh-muc');
  await page.getByRole('button', { name: 'Chi tiết mẫu Mẫu thử' }).click();
  const detail = page.getByRole('dialog').first();
  await detail.getByRole('button', { name: 'Biến thể & giá' }).click();
  await detail.getByRole('button', { name: 'M · Đỏ' }).click();
  await detail.getByRole('button', { name: 'Ngừng cho thuê biến thể' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Ẩn biến thể khỏi khách?' });
  await expect(confirmation).toContainText('không xuất hiện cho khách');
  await confirmation.getByRole('button', { name: 'Ẩn khỏi đặt thuê', exact: true }).click();

  await expect(page.getByText('Biến thể M / Đỏ đã được ẩn khỏi trang đặt thuê.')).toBeVisible();
  await expect(detail.getByText('Đã ẩn khỏi đặt thuê', { exact: true })).toBeVisible();
  expect(deactivationCount).toBe(1);
});

test('catalog saves two new sizes of the same model as separate variants', async ({ page }) => {
  const variants: { sizeCode: string; variantCode: string }[] = [];
  await page.route(/\/api\/v1\/catalog\/variants\?/, (route) =>
    route.fulfill({ json: { success: true, data: { items: variants } } }),
  );
  await page.route('**/api/v1/catalog/variants', async (route) => {
    const payload = route.request().postDataJSON() as (typeof variants)[number];
    const created = { ...payload, id: `variant-${variants.length + 1}`, status: 'ACTIVE' };
    variants.push(created);
    await route.fulfill({ status: 201, json: { success: true, data: created } });
  });
  await page.route('**/api/v1/catalog/variants/*', (route) => route.fulfill({ status: 409 }));

  await page.goto('/quan-tri/danh-muc');
  await page.getByRole('button', { name: 'Chi tiết mẫu Mẫu thử' }).click();
  const detail = page.getByRole('dialog');
  await detail.getByRole('button', { name: 'Biến thể & giá' }).click();

  for (const size of ['S', 'M']) {
    await detail.getByRole('button', { name: '+ Biến thể', exact: true }).click();
    await detail.getByLabel('Size', { exact: true }).fill(size);
    await detail.getByLabel('Màu', { exact: true }).fill('Đỏ');
    await detail.getByLabel('Giá thuê / ngày (đ)', { exact: true }).fill('100000');
    const [request] = await Promise.all([
      page.waitForRequest(
        (request) =>
          /\/api\/v1\/catalog\/variants(?:\/[^/]+)?$/.test(request.url()) &&
          ['POST', 'PATCH'].includes(request.method()),
      ),
      detail.getByRole('button', { name: 'Lưu biến thể & giá', exact: true }).click(),
    ]);
    expect(request.method()).toBe('POST');
    await expect(detail.getByRole('button', { name: `${size} · Đỏ`, exact: true })).toBeVisible();
  }

  await expect(detail.getByRole('button', { name: 'S · Đỏ', exact: true })).toBeVisible();
  await expect(detail.getByRole('button', { name: 'M · Đỏ', exact: true })).toBeVisible();
  expect(variants.map((variant) => variant.sizeCode)).toEqual(['S', 'M']);
  expect(new Set(variants.map((variant) => variant.variantCode)).size).toBe(2);
});
