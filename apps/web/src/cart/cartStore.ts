import {
  addLine,
  clearGuestCart,
  emptyCart,
  readGuestCart,
  sameCart,
  writeGuestCart,
  type CartAddMode,
  type CartLine,
  type CartSchedule,
  type CartState,
} from './cartModel';

export interface CartApi {
  get(): Promise<CartState>;
  add(line: CartLine, mode: CartAddMode, schedule?: CartSchedule): Promise<CartState>;
  replace(cart: CartState): Promise<CartState>;
  merge(cart: CartState): Promise<{
    cart: CartState;
    skipped: { variantId: string; reason: 'LIMIT' | 'INACTIVE' }[];
  }>;
}
export interface CartSnapshot {
  /** pending, guest, staff or customer:<id> */
  owner: string;
  status: 'loading' | 'ready' | 'error';
  state: CartState;
  notice?: string;
  /** A guest cart is still waiting on this device to be merged into the account. */
  unmerged: boolean;
  /** Changes when the cart is loaded again, not when the customer edits it. */
  loadId: number;
}
export type CartSaveResult = 'saved' | 'changed' | 'failed';

export const loadingCart: CartSnapshot = {
  owner: '',
  status: 'loading',
  state: emptyCart,
  unmerged: false,
  loadId: 0,
};

function errorDetail(error: unknown) {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
  return { status: typeof status === 'number' ? status : undefined, code };
}

export function createCartStore(api: CartApi) {
  let snapshot = loadingCart;
  let epoch = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const update = (change: Partial<CartSnapshot>) => {
    snapshot = { ...snapshot, ...change };
    listeners.forEach((listener) => listener());
  };
  const onDevice = () => snapshot.owner === 'guest' || snapshot.unmerged;
  // Writes run one after another, so each one starts from the version left by the previous one.
  const enqueue = <T>(task: (current: () => boolean) => Promise<T>) => {
    const started = epoch;
    const result = queue.then(() => task(() => started === epoch));
    queue = result.catch(() => undefined);
    return result;
  };

  const loadCustomer = async (current: () => boolean) => {
    const guest = readGuestCart();
    let notice: string | undefined;
    try {
      let state: CartState;
      if (guest.lines.length) {
        try {
          const merged = await api.merge(guest);
          state = merged.cart;
          const names = (reason: 'LIMIT' | 'INACTIVE') =>
            merged.skipped
              .filter((entry) => entry.reason === reason)
              .map((entry) => guest.lines.find((line) => line.variantId === entry.variantId)?.name)
              .filter(Boolean)
              .join(', ');
          const limited = names('LIMIT');
          const inactive = names('INACTIVE');
          notice =
            [
              limited && `Giỏ đã đủ 50 bộ nên chưa thêm hết: ${limited}.`,
              inactive && `Đã ngừng cho thuê nên không thêm vào giỏ: ${inactive}.`,
            ]
              .filter(Boolean)
              .join(' ') || undefined;
        } catch (error) {
          // The server will never accept this guest cart, so do not keep retrying it.
          if (errorDetail(error).status !== 400) throw error;
          state = await api.get();
        }
        // Even if the owner changed meanwhile, these items now belong to the account that merged
        // them and must not reach the next person who signs in on this device.
        clearGuestCart();
      } else state = await api.get();
      if (current())
        update({ status: 'ready', state, notice, unmerged: false, loadId: snapshot.loadId + 1 });
    } catch {
      if (!current()) return;
      const unmerged = guest.lines.length > 0;
      update({
        status: 'error',
        state: unmerged ? guest : emptyCart,
        unmerged,
        notice: unmerged
          ? 'Chưa đưa được giỏ vào tài khoản. Đồ đã chọn vẫn được giữ trên thiết bị này.'
          : undefined,
        loadId: snapshot.loadId + 1,
      });
    }
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOwner(owner: string) {
      if (snapshot.owner === owner) return;
      epoch += 1;
      queue = Promise.resolve();
      const base = { owner, notice: undefined, unmerged: false, loadId: snapshot.loadId + 1 };
      if (owner === 'guest') update({ ...base, status: 'ready', state: readGuestCart() });
      else if (owner === 'staff') update({ ...base, status: 'ready', state: emptyCart });
      else update({ ...base, status: 'loading', state: emptyCart });
      if (owner.startsWith('customer:')) void enqueue(loadCustomer);
    },
    retry() {
      if (snapshot.owner === 'guest') update({ state: readGuestCart(), notice: undefined });
      else if (snapshot.owner.startsWith('customer:')) return enqueue(loadCustomer);
      return Promise.resolve();
    },
    /** Another tab changed the cart kept on this device. */
    reloadFromDevice() {
      if (onDevice()) update({ state: readGuestCart(), loadId: snapshot.loadId + 1 });
    },
    dismissNotice: () => update({ notice: undefined }),
    /** Rejects when the item was not stored, so callers never report a false success. */
    add: (line: CartLine, mode: CartAddMode, schedule?: CartSchedule) =>
      enqueue(async (current) => {
        if (!current()) throw new Error('Phiên đăng nhập vừa thay đổi. Hãy thử lại.');
        if (onDevice()) {
          const state = addLine(snapshot.state, line, mode, schedule);
          writeGuestCart(state);
          update({ state });
          return;
        }
        try {
          const state = await api.add(line, mode, schedule);
          if (current()) update({ status: 'ready', state });
        } catch (error) {
          const { status } = errorDetail(error);
          // The item may have been stored before the reply was lost: show what the server has
          // instead of sending it again.
          if (current() && snapshot.status === 'ready' && (!status || status >= 500)) {
            const state = await api.get().catch(() => undefined);
            if (state && current()) update({ state });
          }
          throw error;
        }
      }),
    save: (next: Pick<CartState, 'lines' | 'schedule'>) =>
      enqueue(async (current): Promise<CartSaveResult> => {
        if (!current()) return 'failed';
        const state = { ...snapshot.state, lines: next.lines, schedule: next.schedule };
        if (onDevice()) {
          try {
            writeGuestCart(state);
            update({ state });
            return 'saved';
          } catch (error) {
            update({ notice: error instanceof Error ? error.message : undefined });
            return 'failed';
          }
        }
        if (snapshot.status !== 'ready') return 'failed';
        if (sameCart(snapshot.state, next)) return 'saved';
        try {
          const saved = await api.replace(state);
          if (current()) update({ state: saved, notice: undefined });
          return 'saved';
        } catch (error) {
          if (!current()) return 'failed';
          if (errorDetail(error).code === 'CART_CHANGED') {
            const latest = await api.get().catch(() => undefined);
            if (latest && current()) {
              update({
                state: latest,
                notice: 'Giỏ vừa được sửa trên thiết bị khác. Đã tải lại giỏ mới nhất.',
              });
              return 'changed';
            }
          }
          update({
            notice:
              'Chưa lưu được thay đổi vào giỏ. Lựa chọn trên trang này vẫn dùng được để đặt thuê.',
          });
          return 'failed';
        }
      }),
    /** The server already removed the ordered items in the same transaction as the order. */
    afterOrder: (variantIds: string[]) =>
      enqueue(async (current) => {
        if (!current()) return;
        const ordered = new Set(variantIds);
        const state = {
          ...snapshot.state,
          lines: snapshot.state.lines.filter((line) => !ordered.has(line.variantId)),
        };
        update({ state });
        if (onDevice()) {
          writeGuestCart(state);
          return;
        }
        if (snapshot.status !== 'ready') return;
        const latest = await api.get().catch(() => undefined);
        if (latest && current()) update({ state: latest });
      }),
  };
}

export type CartStore = ReturnType<typeof createCartStore>;
