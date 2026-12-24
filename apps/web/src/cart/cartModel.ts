export const cartUnitLimit = 50;
export const guestCartKey = 'costume-rental.guest-cart.v1';

export interface CartLine {
  variantId: string;
  costumeId: string;
  variant: string;
  quantity: number;
  name: string;
  label: string;
  active: boolean;
}
export interface CartSchedule {
  branch: string;
  pickup: string;
  returnAt: string;
}
export interface CartState {
  version: number;
  schedule?: CartSchedule;
  lines: CartLine[];
}
export type CartAddMode = 'ADD' | 'ENSURE';

export const emptyCart: CartState = { version: 0, lines: [] };

export class CartLimitError extends Error {
  constructor() {
    super(`Giỏ chứa tối đa ${cartUnitLimit} bộ. Hãy bớt đồ trong giỏ trước khi thêm.`);
    this.name = 'CartLimitError';
  }
}

export function cartUnits(lines: { quantity: number }[]) {
  return lines.reduce((total, line) => total + line.quantity, 0);
}

export function sameSchedule(left: CartSchedule, right: CartSchedule) {
  return (
    left.branch === right.branch &&
    left.pickup.slice(0, 16) === right.pickup.slice(0, 16) &&
    left.returnAt.slice(0, 16) === right.returnAt.slice(0, 16)
  );
}

/** ADD raises the quantity; ENSURE only adds a line that is not in the cart yet. */
export function addLine(
  state: CartState,
  line: CartLine,
  mode: CartAddMode,
  schedule?: CartSchedule,
): CartState {
  const existing = state.lines.find((entry) => entry.variantId === line.variantId);
  const lines = !existing
    ? [...state.lines, line]
    : mode === 'ENSURE'
      ? state.lines
      : state.lines.map((entry) =>
          entry === existing ? { ...entry, quantity: entry.quantity + line.quantity } : entry,
        );
  if (cartUnits(lines) > cartUnitLimit) throw new CartLimitError();
  return { ...state, lines, schedule: schedule ?? state.schedule };
}

export function sameCart(left: Pick<CartState, 'lines' | 'schedule'>, right: typeof left) {
  return (
    left.lines.length === right.lines.length &&
    left.lines.every(
      (line, index) =>
        line.variantId === right.lines[index].variantId &&
        line.quantity === right.lines[index].quantity,
    ) &&
    (left.schedule && right.schedule
      ? sameSchedule(left.schedule, right.schedule)
      : left.schedule === right.schedule)
  );
}

function isLine(value: unknown): value is CartLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Partial<CartLine>;
  return (
    [line.variantId, line.costumeId, line.variant].every(
      (text) => typeof text === 'string' && text !== '',
    ) &&
    typeof line.name === 'string' &&
    typeof line.label === 'string' &&
    Number.isInteger(line.quantity) &&
    line.quantity! > 0
  );
}

function isSchedule(value: unknown): value is CartSchedule {
  if (!value || typeof value !== 'object') return false;
  const { branch, pickup, returnAt } = value as Partial<CartSchedule>;
  return (
    typeof branch === 'string' &&
    branch !== '' &&
    typeof pickup === 'string' &&
    typeof returnAt === 'string' &&
    Date.parse(returnAt) > Date.parse(pickup)
  );
}

/** The cart of a visitor who is not signed in. Unreadable data counts as an empty cart. */
export function readGuestCart(): CartState {
  try {
    const stored = JSON.parse(window.localStorage.getItem(guestCartKey) ?? 'null') as {
      lines?: unknown;
      schedule?: unknown;
    } | null;
    if (!Array.isArray(stored?.lines) || !stored.lines.every(isLine)) return emptyCart;
    const lines = stored.lines.map((line) => ({ ...line, active: true }));
    if (
      cartUnits(lines) > cartUnitLimit ||
      new Set(lines.map((line) => line.variantId)).size !== lines.length
    )
      return emptyCart;
    return {
      version: 0,
      lines,
      ...(isSchedule(stored.schedule) ? { schedule: stored.schedule } : {}),
    };
  } catch {
    return emptyCart;
  }
}

export function writeGuestCart({ lines, schedule }: Pick<CartState, 'lines' | 'schedule'>) {
  try {
    if (!lines.length) {
      window.localStorage.removeItem(guestCartKey);
      return;
    }
    window.localStorage.setItem(
      guestCartKey,
      JSON.stringify({
        lines: lines.map(({ variantId, costumeId, variant, quantity, name, label }) => ({
          variantId,
          costumeId,
          variant,
          quantity,
          name,
          label,
        })),
        ...(schedule && {
          schedule: {
            branch: schedule.branch,
            pickup: schedule.pickup,
            returnAt: schedule.returnAt,
          },
        }),
      }),
    );
  } catch {
    throw new Error('Trình duyệt đang chặn lưu trữ nên chưa lưu được giỏ.');
  }
}

export function clearGuestCart() {
  try {
    window.localStorage.removeItem(guestCartKey);
  } catch {
    // Nothing was stored when storage is unavailable.
  }
}
