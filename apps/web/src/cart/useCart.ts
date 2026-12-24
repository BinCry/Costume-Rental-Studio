import { useEffect, useSyncExternalStore } from 'react';
import { cartApi } from '../api/client';
import { guestCartKey } from './cartModel';
import { createCartStore, loadingCart } from './cartStore';

export const cartStore = createCartStore(cartApi);

/** One cart for the whole app. The owner decides where it lives: this device or the account. */
export function useCart(owner: string) {
  const snapshot = useSyncExternalStore(cartStore.subscribe, cartStore.getSnapshot);
  useEffect(() => cartStore.setOwner(owner), [owner]);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === guestCartKey || event.key === null) cartStore.reloadFromDevice();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  // Never show the previous owner's cart while the switch is still pending.
  return snapshot.owner === owner ? snapshot : loadingCart;
}
