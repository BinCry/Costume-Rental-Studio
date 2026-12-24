import { expect, test } from '@playwright/test';

test('the costume picker behaves the same on wide and narrow screens', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/dat-thue?costume=ao-dai-lina');
    const picker = page.getByRole('complementary', { name: 'Trang phục thuê' });
    await expect(picker.locator('.booking-costume')).toHaveCount(0);
    await picker.getByRole('button', { name: 'Thêm trang phục', exact: true }).click();
    await expect(picker.locator('.booking-costume').first()).toBeVisible();
    await picker.getByRole('button', { name: 'Thu gọn', exact: true }).click();
    await expect(picker.locator('.booking-costume')).toHaveCount(0);
    await page.getByRole('button', { name: '← Về trang phục vừa xem' }).click();
    await expect(page).toHaveURL(/\/trang-phuc\/ao-dai-lina/);
  }
});

test('the quantity field can be cleared and retyped without a stuck zero', async ({ page }) => {
  await page.goto('/dat-thue');
  const quantity = page.getByRole('spinbutton', { name: 'Số bộ' }).first();
  await quantity.press('End');
  await quantity.press('Backspace');
  await expect(quantity).toHaveValue('');
  await page.getByRole('button', { name: 'Xem báo giá', exact: true }).click();
  await expect(quantity).toHaveAccessibleDescription('Nhập số bộ.');
  await expect(page.getByText('Chưa thể tiếp tục')).toHaveCount(0);
  await quantity.pressSequentially('10');
  await expect(quantity).toHaveValue('10');
});

test('the calendar picks a date and time', async ({ page }) => {
  await page.goto('/?pickup=2028-04-05T10:00&returnAt=2028-04-08T10:00');
  await page.getByRole('button', { name: 'Chọn ngày giờ cho Nhận đồ' }).click();
  const calendar = page.getByRole('dialog', { name: 'Lịch: Nhận đồ' });
  await expect(calendar.getByRole('button', { name: '05/04/2028' })).toBeFocused();
  await calendar.getByRole('button', { name: '06/04/2028' }).click();
  await calendar.getByRole('combobox', { name: 'Giờ' }).selectOption('14');
  await calendar.getByRole('button', { name: 'Xong' }).click();
  await expect(calendar).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Nhận đồ', exact: true })).toHaveValue(
    '06/04/2028 14:00',
  );
});

test('a customer can remove one size or remove and reselect a costume on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/dat-thue');
  await expect(page.getByRole('heading', { name: 'Gửi yêu cầu thuê' })).toBeVisible();

  const selectedCostume = page.locator('.booking-costume[aria-pressed="true"]').first();
  const summary = page.locator('.booking-mobile-summary > summary');
  await expect(selectedCostume).toBeVisible();
  await expect(summary).toContainText('1 bộ đã chọn');
  const selectedCostumeLabel = await selectedCostume.getAttribute('aria-label');
  const costumeName = selectedCostumeLabel?.replace(/^Bỏ /, '').replace(/ khỏi yêu cầu thuê$/, '');
  expect(costumeName).toBeTruthy();

  const sizes = page.getByRole('group', { name: costumeName, exact: true });
  const firstSize = sizes.getByLabel('Size / màu · dòng 1');
  const initialSize = await firstSize.inputValue();
  await sizes.getByRole('button', { name: /Thêm size\/màu/ }).click();
  await expect(summary).toContainText('2 bộ đã chọn');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(321);
  await sizes.getByRole('button', { name: /^Xóa / }).last().click();
  await expect(firstSize).toHaveValue(initialSize);
  await expect(sizes.getByLabel('Size / màu · dòng 2')).toHaveCount(0);
  await expect(selectedCostume).toHaveAttribute('aria-pressed', 'true');

  await selectedCostume.click();
  const deselectedCostume = page.getByRole('button', {
    name: `Thêm ${costumeName} vào yêu cầu thuê`,
    exact: true,
  });
  await expect(deselectedCostume).toHaveAttribute('aria-pressed', 'false');
  await expect(summary).toHaveCount(0);

  await deselectedCostume.click();
  await expect(
    page.getByRole('button', { name: `Bỏ ${costumeName} khỏi yêu cầu thuê`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(summary).toContainText('1 bộ đã chọn');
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
