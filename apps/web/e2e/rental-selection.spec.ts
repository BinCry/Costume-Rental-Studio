import { expect, test } from '@playwright/test';

test('desktop booking panels stay aligned when either side reaches its scroll limit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/dat-thue');
  await expect(page.locator('.booking-costume').first()).toBeVisible();

  const form = page.getByRole('region', { name: 'Chọn bộ, lịch & báo giá' });
  const catalog = page.getByRole('complementary', { name: 'Trang phục thuê' });
  const top = (pane: typeof form) => pane.evaluate((el) => el.scrollTop);
  const geometry = async () => ({
    form: await form.boundingBox(),
    catalog: await catalog.boundingBox(),
    pageScroll: await page.evaluate(() => window.scrollY),
  });

  const initial = await geometry();
  if (!initial.form || !initial.catalog) throw new Error('Both booking panels must be visible.');
  expect(initial.form.y).toBe(initial.catalog.y);
  expect(initial.form.height).toBe(initial.catalog.height);
  expect(initial.form.y + initial.form.height).toBeLessThanOrEqual(600);

  for (const [pane, other] of [
    [form, catalog],
    [catalog, form],
  ]) {
    const otherTop = await top(other);
    await pane.hover();
    await page.mouse.wheel(0, 200);
    await expect.poll(() => top(pane)).toBeGreaterThan(0);
    await pane.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.mouse.wheel(0, 500);
    // Wheel input can reach the compositor after the automation call returns.
    await page.waitForTimeout(150);
    expect(await top(other)).toBe(otherTop);
    expect(await geometry()).toEqual(initial);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(form).toHaveCSS('overflow-y', 'visible');
  await expect(catalog).toHaveCSS('overflow-y', 'visible');
});

test('rental costume selection can be removed and selected again', async ({ page }) => {
  await page.goto('/dat-thue');
  await expect(page.getByRole('heading', { name: 'Gửi yêu cầu thuê' })).toBeVisible();

  const selectedCostume = page.locator('.booking-costume[aria-pressed="true"]').first();
  await expect(selectedCostume).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bộ đã chọn · 1' })).toBeVisible();
  const selectedCostumeLabel = await selectedCostume.getAttribute('aria-label');
  const costumeName = selectedCostumeLabel?.replace(/^Bỏ /, '').replace(/ khỏi yêu cầu thuê$/, '');
  expect(costumeName).toBeTruthy();

  await selectedCostume.click();
  const deselectedCostume = page.getByRole('button', {
    name: `Thêm ${costumeName} vào yêu cầu thuê`,
    exact: true,
  });
  await expect(deselectedCostume).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: 'Bộ đã chọn · 0' })).toBeVisible();

  await deselectedCostume.click();
  await expect(
    page.getByRole('button', { name: `Bỏ ${costumeName} khỏi yêu cầu thuê`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Bộ đã chọn · 1' })).toBeVisible();
});

test('catalog shows a short availability label for an available rental period', async ({
  page,
}) => {
  const branch = {
    id: 'branch-1',
    branchCode: 'Q1',
    name: 'Chi nhánh Quận 1',
    address: '123 Nguyễn Huệ',
  };
  const modelId = 'model-1';
  const variantId = 'variant-1';

  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'catalog-availability-test-token');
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
            {
              roleCode: 'CUSTOMER',
              name: 'Khách hàng',
              actorGroup: 'CUSTOMER',
              permissions: [],
            },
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
          items: [
            {
              id: variantId,
              modelId,
              variantCode: 'DRESS-M-RED',
              sizeCode: 'M',
              colorCode: 'RED',
              dailyRentalPriceVnd: '100000',
              depositAmountVnd: '200000',
              model: {
                id: modelId,
                name: 'Đầm Dạ Hội',
                category: { id: 'category-1', name: 'Dạ hội' },
                shortDescription: '',
              },
            },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/public/catalog/availability/batch', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [{ variantId, pickupBranchId: branch.id, available: true, availableUnits: 2 }],
      },
    }),
  );

  const query = new URLSearchParams({
    branch: branch.name,
    pickup: '2028-04-05T10:00',
    returnAt: '2028-04-06T10:00',
  });
  await page.goto(`/?${query}`);

  await expect(page.getByText('Có sẵn', { exact: true })).toBeVisible();
  await expect(page.getByText('Có size/màu phù hợp theo kỳ đã chọn', { exact: true })).toHaveCount(
    0,
  );
});
