import { expect, test } from '@playwright/test';

const modelId = '00000000-0000-4000-8000-000000000101';
const detailPath = `/trang-phuc/${modelId}`;
const reviewsUrl = `**/api/v1/reviews/catalog/${modelId}?**`;
const ok = (data: unknown) => ({ json: { success: true, data } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('costume-rental.access-token', 'product-reviews-test-token');
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill(
      ok({
        id: 'customer-1',
        displayName: 'Khách thử',
        roles: [{ roleCode: 'CUSTOMER', actorGroup: 'CUSTOMER', permissions: [] }],
      }),
    ),
  );
  await page.route('**/api/v1/public/branches**', (route) =>
    route.fulfill(ok({ items: [{ id: 'branch-1', name: 'Chi nhánh Quận 1' }] })),
  );
  await page.route('**/api/v1/public/catalog/variants?**', (route) =>
    route.fulfill(
      ok({
        items: [
          {
            id: 'variant-1',
            modelId,
            model: { name: 'Áo dài Lina' },
            variantCode: 'LINA-M',
            sizeCode: 'M',
            colorCode: 'Hồng',
            dailyRentalPriceVnd: 320000,
            depositAmountVnd: 500000,
          },
        ],
      }),
    ),
  );
});

test('the review form keeps its fields and actions within a 320px viewport', async ({ page }) => {
  const orderCode = 'ORD-REVIEW-001';
  const orderId = '00000000-0000-4000-8000-000000000102';
  const returnedAt = '2026-11-24T10:00:00Z';
  const variant = {
    id: 'variant-1',
    variantCode: 'LINA-M',
    sizeCode: 'M',
    colorCode: 'Hồng',
    model: { id: modelId, name: 'Áo dài Lina thêu tay dành cho lễ cưới và sự kiện đặc biệt' },
  };
  await page.route('**/api/v1/customers/me', (route) =>
    route.fulfill(ok({ customerCode: 'CUST-001' })),
  );
  await page.route('**/api/v1/rentals/orders**', (route) =>
    route.fulfill(
      ok({
        items: [
          {
            id: orderId,
            orderCode,
            status: 'COMPLETED',
            returnedAt,
            plannedStartAt: '2026-11-23T10:00:00Z',
            plannedDueAt: returnedAt,
            items: [{ id: 'item-1', variantId: variant.id, variant }],
            payments: [],
          },
        ],
      }),
    ),
  );
  await page.route(`**/api/v1/reviews/orders/${orderId}/eligibility`, (route) =>
    route.fulfill(ok({ orderId, orderCode, returnedAt, items: [{ variant, review: null }] })),
  );

  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(`/don-cua-toi/${orderCode}`);
  const write = page.getByRole('button', { name: 'Viết đánh giá', exact: true });
  await write.click();
  const dialog = page.getByRole('dialog', { name: 'Đánh giá trang phục' });
  const content = dialog.getByRole('region', { name: 'Nội dung chi tiết' });
  await expect(dialog.getByRole('radio', { name: '5 sao' })).toBeInViewport();
  const save = dialog.getByRole('button', { name: 'Lưu đánh giá' });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  expect(await content.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  );
  await page.keyboard.press('Escape');
  await expect(write).toBeFocused();
});

test('product without reviews shows a compact message without filters', async ({ page }) => {
  await page.route(reviewsUrl, (route) =>
    route.fulfill(
      ok({
        items: [],
        summary: { average: 0, count: 0, distribution: [] },
        pagination: { page: 1, pageSize: 8, totalItems: 0, totalPages: 1 },
      }),
    ),
  );
  const section = page.getByRole('region', { name: 'Đánh giá từ khách thuê' });
  await page.goto(detailPath);
  await expect(section.getByRole('status')).toHaveText('Chưa có đánh giá.');
  await expect(section.getByRole('group', { name: 'Lọc theo số sao' })).toHaveCount(0);

  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await section.boundingBox();
    expect(box?.height).toBeLessThan(120);
  }
});

test('review filters align and stay usable when a filter returns no results', async ({ page }) => {
  const summary = { average: 5, count: 1, distribution: [{ stars: 5, count: 1 }] };
  const review = {
    id: 'review-1',
    stars: 5,
    content: 'Vải mềm và đúng size.',
    authorName: 'Khách thuê',
    createdAt: '2026-11-24T10:00:00Z',
    variant: { variantCode: 'LINA-M', sizeCode: 'M', colorCode: 'Hồng' },
    media: [],
  };
  let finishFiltering: (() => void) | undefined;
  const filtering = new Promise<void>((resolve) => {
    finishFiltering = resolve;
  });
  await page.route(reviewsUrl, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('rating') === '5') await filtering;
    const items = query.has('rating') || query.has('hasPhotos') ? [] : [review];
    await route.fulfill(
      ok({
        items,
        summary,
        pagination: { page: 1, pageSize: 8, totalItems: items.length, totalPages: 1 },
      }),
    );
  });
  const section = page.getByRole('region', { name: 'Đánh giá từ khách thuê' });
  const filter = section.getByRole('group', { name: 'Lọc theo số sao' });
  const stars = filter.getByRole('button', { name: /^5 sao/ });
  const emptyStars = filter.getByRole('button', { name: /, 0 đánh giá$/ }).first();
  const photoLabel = section.getByText('Có ảnh', { exact: true });
  const photos = section.getByRole('checkbox', { name: 'Có ảnh' });
  const article = section.getByRole('article');
  await page.goto(detailPath);
  await expect(article).toContainText(review.content);

  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const [sectionBox, filterBox, photosBox] = await Promise.all([
      section.boundingBox(),
      filter.boundingBox(),
      photoLabel.boundingBox(),
    ]);
    if (!sectionBox || !filterBox || !photosBox) throw new Error('Review filters must be visible.');
    expect(filterBox.width).toBeLessThanOrEqual(360);
    expect(photosBox.height).toBeGreaterThanOrEqual(44);
    expect(photosBox.x + photosBox.width).toBeLessThan(sectionBox.x + sectionBox.width);
    expect(await section.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }

  await expect(emptyStars).toBeDisabled();
  await photos.check();
  await expect(section.getByRole('status')).toHaveText('Không có đánh giá phù hợp.');
  try {
    await stars.click();
    await expect(section.getByRole('status')).toHaveText('Đang tải đánh giá…');
    await expect(stars).toBeFocused();
    await expect(photos).toBeChecked();
    await expect(section.getByText('1 đánh giá', { exact: true })).toBeVisible();
  } finally {
    finishFiltering?.();
  }

  await expect(section.getByRole('status')).toHaveText('Không có đánh giá phù hợp.');
  await section.getByRole('button', { name: 'Xóa bộ lọc' }).click();
  await expect(stars).toHaveAttribute('aria-pressed', 'false');
  await expect(photos).not.toBeChecked();
  await expect(article).toContainText(review.content);
});
