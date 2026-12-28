import { expect, test } from '@playwright/test';

for (const advance of [false, true]) {
  test(
    advance
      ? 'customer reserves online and returns from checkout with a credited deposit'
      : 'customer can follow a rental request, then pay the deposit after confirmation',
    async ({ page, context, baseURL }) => {
      const branch = { id: 'branch-1', name: 'Studio Quận 1', branchCode: 'HCM-Q1' };
      const customer = {
        id: 'customer-1',
        customerCode: 'CUST-001',
        displayName: 'Khách thử nghiệm',
        email: 'customer@example.test',
        phone: '0900000000',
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
      const variant = {
        id: 'variant-1',
        modelId: 'model-1',
        variantCode: 'AO-DAI-M-RED',
        sizeCode: 'M',
        colorCode: 'RED',
        dailyRentalPriceVnd: '25000',
        depositAmountVnd: '50000',
        model: {
          id: 'model-1',
          name: 'Áo dài mẫu',
          category: { id: 'category-1', name: 'Áo dài' },
        },
      };
      const largeVariant = {
        ...variant,
        id: 'variant-2',
        variantCode: 'AO-DAI-L-RED',
        sizeCode: 'L',
        dailyRentalPriceVnd: '50000',
        depositAmountVnd: '200000',
      };
      const extraLargeVariant = {
        ...largeVariant,
        id: 'variant-3',
        variantCode: 'AO-DAI-XL-RED',
        sizeCode: 'XL',
      };
      const orderedVariants = [variant, variant, largeVariant];
      const expectedItems = orderedVariants.map(({ id }) => ({ variantId: id, accessories: [] }));
      const totalDeposit = '300000';
      const dateIn = (days: number) =>
        new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const pickup = `${dateIn(5)}T10:00`;
      const returnAt = `${dateIn(7)}T10:00`;
      const orderId = '00000000-0000-4000-8000-000000000001';
      const orderCode = 'E2E-COC-001';
      const checkoutUrl = 'https://payos.example.test/checkout/deposit';
      const paymentPath = `/api/v1/payments/orders/${orderId}`;
      const advanceAmount = '75000';
      const paidAmount = advance ? advanceAmount : totalDeposit;
      const holdUntil = new Date(Date.now() + 15 * 60_000).toISOString();
      const checkoutRequests: unknown[] = [];
      let orderStatus: string | undefined;
      let paymentStatus: 'PENDING' | 'SUCCEEDED' | undefined;
      let providerPaid = false;
      const payment = () => ({
        id: 'deposit-1',
        purpose: 'DEPOSIT',
        method: 'PAYMENT_GATEWAY',
        status: paymentStatus,
        amountVnd: paidAmount,
        checkoutUrl,
      });
      const payments = () => (paymentStatus ? [payment()] : []);
      const order = () => ({
        id: orderId,
        orderCode,
        status: orderStatus,
        advanceDepositVnd: advance ? advanceAmount : undefined,
        depositHoldUntil: orderStatus === 'PENDING_DEPOSIT' ? holdUntil : null,
        version: orderStatus === 'CONFIRMED' ? 2 : 1,
        plannedStartAt: new Date(pickup).toISOString(),
        plannedDueAt: new Date(returnAt).toISOString(),
        pickupBranch: branch,
        items: orderedVariants.map((selected, index) => ({
          id: `item-${index + 1}`,
          variantId: selected.id,
          variant: selected,
          billableDays: 2,
          unitDailyPriceVnd: selected.dailyRentalPriceVnd,
          unitDepositVnd: selected.depositAmountVnd,
        })),
        payments: payments(),
      });
      const responses: Record<string, () => unknown> = {
        '/api/v1/auth/me': () => customer,
        '/api/v1/customers/me': () => customer,
        '/api/v1/cart': () => ({
          version: 1,
          pickupBranchId: branch.id,
          pickupBranchName: branch.name,
          plannedStartAt: new Date(pickup).toISOString(),
          plannedDueAt: new Date(returnAt).toISOString(),
          items: (orderStatus ? [] : [variant, largeVariant]).map((item, index) => ({
            variantId: item.id,
            variantCode: item.variantCode,
            modelId: item.modelId,
            modelName: item.model.name,
            sizeCode: item.sizeCode,
            colorCode: item.colorCode,
            quantity: 2 - index,
            active: true,
          })),
        }),
        '/api/v1/public/rental-estimate': () => responses['/api/v1/rentals/quotes'](),
        '/api/v1/public/branches': () => ({ items: [branch] }),
        '/api/v1/public/catalog/variants': () => ({
          items: [variant, largeVariant, extraLargeVariant],
        }),
        '/api/v1/rentals/quotes': () => ({
          quoteExpiresAt: `${dateIn(1)}T14:00:00Z`,
          policy: { id: 'policy-1', versionCode: 'E2E', billingDayMode: 'ROLLING_24_HOURS' },
          period: { billableDays: 2 },
          items: [
            {
              variantId: variant.id,
              dailyRentalPriceVnd: variant.dailyRentalPriceVnd,
              depositAmountVnd: variant.depositAmountVnd,
              rentalAmountVnd: '100000',
              availableUnits: 2,
            },
            {
              variantId: largeVariant.id,
              dailyRentalPriceVnd: largeVariant.dailyRentalPriceVnd,
              depositAmountVnd: largeVariant.depositAmountVnd,
              rentalAmountVnd: '100000',
              availableUnits: 1,
            },
          ],
          subtotalVnd: '200000',
          discountVnd: '0',
          rentalAmountVnd: '200000',
          depositVnd: totalDeposit,
          advanceDepositVnd: advance ? advanceAmount : undefined,
          totalDueVnd: '500000',
          available: true,
        }),
        '/api/v1/rentals/orders': () => ({ items: orderStatus ? [order()] : [] }),
        [paymentPath]: payments,
        [`${paymentPath}/summary`]: () => ({
          orderId,
          status: orderStatus,
          rental: { dueVnd: '200000', paidVnd: '0', remainingVnd: '200000' },
          deposit: {
            dueVnd: totalDeposit,
            paidVnd: paymentStatus === 'SUCCEEDED' ? paidAmount : '0',
          },
          extra: { dueVnd: '0', paidVnd: '0', remainingVnd: '0' },
          onlineCheckouts:
            !advance && paymentStatus === 'PENDING'
              ? [{ id: 'deposit-1', purpose: 'DEPOSIT', amountVnd: paidAmount }]
              : [],
        }),
      };
      await page.route('**/api/v1/**', (route) => {
        const { pathname } = new URL(route.request().url());
        const json = (data: unknown, status = 200) =>
          route.fulfill({ status, json: { success: true, data } });
        if (pathname === '/api/v1/rentals/quotes') {
          const body = route.request().postDataJSON() as { items: unknown };
          expect(body.items).toEqual(expectedItems);
        }
        if (pathname === '/api/v1/rentals/orders' && route.request().method() === 'POST') {
          const body = route.request().postDataJSON() as {
            items: unknown;
            onlineDeposit?: boolean;
            fromCart?: boolean;
            expectedQuote: { advanceDepositVnd?: number };
          };
          expect(body.items).toEqual(expectedItems);
          expect(body.fromCart).toBe(true);
          expect(body.onlineDeposit).toBe(advance ? true : undefined);
          if (advance) expect(body.expectedQuote.advanceDepositVnd).toBe(75_000);
          orderStatus = advance ? 'PENDING_DEPOSIT' : 'PENDING_CONFIRMATION';
          return json(order(), 201);
        }
        if (pathname === `${paymentPath}/checkout`) {
          checkoutRequests.push(route.request().postDataJSON());
          expect(orderStatus).toBe(advance ? 'PENDING_DEPOSIT' : 'CONFIRMED');
          paymentStatus = 'PENDING';
          return json({ payment: payment(), checkoutUrl }, 201);
        }
        if (pathname === `${paymentPath}/checkouts/reconcile`) {
          const { action } = route.request().postDataJSON() as { action: string };
          if (action === 'CANCEL') paymentStatus = undefined;
          return json(responses[`${paymentPath}/summary`]());
        }
        if (pathname === `${paymentPath}/advance-deposit/refresh`) {
          expect(advance && providerPaid).toBe(true);
          paymentStatus = 'SUCCEEDED';
          orderStatus = 'CONFIRMED';
          return json(responses[`${paymentPath}/summary`]());
        }
        const response = responses[pathname];
        return response ? json(response()) : route.fulfill({ status: 404 });
      });
      const returnUrl = new URL(`/don-cua-toi/${orderCode}?checkout=return`, baseURL);
      await context.route(checkoutUrl, (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<h1>Trang thanh toán thử</h1><a href="${returnUrl.href}">Về Studio</a>`,
        }),
      );

      await page.addInitScript(() =>
        sessionStorage.setItem('costume-rental.access-token', 'e2e-customer-token'),
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/gio-thue');
      await expect(page.getByText('3 bộ', { exact: false }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Đặt thuê (3)', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Trang phục · 3 bộ' })).toBeVisible();
      const estimate = page.locator('.confirm-summary');
      await expect(estimate.getByText('Tiền thuê', { exact: true })).toBeVisible();
      await expect(estimate.getByText('Tiền cọc (hoàn lại)', { exact: true })).toBeVisible();
      await page.getByLabel('Tên liên hệ', { exact: true }).fill(customer.displayName);
      await page.getByLabel('Số điện thoại', { exact: true }).fill(customer.phone);
      if (advance) {
        await page.setViewportSize({ width: 320, height: 720 });
        await expect(
          estimate.getByText('Cọc giữ chỗ (trả ngay, nằm trong tiền cọc)', { exact: true }),
        ).toBeVisible();
        await expect(estimate.getByText('425.000 đ', { exact: true })).toBeVisible();
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(321);
        await page.getByRole('button', { name: 'Đặt cọc 75.000 đ', exact: true }).click();
        await expect(page).toHaveURL(checkoutUrl);
        await expect(page.getByRole('heading', { name: 'Trang thanh toán thử' })).toBeVisible();
        expect(context.pages()).toHaveLength(1);
        expect(checkoutRequests).toEqual([
          {
            purpose: 'DEPOSIT',
            amountVnd: advanceAmount,
            idempotencyKey: `booking-deposit:${orderId}`,
          },
        ]);
        providerPaid = true;
        await page.getByRole('link', { name: 'Về Studio' }).click();
        await expect(page).toHaveURL(returnUrl.href);
        await expect(page.getByText('Đã đặt cọc', { exact: true })).toBeVisible();
        await expect(
          page.getByText(/Đã thanh toán 75\.000\sđ · Còn lại 225\.000\sđ/),
        ).toBeVisible();
        await expect(
          page.getByText(/Cọc giữ chỗ 75\.000\sđ: đã trả\. Cọc còn lại 225\.000\sđ/),
        ).toBeVisible();
        return;
      }
      await expect(page.getByText('Chưa cần thanh toán', { exact: false })).toBeVisible();
      await page.getByRole('button', { name: 'Gửi yêu cầu thuê', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Yêu cầu đã được tạo' })).toBeVisible();
      await page.getByRole('button', { name: 'Theo dõi yêu cầu' }).click();
      await expect(page).toHaveURL(`/don-cua-toi/${orderCode}`);

      const panel = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Thanh toán', exact: true }) });
      const update = panel.getByRole('button', { name: 'Cập nhật trạng thái', exact: true });
      const depositRow = panel.locator('.customer-payment-row').filter({ hasText: 'Tiền cọc' });
      const depositButton = depositRow.getByRole('button', { name: 'Đặt cọc online', exact: true });
      await expect(depositButton).toHaveCount(0);
      expect(checkoutRequests).toHaveLength(0);
      await expect(update).toBeVisible();
      await expect(
        panel.getByText('Thanh toán sau khi Studio xác nhận', { exact: true }),
      ).toBeVisible();

      orderStatus = 'CONFIRMED';
      await page.setViewportSize({ width: 320, height: 720 });
      await update.click();
      await expect(depositRow).toContainText('300.000');
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(321);
      await depositButton.click();
      const checkout = depositRow.getByRole('link', { name: 'Mở cổng thanh toán', exact: true });
      await expect(checkout).toHaveAttribute('href', checkoutUrl);
      expect(checkoutRequests).toEqual([
        { purpose: 'DEPOSIT', amountVnd: '300000', idempotencyKey: expect.any(String) },
      ]);

      const popupPromise = page.waitForEvent('popup');
      await checkout.click();
      const popup = await popupPromise;
      await expect(popup.getByRole('heading', { name: 'Trang thanh toán thử' })).toBeVisible();
      await popup.close();
      await expect(depositRow.getByText('Chờ thanh toán', { exact: true })).toBeVisible();
      await expect(depositButton).toHaveCount(0);

      await update.click();
      await depositRow.getByRole('button', { name: 'Hủy link này', exact: true }).click();
      await expect(depositRow.getByText('Chưa thanh toán', { exact: true })).toBeVisible();
      await expect(checkout).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(321);
      await depositButton.click();
      await expect(checkout).toBeVisible();

      paymentStatus = 'SUCCEEDED';
      await update.click();
      await expect(depositRow.getByText('Đã thanh toán đủ', { exact: true })).toBeVisible();
      await expect(checkout).toHaveCount(0);
      expect(checkoutRequests).toHaveLength(2);
    },
  );
}
