import { expect, test } from '@playwright/test';

test('keeps the selected variant in the detail URL after reload', async ({ page }) => {
  const modelId = 'ao-dai-lina';
  await page.goto(`/trang-phuc/${modelId}?variantCode=AO-DAI-LINA-M`);
  const variants = page.locator('.variant-pills').getByRole('button');
  const variant = variants.getByText(/^S ·/);
  await expect(variants.getByText(/^M ·/)).toHaveAttribute('aria-pressed', 'true');
  await variant.click();
  await expect(variant).toHaveAttribute('aria-pressed', 'true');
  const url = new URL(page.url());
  expect(url.pathname).toBe(`/trang-phuc/${modelId}`);
  expect(url.searchParams.get('variantCode')).toBe('AO-DAI-LINA-S');

  await page.reload();
  await expect(variant).toHaveAttribute('aria-pressed', 'true');
});

test('keeps default catalog filters out of the costume detail URL', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: /Xem nhanh/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Xem đầy đủ' }).click();

  const url = new URL(page.url());
  expect(url.pathname).toMatch(/^\/trang-phuc\//);
  for (const key of ['category', 'size', 'color', 'sort', 'available']) {
    expect(url.searchParams.has(key)).toBe(false);
  }
  for (const value of url.searchParams.values()) expect(value).not.toBe('Tất cả');
});

test('catalog results use the full width with filters above the grid', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const catalog = page.locator('#bo-suu-tap');
  const grid = catalog.locator('.catalog-grid');
  const cards = grid.getByRole('article');
  const names = cards.getByRole('heading', { level: 3 });
  const filters = catalog.getByRole('group', { name: 'Bộ lọc trang phục' });
  const category = filters.getByRole('combobox', { name: 'Loại trang phục' });
  const size = filters.getByRole('combobox', { name: 'Kích cỡ' });
  const color = filters.getByRole('combobox', { name: 'Màu sắc' });
  const sort = catalog.getByRole('combobox', { name: 'Sắp xếp' });
  const toggle = catalog.getByRole('button', { name: 'Bộ lọc', exact: true });

  await expect(cards).toHaveCount(4);
  await expect(filters).toBeVisible();
  await expect(toggle).toBeHidden();
  const [sectionBox, gridBox, filterBox] = await Promise.all([
    catalog.boundingBox(),
    grid.boundingBox(),
    filters.boundingBox(),
  ]);
  if (!sectionBox || !gridBox || !filterBox) throw new Error('The catalog must be visible.');
  expect(gridBox.x).toBeCloseTo(sectionBox.x, 0);
  expect(gridBox.width).toBeCloseTo(sectionBox.width, 0);
  expect(filterBox.y + filterBox.height).toBeLessThan(gridBox.y);
  const cardTops = await cards.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().top),
  );
  expect(new Set(cardTops).size).toBe(1);

  await category.selectOption('Áo dài');
  await sort.selectOption('price-asc');
  await expect(names).toHaveText(['Áo dài Mây', 'Áo dài Lina']);

  await page.setViewportSize({ width: 768, height: 900 });
  const sizeText = size.locator('..').locator(':scope > span');
  await expect(sizeText).toBeVisible();
  expect(
    await sizeText.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const bounds = range.getBoundingClientRect();
      return range.getClientRects().length === 1 && bounds.width <= element.clientWidth;
    }),
  ).toBe(true);

  await page.setViewportSize({ width: 320, height: 800 });
  await expect(filters).toBeHidden();
  await expect(sort).toBeVisible();
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(category).toHaveValue('Áo dài');
  await size.selectOption('M');
  await color.selectOption('Hồng phấn');
  await expect(names).toHaveText(['Áo dài Lina']);

  await toggle.click();
  await expect(filters).toBeHidden();
  await catalog.getByRole('button', { name: 'Xóa lọc màu Hồng phấn' }).click();
  await expect(names).toHaveText(['Áo dài Mây', 'Áo dài Lina']);
  await catalog.getByRole('button', { name: 'Xóa lọc', exact: true }).click();
  await expect(cards).toHaveCount(4);
  await expect(sort).toHaveValue('price-asc');
});

test('aligns catalog cards and shows descriptions in preview and detail', async ({ page }) => {
  const shortDescription = 'Áo dài gấm dành cho lễ cưới và sự kiện.';
  const fullDescription = 'Vest màu kem cát hai hàng nút, kèm quần suông cùng màu.';
  const models = [
    { id: '00000000-0000-4000-8000-000000000101', name: 'Áo dài Gấm Đào' },
    {
      id: '00000000-0000-4000-8000-000000000102',
      name: 'Áo dài Ngọc Trai',
      shortDescription,
      rentalCount: 3,
    },
    {
      id: '00000000-0000-4000-8000-000000000103',
      name: 'Vest Kem Cát',
      shortDescription: ' ',
      description: fullDescription,
      material: 'Linen pha viscose',
    },
  ];
  const variants = models.map((model, index) => ({
    id: `variant-${index + 1}`,
    modelId: model.id,
    model,
    variantCode: `TEST-${index + 1}-M`,
    sizeCode: 'M',
    colorCode: 'Đỏ',
    dailyRentalPriceVnd: 420000,
    depositAmountVnd: 1100000,
  }));
  const respond = (data: unknown) => ({ json: { success: true, data } });
  await page.addInitScript(() =>
    sessionStorage.setItem('costume-rental.access-token', 'catalog-card-layout-test'),
  );
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill(
      respond({
        id: 'customer-layout',
        roles: [{ roleCode: 'CUSTOMER', actorGroup: 'CUSTOMER', permissions: [] }],
      }),
    ),
  );
  await page.route('**/api/v1/public/branches**', (route) => route.fulfill(respond({ items: [] })));
  await page.route('**/api/v1/public/catalog/variants?**', (route) => {
    const modelId = new URL(route.request().url()).searchParams.get('modelId');
    const items = modelId ? variants.filter((variant) => variant.modelId === modelId) : variants;
    return route.fulfill(respond({ items }));
  });
  await page.route('**/api/v1/reviews/catalog/**', (route) =>
    route.fulfill(
      respond({
        items: [],
        summary: { average: 0, count: 0, distribution: [] },
        pagination: { page: 1, pageSize: 8, totalItems: 0, totalPages: 1 },
      }),
    ),
  );

  await page.goto('/');
  const cards = page.locator('.catalog-grid').getByRole('article');
  const card = (name: string) => cards.filter({ has: page.getByRole('heading', { name }) });
  await expect(cards).toHaveCount(3);
  await expect(cards.getByText(shortDescription, { exact: true })).toHaveCount(0);
  await expect(cards.getByText(fullDescription, { exact: true })).toHaveCount(0);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const [first, second] = await cards.evaluateAll((nodes) => {
      const fields = ['.costume-variant', '.costume-price', '.card-button'];
      return nodes.slice(0, 2).map((node) =>
        fields.map((field) => {
          const element = node.querySelector(field);
          if (!element) throw new Error(`Missing card field ${field}`);
          return element.getBoundingClientRect().top;
        }),
      );
    });
    first.forEach((top, index) => expect(top).toBeCloseTo(second[index], 0));
  }

  await card(models[1].name).getByRole('button', { name: 'Xem nhanh' }).click();
  const firstPreview = page.getByRole('region', { name: `Chi tiết ${models[1].name}` });
  await expect(firstPreview.getByText(shortDescription, { exact: true })).toBeVisible();
  await firstPreview.getByRole('button', { name: 'Đóng chi tiết trang phục' }).click();

  await card(models[2].name).getByRole('button', { name: 'Xem nhanh' }).click();
  const secondPreview = page.getByRole('region', { name: `Chi tiết ${models[2].name}` });
  await expect(secondPreview.getByText(fullDescription, { exact: true })).toBeVisible();
  await secondPreview.getByRole('button', { name: 'Xem đầy đủ' }).click();
  await expect(page.getByRole('heading', { name: models[2].name, level: 1 })).toBeVisible();
  await expect(page.getByText(fullDescription, { exact: true })).toBeVisible();
  await expect(page.getByText(fullDescription, { exact: true })).toHaveCount(1);
});

test('ranks all catalog models before displaying twelve per page', async ({ page }) => {
  const metrics = new Map([
    [25, { rentalCount: 12, reviewSummary: { average: 4.5, count: 2 } }],
    [24, { rentalCount: 10, reviewSummary: { average: 4.3, count: 3 } }],
    [23, { rentalCount: 10, reviewSummary: { average: 4.8, count: 2 } }],
    [22, { rentalCount: 2, reviewSummary: { average: 5, count: 3 } }],
    [21, { rentalCount: 3, reviewSummary: { average: 5, count: 1 } }],
  ]);
  const variants = Array.from({ length: 25 }, (_, index) => {
    const number = index + 1;
    const modelId = `model-${number}`;
    return {
      id: `variant-${number}`,
      modelId,
      variantCode: `MODEL-${number}-M`,
      sizeCode: 'M',
      colorCode: 'RED',
      dailyRentalPriceVnd: '100000',
      depositAmountVnd: '200000',
      model: {
        id: modelId,
        name: `Mẫu ${String(number).padStart(2, '0')}`,
        ...metrics.get(number),
      },
    };
  });
  const lastVariant = variants[24];
  variants.push({ ...lastVariant, id: 'variant-25-l', sizeCode: 'L', variantCode: 'MODEL-25-L' });

  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'catalog-ranking-test');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'customer-ranking',
          roles: [{ roleCode: 'CUSTOMER', actorGroup: 'CUSTOMER', permissions: [] }],
        },
      },
    }),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill({ json: { success: true, data: { items: [] } } }),
  );
  await page.route('**/api/v1/public/catalog/variants?**', (route) =>
    route.fulfill({ json: { success: true, data: { items: variants } } }),
  );

  await page.goto('/');
  const names = page.locator('.catalog-grid').getByRole('heading', { level: 3 });
  const pager = page.getByRole('navigation', { name: 'Phân trang bộ sưu tập' });
  const next = pager.getByRole('link', { name: 'Tiếp', exact: true });
  await expect(names).toHaveCount(12);
  const firstPage = await names.allTextContents();
  expect(firstPage.slice(0, 5)).toEqual(['Mẫu 25', 'Mẫu 23', 'Mẫu 24', 'Mẫu 21', 'Mẫu 22']);
  await expect(page.getByText('12 lượt thuê', { exact: true })).toBeVisible();
  await expect(pager.locator('[aria-current="page"]')).toHaveText('Trang 1 / 3');

  await next.click();
  await expect(page).toHaveURL((url) => url.searchParams.get('page') === '2');
  await expect(pager).toContainText('Trang 2 / 3');
  await expect(names).toHaveCount(12);
  const secondPage = await names.allTextContents();
  await next.click();
  await expect(names).toHaveCount(1);
  expect(new Set([...firstPage, ...secondPage, ...(await names.allTextContents())]).size).toBe(25);
  await page.reload();
  await expect(pager).toContainText('Trang 3 / 3');
  await expect(names).toHaveCount(1);

  await page.goBack();
  await expect(pager).toContainText('Trang 2 / 3');
  await page.getByRole('combobox', { name: 'Sắp xếp' }).selectOption('rating');
  await expect(pager).toContainText('Trang 1 / 3');
  expect((await names.allTextContents()).slice(0, 5)).toEqual([
    'Mẫu 22',
    'Mẫu 21',
    'Mẫu 23',
    'Mẫu 25',
    'Mẫu 24',
  ]);

  await next.click();
  await page.getByRole('searchbox', { name: 'Tìm trang phục' }).fill('Mẫu 25');
  await expect(names).toHaveText(['Mẫu 25']);
  await expect(pager).toHaveCount(0);
  await expect(page).toHaveURL((url) => !url.searchParams.has('page'));
});

test('desktop hover enlarges the photo over its own costume card', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'catalog-photo-preview-token');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'customer-photo-preview',
          displayName: 'Khách thử',
          roles: [
            { roleCode: 'CUSTOMER', name: 'Khách hàng', actorGroup: 'CUSTOMER', permissions: [] },
          ],
        },
      },
    }),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill({ json: { success: true, data: { items: [] } } }),
  );
  await page.route('**/api/v1/public/catalog/variants?**', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: ['Mẫu bên trái', 'Mẫu ở giữa', 'Mẫu bên phải', 'Mẫu thiếu ảnh'].map(
            (name, index) => ({
              id: `variant-${index}`,
              modelId: `model-${index}`,
              variantCode: `MODEL-${index}-M`,
              sizeCode: 'M',
              colorCode: 'RED',
              dailyRentalPriceVnd: '100000',
              depositAmountVnd: '200000',
              model: { name },
              media: index === 3 ? [] : [{ mediaUrl: '/brand-mark.png', altText: name }],
            }),
          ),
        },
      },
    }),
  );
  await page.goto('/');

  const preview = page.locator('.catalog-photo-popover');
  for (const name of ['Mẫu bên trái', 'Mẫu ở giữa', 'Mẫu bên phải']) {
    const image = page.getByRole('img', { name, exact: true });
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
    const thumbnail = await image.boundingBox();
    if (!thumbnail) throw new Error('The thumbnail must be visible.');

    await image.hover();
    await expect(preview).toBeVisible();
    await expect(preview.locator('img')).toHaveCSS('object-fit', 'contain');
    const enlarged = await preview.boundingBox();
    if (!enlarged) throw new Error('The photo preview must be visible.');
    expect(enlarged.width).toBeGreaterThan(thumbnail.width);
    expect(enlarged.x).toBeGreaterThanOrEqual(0);
    expect(enlarged.y).toBeGreaterThanOrEqual(0);
    expect(enlarged.x + enlarged.width).toBeLessThanOrEqual(1440);
    expect(enlarged.y + enlarged.height).toBeLessThanOrEqual(900);
    const centerX = thumbnail.x + thumbnail.width / 2;
    expect(enlarged.x).toBeLessThan(centerX);
    expect(enlarged.x + enlarged.width).toBeGreaterThan(centerX);
    if (name === 'Mẫu ở giữa') {
      expect(enlarged.x + enlarged.width / 2).toBeCloseTo(centerX, 0);
    }
    expect(await image.boundingBox()).toEqual(thumbnail);

    // The centered preview must stay open under a stationary pointer.
    await page.waitForTimeout(250);
    await expect(preview).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(preview).toBeHidden();
    await page.waitForTimeout(220);
    await expect(preview).toBeHidden();
  }

  await page.getByRole('img', { name: 'Ảnh minh họa mẫu Mẫu thiếu ảnh', exact: true }).hover();
  await page.waitForTimeout(220);
  await expect(preview).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('img', { name: 'Mẫu bên trái', exact: true }).hover();
  await page.waitForTimeout(220);
  await expect(preview).toBeHidden();
});

test('shows a costume-specific empty state for an invalid model code', async ({ page }) => {
  await page.goto('/trang-phuc/ma-trang-phuc-khong-ton-tai');
  await expect(page.getByRole('heading', { name: 'Không tìm thấy trang phục' })).toBeVisible();
});

test('automatically selects a variant that is available for the requested rental period', async ({
  page,
}) => {
  const modelId = '00000000-0000-4000-8000-000000000101';
  const branchId = 'branch-q1';
  const variants = [
    {
      id: 'variant-l',
      modelId,
      variantCode: 'LINA-L-PINK',
      sizeCode: 'L',
      colorCode: 'PINK',
      dailyRentalPriceVnd: 320000,
      depositAmountVnd: 500000,
      model: { name: 'Áo dài Lina' },
    },
    {
      id: 'variant-m',
      modelId,
      variantCode: 'LINA-M-PINK',
      sizeCode: 'M',
      colorCode: 'PINK',
      dailyRentalPriceVnd: 320000,
      depositAmountVnd: 500000,
      model: { name: 'Áo dài Lina' },
    },
  ];
  const respond = (data: unknown) => ({ json: { success: true, data } });
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'catalog-auto-variant-token');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill(
      respond({
        id: 'customer-1',
        displayName: 'Khách thử',
        roles: [
          {
            roleCode: 'CUSTOMER',
            name: 'Khách hàng',
            actorGroup: 'CUSTOMER',
            branchId: null,
            permissions: [],
          },
        ],
      }),
    ),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill(
      respond({ items: [{ id: branchId, name: 'Chi nhánh Quận 1', status: 'ACTIVE' }] }),
    ),
  );
  await page.route('**/api/v1/public/catalog/variants?**', (route) =>
    route.fulfill(respond({ items: variants })),
  );
  await page.route('**/api/v1/public/catalog/availability/batch', (route) =>
    route.fulfill(
      respond([
        {
          variantId: 'variant-l',
          pickupBranchId: branchId,
          available: false,
          availableUnits: 0,
        },
        {
          variantId: 'variant-m',
          pickupBranchId: branchId,
          available: true,
          availableUnits: 2,
        },
      ]),
    ),
  );
  await page.route('**/api/v1/public/catalog/availability?**', (route) =>
    route.fulfill(
      respond({
        variantId: 'variant-m',
        pickupBranchId: branchId,
        available: true,
        availableUnits: 2,
      }),
    ),
  );

  await page.goto(`/trang-phuc/${modelId}?pickup=2028-04-05T10%3A00&returnAt=2028-04-06T10%3A00`);

  const variantButtons = page.locator('.variant-pills').getByRole('button');
  await expect(variantButtons.getByText(/^M ·/)).toHaveAttribute('aria-pressed', 'true');
  await expect(variantButtons.getByText(/^L ·/)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => new URL(page.url()).searchParams.get('variantCode')).toBe('LINA-M-PINK');
});

test('costume detail gives the branch selector the full rental form width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/trang-phuc/ao-dai-lina');
  const rental = page.locator('.feature-panel').filter({
    has: page.getByRole('heading', { name: 'Kiểm tra khoảng thuê', exact: true }),
  });
  const branch = rental.getByRole('combobox', { name: 'Chi nhánh', exact: true });
  const pickup = rental.getByRole('textbox', { name: 'Nhận', exact: true });
  const due = rental.getByRole('textbox', { name: 'Trả', exact: true });
  await expect(branch).toBeEnabled();

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const [branchBox, pickupBox, dueBox] = await Promise.all([
      branch.boundingBox(),
      pickup.boundingBox(),
      due.boundingBox(),
    ]);
    if (!branchBox || !pickupBox || !dueBox) throw new Error('The rental fields must be visible.');
    expect(branchBox.x).toBeCloseTo(pickupBox.x, 0);
    expect(branchBox.x + branchBox.width).toBeCloseTo(dueBox.x + dueBox.width, 0);
  }
});

test('restores branch and manually entered rental period after reload', async ({ page }) => {
  await page.goto('/trang-phuc/ao-dai-lina?pickup=2028-04-01T09%3A00&returnAt=2028-04-03T09%3A00');
  const branch = page
    .locator('.feature-panel')
    .filter({ has: page.getByRole('heading', { name: 'Kiểm tra khoảng thuê', exact: true }) })
    .getByRole('combobox', { name: 'Chi nhánh', exact: true });
  const pickup = page.getByRole('textbox', { name: 'Nhận', exact: true });
  const due = page.getByRole('textbox', { name: 'Trả', exact: true });
  await expect(pickup).toHaveValue('01/04/2028 09:00');

  await branch.selectOption('Chi nhánh Thủ Đức');
  await pickup.fill('05/04/2028 10:15');
  await due.fill('07/04/2028 16:30');
  const params = new URL(page.url()).searchParams;
  expect(params.get('branch')).toBe('Chi nhánh Thủ Đức');
  expect(params.get('pickup')).toContain('2028-04-05T10:15');
  expect(params.get('returnAt')).toContain('2028-04-07T16:30');

  await page.reload();
  await expect(branch).toHaveValue('Chi nhánh Thủ Đức');
  await expect(pickup).toHaveValue('05/04/2028 10:15');
  await expect(due).toHaveValue('07/04/2028 16:30');
  await due.clear();
  await expect.poll(() => new URL(page.url()).searchParams.get('returnAt')).toBe('');
  await page.reload();
  await expect(due).toHaveValue('');
});

test('flags reversed and equal dates at the return field before a public availability request', async ({
  page,
}) => {
  const requests: URL[] = [];
  const respond = (data: unknown) => ({ json: { success: true, data } });
  const modelId = '00000000-0000-4000-8000-000000000001';
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'catalog-test-token');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill(
      respond({
        id: 'customer-1',
        displayName: 'Khách thử',
        roles: [
          {
            roleCode: 'CUSTOMER',
            name: 'Khách hàng',
            actorGroup: 'CUSTOMER',
            branchId: null,
            permissions: [],
          },
        ],
      }),
    ),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill(respond({ items: [{ id: 'branch-1', name: 'Chi nhánh Quận 1' }] })),
  );
  await page.route('**/api/v1/public/catalog/variants?**', (route) =>
    route.fulfill(
      respond({
        items: [
          {
            id: 'variant-l',
            modelId,
            variantCode: 'LINA-L',
            sizeCode: 'L',
            colorCode: 'PINK',
            dailyRentalPriceVnd: 320000,
            depositAmountVnd: 500000,
            model: { name: 'Áo dài Lina' },
          },
          {
            id: 'variant-1',
            modelId,
            variantCode: 'LINA-M',
            sizeCode: 'M',
            colorCode: 'PINK',
            dailyRentalPriceVnd: 320000,
            depositAmountVnd: 500000,
            model: { name: 'Áo dài Lina' },
          },
        ],
      }),
    ),
  );
  await page.route('**/api/v1/public/catalog/availability?**', (route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill(respond({ available: true, availableUnits: 1 }));
  });

  await page.goto(
    '/trang-phuc/' + modelId + '?pickup=2028-04-05T10%3A00&returnAt=2028-04-04T10%3A00',
  );
  const sizeL = page.getByRole('button', { name: 'L · PINK', exact: true });
  const sizeM = page.getByRole('button', { name: 'M · PINK', exact: true });
  await expect(sizeL).toHaveAttribute('aria-pressed', 'true');
  await sizeM.click();
  await expect.poll(() => new URL(page.url()).searchParams.get('variantCode')).toBe('LINA-M');
  await page.reload();
  await expect(sizeM).toHaveAttribute('aria-pressed', 'true');
  await expect(sizeL).toHaveAttribute('aria-pressed', 'false');

  const due = page.getByRole('textbox', { name: 'Trả', exact: true });
  await expect(due).toHaveAccessibleDescription('Thời điểm trả phải sau thời điểm nhận.');
  await due.fill('05/04/2028 10:00');
  await expect(due).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Bắt đầu đặt thuê' })).toBeDisabled();
  expect(requests).toHaveLength(0);

  await due.fill('06/04/2028 10:00');
  await expect(due).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('Có sẵn theo lịch đã chọn', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  const query = requests[0].searchParams;
  expect(query.get('variantId')).toBe('variant-1');
  expect(query.get('pickupBranchId')).toBe('branch-1');
  expect(query.get('plannedStartAt')).toBe(new Date('2028-04-05T10:00').toISOString());
  expect(query.get('plannedDueAt')).toBe(new Date('2028-04-06T10:00').toISOString());
  await expect(page.getByRole('button', { name: 'Bắt đầu đặt thuê' })).toBeEnabled();

  const pickup = page.getByRole('textbox', { name: 'Nhận', exact: true });
  await pickup.fill('01/11/2020 10:00');
  await expect(pickup).toHaveAccessibleDescription('Thời điểm nhận đồ phải ở trong tương lai.');
  await expect(page.getByRole('button', { name: 'Bắt đầu đặt thuê' })).toBeDisabled();
  expect(requests).toHaveLength(1);
});

test('catalog also attaches the reversed-range message to the return field', async ({ page }) => {
  await page.goto('/');
  const pickup = page.getByRole('textbox', { name: 'Nhận đồ', exact: true });
  const due = page.getByRole('textbox', { name: 'Trả đồ', exact: true });
  await pickup.fill('05/04/2028 10:00');
  await due.fill('04/04/2028 10:00');
  await expect(due).toHaveAccessibleDescription('Thời điểm trả phải sau thời điểm nhận.');
  await due.fill('06/04/2028 10:00');
  await expect(due).toHaveAttribute('aria-invalid', 'false');
});
