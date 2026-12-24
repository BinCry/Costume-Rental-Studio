import { expect, test } from '@playwright/test';

// Build the standalone Try-On app into apps/web/public/try-on before running this spec locally.
test('opens the Try-On menu on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/try-on/index.html');
  const links = page.locator('#studio-navigation');
  await expect(links).toBeHidden();
  await page.locator('[aria-controls="studio-navigation"]').click();
  await expect(links).toBeVisible();
  await expect(links.getByRole('link', { name: 'Giỏ thuê' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(links).toBeHidden();
});
