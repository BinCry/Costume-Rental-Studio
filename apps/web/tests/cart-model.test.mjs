import {
  addLine,
  clearGuestCart,
  emptyCart,
  readGuestCart,
  sameSchedule,
  writeGuestCart,
} from '../src/cart/cartModel.ts';

const { afterEach, beforeEach, describe, expect, it, vi } = globalThis;
const line = (variantId, quantity = 1) => ({
  variantId,
  costumeId: 'model-1',
  variant: 'M-RED',
  quantity,
  name: 'Áo dài',
  label: 'M / Đỏ',
  active: true,
});
const schedule = { branch: 'Quận 1', pickup: '2099-01-02T10:00', returnAt: '2099-01-04T10:00' };
let values;

beforeEach(() => {
  values = new Map();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('cart model', () => {
  it('adds quantities but only ensures a line once', () => {
    const one = addLine({ ...emptyCart, schedule }, line('a'), 'ADD');
    expect(one).toMatchObject({ schedule, lines: [{ variantId: 'a', quantity: 1 }] });
    expect(addLine(one, line('a', 2), 'ADD').lines[0].quantity).toBe(3);
    expect(addLine(one, line('a'), 'ENSURE').lines[0].quantity).toBe(1);
    expect(addLine(one, line('b'), 'ADD')).toMatchObject({ schedule, lines: [{}, {}] });
  });

  it('refuses more than 50 units without changing the cart', () => {
    const full = addLine(emptyCart, line('a', 49), 'ADD');
    expect(() => addLine(full, line('b', 2), 'ADD')).toThrow('tối đa 50 bộ');
    expect(full.lines).toHaveLength(1);
  });

  it('compares schedules to the minute', () => {
    expect(sameSchedule(schedule, { ...schedule, pickup: '2099-01-02T10:00:30' })).toBe(true);
    expect(sameSchedule(schedule, { ...schedule, returnAt: '2099-01-04T10:01' })).toBe(false);
    expect(sameSchedule(schedule, { ...schedule, branch: 'Quận 3' })).toBe(false);
  });
});

describe('guest cart storage', () => {
  it('restores the cart without storing contact details', () => {
    writeGuestCart({
      lines: [{ ...line('a', 2), phone: '0900000000' }],
      schedule: { ...schedule, note: 'riêng tư' },
    });
    expect(readGuestCart()).toEqual({ version: 0, schedule, lines: [line('a', 2)] });
    expect([...values.values()].join()).not.toMatch(/0900000000|riêng tư/);
    clearGuestCart();
    expect(readGuestCart()).toEqual(emptyCart);
  });

  it.each([
    'not json',
    '{"lines":"x"}',
    '{"lines":[{"variantId":"a","quantity":0}]}',
    JSON.stringify({ lines: [line('a'), line('a')] }),
    JSON.stringify({ lines: [line('a', 51)] }),
  ])('treats unusable data as an empty cart: %s', (stored) => {
    values.set('costume-rental.guest-cart.v1', stored);
    expect(readGuestCart()).toEqual(emptyCart);
  });

  it('reports blocked storage instead of pretending to save', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new Error('blocked');
      },
    });
    expect(readGuestCart()).toEqual(emptyCart);
    expect(() => writeGuestCart({ lines: [line('a')] })).toThrow('chưa lưu được giỏ');
  });
});
