import { expect, test } from '@playwright/test';

test('guest discovers a costume and opens its detail page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Studio Trang Phục/i);
  await expect(page.getByRole('heading', { name: 'Bộ sưu tập trang phục' })).toBeVisible();

  const firstCostume = page.getByRole('link', { name: 'Xem chi tiết' }).first();
  await expect(firstCostume).toBeVisible();
  await firstCostume.click();
  await expect(page).toHaveURL(/\/trang-phuc\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Chọn size / màu' })).toBeVisible();
});

test('public catalog stays usable at phone width without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bộ sưu tập trang phục' })).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
  await expect(page.getByRole('link', { name: 'Xem chi tiết' }).first()).toBeVisible();
});

test('guest can open the rental estimate before account access', async ({ page }) => {
  await page.goto('/trang-phuc/ao-dai-lina');
  await page.getByRole('button', { name: 'Thuê ngay', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Gửi yêu cầu thuê' })).toBeVisible();
  await expect(page.locator('.confirm-summary')).toContainText('Tổng dự kiến');
});
