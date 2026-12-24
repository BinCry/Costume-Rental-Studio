import { expect, test, type Page } from '@playwright/test';

const branches = [
  { id: 'branch-1', name: 'Studio Quận 1', branchCode: 'Q1', address: '1 Lê Lợi' },
  { id: 'branch-2', name: 'Studio Quận 3', branchCode: 'Q3', address: '3 Võ Văn Tần' },
];
const modelIdOf = (number: number) => `00000000-0000-4000-8000-00000000000${number}`;
const makeVariant = (number: number, name: string) => ({
  id: `variant-${number}`,
  modelId: modelIdOf(number),
  variantCode: `CODE-${number}`,
  sizeCode: 'M',
  colorCode: 'RED',
  status: 'ACTIVE',
  dailyRentalPriceVnd: '100000',
  depositAmountVnd: '200000',
  model: { id: modelIdOf(number), name, category: { id: 'category-1', name: 'Áo dài' } },
});
const lina = makeVariant(1, 'Áo dài Lina');
const mai = makeVariant(2, 'Áo dài Mai');
const old = makeVariant(3, 'Áo dài Cũ');
const linaRetired = { ...lina, id: 'variant-4', variantCode: 'CODE-4', sizeCode: 'S' };
const dateIn = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10) + 'T10:00';
const period = { pickup: dateIn(5), returnAt: dateIn(7) };
const later = { pickup: dateIn(10), returnAt: dateIn(12) };
const iso = (value: string) => new Date(value).toISOString();

interface StoredCart {
  version: number;
  schedule: { pickupBranchId: string; plannedStartAt: string; plannedDueAt: string } | null;
  items: { variantId: string; quantity: number }[];
}
interface Options {
  carts?: Record<string, StoredCart>;
  role?: 'CUSTOMER' | 'SALES_STAFF';
  signedIn?: boolean;
}

const storedCart = (items: StoredCart['items'], dates = period): StoredCart => ({
  version: 1,
  schedule: {
    pickupBranchId: 'branch-1',
    plannedStartAt: iso(dates.pickup),
    plannedDueAt: iso(dates.returnAt),
  },
  items,
});

/** A small in-memory studio so the tests see the same cart rules as the real API. */
async function mockStudio(page: Page, options: Options = {}) {
  const role = options.role ?? 'CUSTOMER';
  const studio = {
    userId: 'customer-1',
    carts: options.carts ?? {},
    cartFails: 0,
    orderFails: false,
    freeUnits: 5,
    saveDelay: 0,
    orderBody: {} as { fromCart?: boolean },
    merges: [] as unknown[],
    calls: [] as string[],
    ordered: [] as string[],
  };
  const all = [lina, mai, old, linaRetired];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    const body = (method === 'GET' ? {} : (request.postDataJSON() ?? {})) as Record<string, never>;
    const json = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { success: true, data } });
    const fail = (status: number, code: string) =>
      route.fulfill({ status, json: { success: false, error: { code, message: code } } });

    if (path.startsWith('/cart')) {
      studio.calls.push(`${method} ${path}`);
      if (studio.cartFails) return fail(studio.cartFails, 'NOT_FOUND');
      const cart = (studio.carts[studio.userId] ??= { version: 0, schedule: null, items: [] });
      const input = body as unknown as Partial<StoredCart> & {
        expectedVersion: number;
        variantId: string;
        quantity: number;
        mode: string;
      };
      if (method === 'PUT') {
        await new Promise((resolve) => setTimeout(resolve, studio.saveDelay));
        if (input.expectedVersion !== cart.version) return fail(409, 'CART_CHANGED');
        cart.items = input.items!;
        cart.schedule = input.schedule!;
      } else if (path === '/cart/items') {
        const existing = cart.items.find((item) => item.variantId === input.variantId);
        if (!existing) cart.items.push({ variantId: input.variantId, quantity: input.quantity });
        else if (input.mode === 'ADD') existing.quantity += input.quantity;
        cart.schedule = input.schedule ?? cart.schedule;
      } else if (path === '/cart/merge') {
        studio.merges.push(body);
        for (const item of input.items!) {
          const existing = cart.items.find((entry) => entry.variantId === item.variantId);
          if (existing) existing.quantity = Math.max(existing.quantity, item.quantity);
          else cart.items.push(item);
        }
        cart.schedule = input.schedule ?? cart.schedule;
      }
      if (method !== 'GET') cart.version += 1;
      const view = {
        version: cart.version,
        pickupBranchId: cart.schedule?.pickupBranchId ?? null,
        pickupBranchName:
          branches.find((branch) => branch.id === cart.schedule?.pickupBranchId)?.name ?? null,
        plannedStartAt: cart.schedule?.plannedStartAt ?? null,
        plannedDueAt: cart.schedule?.plannedDueAt ?? null,
        items: cart.items.map(({ variantId, quantity }) => {
          const variant = all.find((entry) => entry.id === variantId)!;
          return {
            variantId,
            quantity,
            variantCode: variant.variantCode,
            modelId: variant.modelId,
            modelName: variant.model.name,
            sizeCode: variant.sizeCode,
            colorCode: variant.colorCode,
            active: variant !== old && variant !== linaRetired,
          };
        }),
      };
      return json(path === '/cart/merge' ? { cart: view, skipped: [] } : view);
    }
    const customer = {
      id: studio.userId,
      customerCode: studio.userId,
      displayName: 'Khách thử',
      email: 'customer@example.test',
      phone: '0900000000',
      employee: role === 'CUSTOMER' ? null : { employmentStatus: 'ACTIVE' },
      roles: [
        {
          roleCode: role,
          name: role,
          actorGroup: role === 'CUSTOMER' ? 'CUSTOMER' : 'STAFF',
          branchId: role === 'CUSTOMER' ? null : 'branch-1',
          permissions: [],
        },
      ],
    };
    if (path === '/auth/me' || path === '/customers/me') return json(customer);
    if (path === '/auth/logout') return json({});
    if (path === '/public/branches') return json({ items: branches });
    if (path === '/public/catalog/variants') {
      const modelId = new URL(request.url()).searchParams.get('modelId');
      return json({ items: [lina, mai].filter((item) => !modelId || item.modelId === modelId) });
    }
    if (path === '/public/catalog/availability')
      return json({
        variantId: 'x',
        pickupBranchId: 'branch-1',
        available: true,
        availableUnits: 5,
      });
    if (path === '/public/catalog/availability/batch')
      return json(
        (body as unknown as { variantIds: string[] }).variantIds.map((variantId) => ({
          variantId,
          pickupBranchId: 'branch-1',
          available: studio.freeUnits > 0,
          availableUnits: studio.freeUnits,
        })),
      );
    if (path === '/rentals/quotes' || path === '/public/rental-estimate') {
      const ids = (body as unknown as { items: { variantId: string }[] }).items.map(
        (item) => item.variantId,
      );
      return json({
        quoteExpiresAt: iso(dateIn(1)),
        policy: { id: 'policy-1', versionCode: 'E2E', billingDayMode: 'ROLLING_24_HOURS' },
        period: { billableDays: 2 },
        items: [...new Set(ids)].map((variantId) => ({
          variantId,
          dailyRentalPriceVnd: '100000',
          depositAmountVnd: '200000',
          rentalAmountVnd: String(ids.filter((id) => id === variantId).length * 200000),
          availableUnits: 5,
        })),
        subtotalVnd: String(ids.length * 200000),
        discountVnd: '0',
        rentalAmountVnd: String(ids.length * 200000),
        depositVnd: String(ids.length * 200000),
        totalDueVnd: String(ids.length * 400000),
        available: true,
      });
    }
    if (path === '/rentals/orders' && method === 'POST') {
      if (studio.orderFails) return fail(422, 'CUSTOMER_NOT_FOUND');
      studio.ordered = (body as unknown as { items: { variantId: string }[] }).items.map(
        (item) => item.variantId,
      );
      studio.orderBody = body;
      const cart = studio.carts[studio.userId];
      if (cart && studio.orderBody.fromCart) {
        cart.items = cart.items.filter((item) => !studio.ordered.includes(item.variantId));
        cart.version += 1;
      }
      return json(
        {
          id: '00000000-0000-4000-8000-000000000001',
          orderCode: 'E2E-CART-1',
          status: 'PENDING_CONFIRMATION',
          version: 1,
          items: studio.ordered.map((variantId, index) => ({ id: `item-${index}`, variantId })),
        },
        201,
      );
    }
    return route.fulfill({ status: 404 });
  });
  if (options.signedIn !== false)
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('signed-out'))
        sessionStorage.setItem('costume-rental.access-token', 'cart-test-token');
    });
  return studio;
}

const openDetail = (page: Page, variant: typeof lina, dates = period, branch = branches[0].name) =>
  page.goto(
    `/trang-phuc/${variant.modelId}?${new URLSearchParams({ branch, ...dates, variantCode: variant.variantCode })}`,
  );
const cartLink = (page: Page, units: number) =>
  page.getByRole('link', { name: `Giỏ thuê, ${units} bộ`, exact: true });
const addToCart = (page: Page) =>
  page.getByRole('button', { name: 'Thêm vào giỏ', exact: true }).click();
const rentNow = (page: Page) =>
  page.getByRole('button', { name: 'Thuê ngay', exact: true }).click();
const row = (page: Page, name: string) =>
  page.getByRole('group', { name: `${name} · M / Đỏ`, exact: true });
const units = (page: Page, name: string) =>
  row(page, name).getByRole('spinbutton', { name: 'Số bộ' });
const checkout = (page: Page, count: number) =>
  page.getByRole('button', { name: `Đặt thuê (${count})`, exact: true });
const send = (page: Page) => page.getByRole('button', { name: 'Gửi yêu cầu thuê', exact: true });
const twoCostumes = () => ({
  'customer-1': storedCart([
    { variantId: lina.id, quantity: 1 },
    { variantId: mai.id, quantity: 1 },
  ]),
});

test('two costumes added from their pages are sent as one order', async ({ page }) => {
  const studio = await mockStudio(page);
  await openDetail(page, lina);
  await addToCart(page);
  await expect(page.getByText('Đã thêm vào giỏ. Giỏ có 1 bộ.')).toBeVisible();
  await openDetail(page, mai);
  await addToCart(page);
  await expect(cartLink(page, 2)).toBeVisible();
  await page.reload();
  await cartLink(page, 2).click();
  await expect(page).toHaveURL(/\/gio-thue$/);
  await expect(row(page, lina.model.name)).toContainText('100.000');
  // Kept for later: no schedule is needed until the customer wants to rent.
  expect(studio.carts['customer-1'].schedule).toBeNull();
  await expect(page.locator('.cart-total')).toContainText('Chọn lịch để xem tiền thuê');
  await expect(checkout(page, 2)).toHaveCount(0);
  await page.getByRole('button', { name: 'Chọn lịch thuê' }).click();
  await expect(page.getByLabel('Chi nhánh nhận và trả')).toBeFocused();
  await page.getByRole('button', { name: 'Lưu lịch' }).click();
  await expect(row(page, mai.model.name)).toContainText('Còn 5 bộ theo lịch này');
  await expect(page.locator('.cart-total')).toContainText('400.000');
  await checkout(page, 2).click();
  await expect(page.getByRole('heading', { name: 'Trang phục · 2 bộ' })).toBeVisible();

  studio.orderFails = true;
  await send(page).click();
  await expect(page.locator('.booking-issue')).toBeVisible();
  await expect(cartLink(page, 2)).toBeVisible();

  studio.orderFails = false;
  await send(page).click();
  await expect(page.getByRole('heading', { name: 'Yêu cầu đã được tạo' })).toBeVisible();
  expect(studio.ordered.sort()).toEqual([lina.id, mai.id]);
  await expect(page.getByText('2 bộ', { exact: true })).toBeVisible();
  await expect(cartLink(page, 0)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Giỏ thuê đang trống' })).toBeVisible();
});

test('only ticked costumes are ordered and the rest stay in the cart', async ({ page }) => {
  const studio = await mockStudio(page, { carts: twoCostumes() });
  await page.goto('/gio-thue');
  await row(page, mai.model.name).getByRole('checkbox').uncheck();
  await expect(page.getByRole('checkbox', { name: 'Chọn tất cả' })).not.toBeChecked();
  await expect(page.locator('.cart-total')).toContainText('200.000');
  await checkout(page, 1).click();
  await expect(page.getByRole('heading', { name: 'Trang phục · 1 bộ' })).toBeVisible();
  await expect(page.locator('.booking-items')).not.toContainText(mai.model.name);
  await page.getByRole('button', { name: 'Sửa giỏ' }).click();
  await expect(row(page, mai.model.name).getByRole('checkbox')).not.toBeChecked();
  await checkout(page, 1).click();
  await page.reload();
  await send(page).click();
  await expect(page.getByRole('heading', { name: 'Yêu cầu đã được tạo' })).toBeVisible();
  expect(studio.ordered).toEqual([lina.id]);
  await expect(cartLink(page, 1)).toBeVisible();
  expect(studio.carts['customer-1'].items).toEqual([{ variantId: mai.id, quantity: 1 }]);
});

test('ticked costumes can be removed together', async ({ page }) => {
  const studio = await mockStudio(page, { carts: twoCostumes() });
  await page.goto('/gio-thue');
  await row(page, lina.model.name).getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: 'Xóa mục đã chọn' }).click();
  await expect(row(page, mai.model.name)).toHaveCount(0);
  await expect(checkout(page, 0)).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Chọn tất cả' }).check();
  await expect(checkout(page, 1)).toBeEnabled();
  await expect.poll(() => studio.carts['customer-1'].items.length).toBe(1);
});

test('costumes without enough units cannot be ordered until fixed', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: lina.id, quantity: 3 }]) },
  });
  studio.freeUnits = 2;
  await page.goto('/gio-thue');
  await expect(row(page, lina.model.name)).toContainText('Chỉ còn 2 bộ theo lịch này');
  await expect(row(page, lina.model.name).getByRole('checkbox')).toBeDisabled();
  await expect(checkout(page, 0)).toBeDisabled();
  await row(page, lina.model.name).getByRole('button', { name: 'Giảm một bộ' }).click();
  await expect(checkout(page, 2)).toBeEnabled();
  studio.freeUnits = 0;
  await page.reload();
  await expect(row(page, lina.model.name)).toContainText('Hết đồ theo lịch này');
});

test('the schedule of the whole cart can be changed in the cart', async ({ page }) => {
  const studio = await mockStudio(page, { carts: twoCostumes() });
  await page.goto('/gio-thue');
  await page.getByRole('button', { name: 'Đổi lịch' }).click();
  await page.getByLabel('Chi nhánh nhận và trả').selectOption(branches[1].name);
  await page.getByRole('button', { name: 'Lưu lịch' }).click();
  await expect(page.locator('.cart-schedule-top')).toContainText(branches[1].name);
  await expect.poll(() => studio.carts['customer-1'].schedule?.pickupBranchId).toBe(branches[1].id);
});

test('the header shows a quick look at the cart on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockStudio(page, { carts: twoCostumes() });
  await page.goto('/');
  await cartLink(page, 2).hover();
  const preview = page.getByRole('region', { name: 'Xem nhanh giỏ thuê' });
  await expect(preview.getByRole('listitem')).toHaveCount(2);
  await expect(preview.getByRole('listitem').first()).toContainText(mai.model.name);
  await preview.getByRole('button', { name: 'Xem giỏ' }).click();
  await expect(page).toHaveURL(/\/gio-thue$/);
  await expect(preview).toHaveCount(0);
});

test('renting now checks out one costume and leaves the cart alone', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: {
      'customer-1': storedCart([
        { variantId: lina.id, quantity: 2 },
        { variantId: mai.id, quantity: 1 },
      ]),
    },
  });
  await openDetail(page, lina);
  await rentNow(page);
  await expect(page.getByRole('heading', { name: 'Trang phục · 1 bộ' })).toBeVisible();
  await expect(page.locator('.booking-items')).not.toContainText(mai.model.name);
  await page.getByRole('button', { name: 'Thêm một bộ' }).click();
  await expect(page.getByRole('heading', { name: 'Trang phục · 2 bộ' })).toBeVisible();
  await page.getByRole('button', { name: 'Giảm một bộ' }).click();
  await expect(page.locator('.confirm-summary')).toContainText('400.000');
  await send(page).click();
  await expect(page.getByRole('heading', { name: 'Yêu cầu đã được tạo' })).toBeVisible();
  expect(studio.ordered).toEqual([lina.id]);
  expect(studio.orderBody.fromCart).toBeUndefined();
  await expect(cartLink(page, 3)).toBeVisible();
  expect(studio.calls.filter((call) => !call.startsWith('GET'))).toEqual([]);
});

test('keeping a costume for later never asks about or changes the schedule', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: lina.id, quantity: 1 }]) },
  });
  const schedule = () => studio.carts['customer-1'].schedule?.plannedStartAt;
  await openDetail(page, mai, later);
  await addToCart(page);
  await expect(cartLink(page, 2)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(schedule()).toBe(iso(period.pickup));

  await openDetail(page, mai, { pickup: later.returnAt, returnAt: later.pickup });
  await expect(page.getByRole('button', { name: 'Thuê ngay', exact: true })).toBeDisabled();
  await addToCart(page);
  await expect(cartLink(page, 3)).toBeVisible();
  expect(schedule()).toBe(iso(period.pickup));
});

test('a cart opened after its dates have passed only needs a new schedule', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: {
      'customer-1': storedCart([{ variantId: lina.id, quantity: 1 }], {
        pickup: dateIn(-5),
        returnAt: dateIn(-3),
      }),
    },
  });
  await page.goto('/gio-thue');
  await expect(row(page, lina.model.name)).toContainText('100.000');
  await expect(page.getByText('Lịch cũ không còn dùng được.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Chọn lịch', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu lịch' }).click();
  await expect(checkout(page, 1)).toBeEnabled();
  await expect
    .poll(() => Date.parse(studio.carts['customer-1'].schedule!.plannedStartAt))
    .toBeGreaterThan(Date.now());
});

test('a guest cart moves into the account once and never reaches the next customer', async ({
  page,
}) => {
  const studio = await mockStudio(page);
  studio.cartFails = 503;
  await page.addInitScript(
    ([line, schedule]) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      localStorage.setItem(
        'costume-rental.guest-cart.v1',
        JSON.stringify({ lines: [line], schedule }),
      );
    },
    [
      {
        variantId: lina.id,
        costumeId: lina.modelId,
        variant: lina.variantCode,
        quantity: 2,
        name: lina.model.name,
        label: 'M / Đỏ',
      },
      { branch: branches[0].name, ...period },
    ] as const,
  );
  await page.goto('/');
  await expect(page.getByText('Chưa đưa được giỏ vào tài khoản.', { exact: false })).toBeVisible();
  await expect(cartLink(page, 2)).toBeVisible();
  studio.cartFails = 0;
  await page.locator('.cart-notice').getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.locator('.cart-notice')).toHaveCount(0);
  await expect(cartLink(page, 2)).toBeVisible();
  await page.reload();
  await expect(cartLink(page, 2)).toBeVisible();
  expect(studio.merges).toHaveLength(1);

  await page.evaluate(() => sessionStorage.setItem('signed-out', '1'));
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(cartLink(page, 0)).toBeVisible();
  studio.userId = 'customer-2';
  await page.evaluate(() => sessionStorage.removeItem('signed-out'));
  await page.reload();
  await expect(page.getByText('Khách thử', { exact: true })).toBeVisible();
  await expect(cartLink(page, 0)).toBeVisible();
  expect(studio.merges).toHaveLength(1);
});

test('staff have no cart', async ({ page }) => {
  const studio = await mockStudio(page, { role: 'SALES_STAFF' });
  await page.goto('/van-hanh/tai-khoan');
  await expect(page.getByRole('button', { name: /Đăng xuất/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Giỏ thuê/ })).toHaveCount(0);
  expect(studio.calls).toEqual([]);
});

test('customers can still book while the cart API is missing', async ({ page }) => {
  const studio = await mockStudio(page);
  studio.cartFails = 404;
  await openDetail(page, lina);
  await addToCart(page);
  await expect(page.getByText('Chưa lưu được vào giỏ.', { exact: false })).toBeVisible();
  await expect(page.getByText('Đã thêm vào giỏ', { exact: false })).toHaveCount(0);
  await rentNow(page);
  await send(page).click();
  await expect(page.getByRole('heading', { name: 'Yêu cầu đã được tạo' })).toBeVisible();
  expect(studio.ordered).toEqual([lina.id]);
  await page.goto('/gio-thue');
  await expect(page.getByText('Chưa tải được giỏ thuê')).toBeVisible();
});

test('edits in the cart are kept, but unfinished quantities are not', async ({ page }) => {
  const studio = await mockStudio(page, { carts: twoCostumes() });
  const quantities = () => studio.carts['customer-1'].items.map((item) => item.quantity);
  await page.goto('/gio-thue');
  const quantity = units(page, lina.model.name);
  await quantity.fill('3');
  await expect.poll(quantities).toEqual([3, 1]);
  await quantity.fill('');
  await page.waitForTimeout(800);
  expect(quantities()).toEqual([3, 1]);
  await quantity.blur();
  await expect(quantity).toHaveValue('3');
  await page.reload();
  await expect(quantity).toHaveValue('3');
  await row(page, mai.model.name).getByRole('button', { name: /^Xóa / }).click();
  await expect(cartLink(page, 3)).toBeVisible();
  await page.reload();
  await expect(quantity).toHaveValue('3');
  await expect(row(page, mai.model.name)).toHaveCount(0);
});

test('leaving right after an edit still saves it', async ({ page }) => {
  await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: lina.id, quantity: 1 }]) },
  });
  await page.goto('/gio-thue');
  await units(page, lina.model.name).fill('4');
  await page.getByRole('button', { name: lina.model.name, exact: true }).click();
  await expect(cartLink(page, 4)).toBeVisible();
});

test('a visitor sees the same cart in two tabs', async ({ page, context }) => {
  await mockStudio(page, { signedIn: false });
  await page.goto('/gio-thue');
  await expect(cartLink(page, 0)).toBeVisible();
  const other = await context.newPage();
  await mockStudio(other, { signedIn: false });
  await other.goto('/trang-phuc/ao-dai-lina');
  await addToCart(other);
  await expect(cartLink(other, 1)).toBeVisible();
  await expect(cartLink(page, 1)).toBeVisible();
  await expect(page.locator('.cart-row[role=group]')).toHaveCount(1);
});

test('a change from another device replaces the cart', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: lina.id, quantity: 1 }]) },
  });
  await page.goto('/gio-thue');
  await expect(checkout(page, 1)).toBeEnabled();
  studio.carts['customer-1'] = {
    ...storedCart([{ variantId: mai.id, quantity: 2 }]),
    version: 7,
  };
  await units(page, lina.model.name).fill('5');
  await expect(
    page.getByText('Giỏ vừa được sửa trên thiết bị khác.', { exact: false }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/gio-thue$/);
  await expect(units(page, mai.model.name)).toHaveValue('2');
  await expect(row(page, lina.model.name)).toHaveCount(0);
  expect(studio.carts['customer-1'].items).toEqual([{ variantId: mai.id, quantity: 2 }]);
});

test('ordering waits for a save that is still running', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: lina.id, quantity: 1 }]) },
  });
  await page.goto('/gio-thue');
  await expect(checkout(page, 1)).toBeEnabled();
  studio.carts['customer-1'].version = 7;
  studio.saveDelay = 1500;
  await units(page, lina.model.name).fill('5');
  await expect.poll(() => studio.calls).toContain('PUT /cart');
  await checkout(page, 5).click();
  await expect(
    page.getByText('Giỏ vừa được sửa trên thiết bị khác.', { exact: false }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/gio-thue$/);
  await expect(units(page, lina.model.name)).toHaveValue('1');
});

test('a retired costume and a past date are explained without losing the cart', async ({
  page,
}) => {
  const studio = await mockStudio(page, {
    carts: {
      'customer-1': storedCart(
        [
          { variantId: old.id, quantity: 1 },
          { variantId: lina.id, quantity: 1 },
        ],
        { pickup: dateIn(-3), returnAt: dateIn(-1) },
      ),
    },
  });
  await page.goto('/gio-thue');
  await expect(row(page, old.model.name)).toContainText('Mẫu này đã ngừng cho thuê');
  await expect(page.getByText('Lịch cũ không còn dùng được.', { exact: false })).toBeVisible();
  await expect(checkout(page, 1)).toHaveCount(0);
  await row(page, old.model.name).getByRole('button', { name: /^Xóa / }).click();
  await expect(row(page, old.model.name)).toHaveCount(0);
  await expect(row(page, lina.model.name)).toBeVisible();
  await expect.poll(() => studio.carts['customer-1'].items.length).toBe(1);
  await page.reload();
  await expect(page.getByText('Lịch cũ không còn dùng được.', { exact: false })).toBeVisible();
  await expect(row(page, old.model.name)).toHaveCount(0);
});

test('a retired size must be replaced before ordering', async ({ page }) => {
  const studio = await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: linaRetired.id, quantity: 1 }]) },
  });
  await page.goto('/gio-thue');
  await expect(page.getByText('Size/màu này đã ngừng cho thuê.', { exact: false })).toBeVisible();
  await expect(checkout(page, 0)).toBeDisabled();
  await page.getByLabel(`Size / màu của ${lina.model.name}`).selectOption(lina.variantCode);
  await expect(checkout(page, 1)).toBeEnabled();
  await expect.poll(() => studio.carts['customer-1'].items[0].variantId).toBe(lina.id);
});

test('booking links with nothing to order lead somewhere useful', async ({ page }) => {
  await mockStudio(page, { carts: twoCostumes() });
  await page.goto('/dat-thue');
  await expect(page).toHaveURL(/\/gio-thue$/);
  await expect(row(page, lina.model.name)).toBeVisible();
  await page.goto(`/dat-thue?costume=${lina.modelId}`);
  await expect(page).toHaveURL(new RegExp(`/trang-phuc/${lina.modelId}`));
  await expect(page.getByRole('heading', { name: lina.model.name })).toBeVisible();
  await page.goto(`/dat-thue?costume=${lina.modelId}&variant=${lina.variantCode}`);
  await expect(page.getByRole('heading', { name: 'Trang phục · 1 bộ' })).toBeVisible();
  await expect(cartLink(page, 2)).toBeVisible();
});

test('a visitor keeps the chosen costumes when checkout is reloaded', async ({ page }) => {
  const studio = await mockStudio(page, { signedIn: false });
  await page.goto('/trang-phuc/ao-dai-lina');
  await addToCart(page);
  await cartLink(page, 1).click();
  await page.getByRole('button', { name: 'Chọn lịch thuê' }).click();
  await page.getByRole('button', { name: 'Lưu lịch' }).click();
  await checkout(page, 1).click();
  await expect(page.getByRole('heading', { name: 'Trang phục · 1 bộ' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Trang phục · 1 bộ' })).toBeVisible();
  expect(studio.calls).toEqual([]);
});

test('a visitor keeps the cart on this device', async ({ page }) => {
  const studio = await mockStudio(page, { signedIn: false });
  await page.goto('/trang-phuc/ao-dai-lina');
  await addToCart(page);
  await expect(cartLink(page, 1)).toBeVisible();
  await page.reload();
  await cartLink(page, 1).click();
  await expect(page.locator('.cart-row[role=group]')).toHaveCount(1);
  expect(studio.calls).toEqual([]);
});

test('the cart stays reachable on a phone without opening the menu', async ({ page }) => {
  await mockStudio(page, {
    carts: { 'customer-1': storedCart([{ variantId: lina.id, quantity: 12 }]) },
  });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await openDetail(page, mai, later);
    await expect(cartLink(page, 12)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
});

test('the chat button does not cover the rental buttons on a laptop', async ({ page }) => {
  await mockStudio(page);
  for (const width of [1366, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    await openDetail(page, lina);
    await expect(page.getByRole('button', { name: 'Thuê ngay', exact: true })).toBeVisible();
    const rent = await page.getByRole('button', { name: 'Thuê ngay', exact: true }).boundingBox();
    const add = await page.getByRole('button', { name: 'Thêm vào giỏ' }).boundingBox();
    const area = await page.locator('.costume-detail-start').boundingBox();
    const chat = await page.getByRole('button', { name: 'Nhắn với Studio' }).boundingBox();
    expect(rent!.x + rent!.width, `at ${width}px`).toBeLessThanOrEqual(chat!.x);
    // The pair sits in the middle of its column.
    const left = add!.x - area!.x;
    const right = area!.x + area!.width - rent!.x - rent!.width;
    expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
  }
});

test('the cart fits phones and laptops', async ({ page }) => {
  await mockStudio(page, { carts: twoCostumes() });
  for (const width of [1366, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/gio-thue');
    await expect(checkout(page, 2)).toBeEnabled();
    await expect(checkout(page, 2)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const [bar, chat] = await Promise.all([
      page.locator('.cart-bar').boundingBox(),
      page.locator('.chat-launcher').boundingBox(),
    ]);
    const apart =
      chat!.y + chat!.height <= bar!.y ||
      chat!.y >= bar!.y + bar!.height ||
      chat!.x >= bar!.x + bar!.width;
    expect(apart, `chat covers the bar at ${width}px`).toBe(true);
  }
});
