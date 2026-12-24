import { emptyCart, readGuestCart, writeGuestCart } from '../src/cart/cartModel.ts';
import { createCartStore } from '../src/cart/cartStore.ts';

const { afterEach, beforeEach, expect, it, vi } = globalThis;
const line = (variantId, quantity = 1) => ({
  variantId,
  costumeId: 'model-' + variantId,
  variant: variantId,
  quantity,
  name: 'Mẫu ' + variantId,
  label: 'M / Đỏ',
  active: true,
});
const cart = (version, ...lines) => ({ version, lines });
const failure = (status, code) => Object.assign(new Error(code), { status, code });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
let api;
let store;

beforeEach(() => {
  const values = new Map();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  });
  api = { get: vi.fn(), add: vi.fn(), replace: vi.fn(), merge: vi.fn() };
  api.get.mockResolvedValue(emptyCart);
  store = createCartStore(api);
});
afterEach(() => vi.unstubAllGlobals());

const quantities = () => store.getSnapshot().state.lines.map((l) => [l.variantId, l.quantity]);

it('keeps a guest cart on the device without calling the API', async () => {
  store.setOwner('guest');
  await store.add(line('a'), 'ADD');
  await store.add(line('a'), 'ADD');
  expect(quantities()).toEqual([['a', 2]]);
  expect(readGuestCart().lines).toHaveLength(1);
  expect(api.add).not.toHaveBeenCalled();
});

it('merges a guest cart once and then clears it from the device', async () => {
  writeGuestCart({ lines: [line('a'), line('b')] });
  api.merge.mockResolvedValue({
    cart: cart(3, line('a')),
    skipped: [{ variantId: 'b', reason: 'INACTIVE' }],
  });
  store.setOwner('customer:1');
  store.setOwner('customer:1');
  await settle();
  expect(api.merge).toHaveBeenCalledTimes(1);
  expect(store.getSnapshot()).toMatchObject({ status: 'ready', state: { version: 3 } });
  expect(store.getSnapshot().notice).toContain('Mẫu b');
  expect(readGuestCart()).toEqual(emptyCart);
});

it('keeps the guest cart when merging fails and merges it on retry', async () => {
  writeGuestCart({ lines: [line('a')] });
  api.merge.mockRejectedValueOnce(failure(503, 'DOWN'));
  store.setOwner('customer:1');
  await settle();
  expect(store.getSnapshot()).toMatchObject({ status: 'error', unmerged: true });
  await store.add(line('b'), 'ADD');
  expect(readGuestCart().lines).toHaveLength(2);
  api.merge.mockResolvedValue({ cart: cart(1, line('a'), line('b')), skipped: [] });
  await store.retry();
  expect(store.getSnapshot()).toMatchObject({ status: 'ready', unmerged: false });
  expect(readGuestCart()).toEqual(emptyCart);
});

it('does not show a late answer for the previous customer', async () => {
  let answer;
  api.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  store.setOwner('customer:1');
  await settle();
  store.setOwner('customer:2');
  await settle();
  answer(cart(9, line('secret')));
  await settle();
  expect(quantities()).toEqual([]);
});

it('removes a merged guest cart even when the customer signs out meanwhile', async () => {
  writeGuestCart({ lines: [line('a')] });
  let answer;
  api.merge.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  store.setOwner('customer:1');
  await settle();
  store.setOwner('pending');
  answer({ cart: cart(1, line('a')), skipped: [] });
  await settle();
  expect(readGuestCart()).toEqual(emptyCart);
  expect(quantities()).toEqual([]);
});

it('sends writes in order, each with the version from the previous one', async () => {
  store.setOwner('customer:1');
  api.replace.mockImplementation((next) => Promise.resolve({ ...next, version: next.version + 1 }));
  await Promise.all([store.save({ lines: [line('a')] }), store.save({ lines: [line('a', 2)] })]);
  expect(api.replace.mock.calls.map(([next]) => next.version)).toEqual([0, 1]);
  await store.save({ lines: [line('a', 2)] });
  expect(api.replace).toHaveBeenCalledTimes(2);
});

it('loads the newest cart instead of overwriting another device', async () => {
  store.setOwner('customer:1');
  await settle();
  api.replace.mockRejectedValue(failure(409, 'CART_CHANGED'));
  api.get.mockResolvedValue(cart(5, line('other')));
  expect(await store.save({ lines: [line('a')] })).toBe('changed');
  expect(quantities()).toEqual([['other', 1]]);
  expect(store.getSnapshot().notice).toContain('thiết bị khác');
});

it('rechecks the cart instead of repeating an addition whose reply was lost', async () => {
  store.setOwner('customer:1');
  await settle();
  api.add.mockRejectedValue(failure(0, 'NETWORK_ERROR'));
  api.get.mockResolvedValue(cart(1, line('a')));
  await expect(store.add(line('a'), 'ADD')).rejects.toThrow();
  expect(api.add).toHaveBeenCalledTimes(1);
  expect(quantities()).toEqual([['a', 1]]);
});

it('stays usable while the cart API is missing', async () => {
  api.get.mockRejectedValue(failure(404, 'NOT_FOUND'));
  api.add.mockRejectedValue(failure(404, 'NOT_FOUND'));
  store.setOwner('customer:1');
  await settle();
  expect(store.getSnapshot()).toMatchObject({ status: 'error', notice: undefined });
  await expect(store.add(line('a'), 'ADD')).rejects.toThrow();
  expect(await store.save({ lines: [line('a')] })).toBe('failed');
  expect(api.replace).not.toHaveBeenCalled();
});

it('shows ordered items as gone even when the refresh fails', async () => {
  api.get.mockResolvedValueOnce(cart(2, line('a'), line('b')));
  store.setOwner('customer:1');
  await settle();
  api.get.mockRejectedValue(failure(0, 'NETWORK_ERROR'));
  await store.afterOrder(['a']);
  expect(quantities()).toEqual([['b', 1]]);
});

it('has no cart for staff', async () => {
  writeGuestCart({ lines: [line('a')] });
  store.setOwner('staff');
  await settle();
  expect(quantities()).toEqual([]);
  expect(api.merge).not.toHaveBeenCalled();
  expect(readGuestCart().lines).toHaveLength(1);
});
