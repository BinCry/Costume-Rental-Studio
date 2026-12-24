import { useState } from 'react';
import { Button } from '../components/ui';
import { CartLimitError, cartUnits, type CartLine } from './cartModel';
import type { CartSnapshot } from './cartStore';
import { cartStore } from './useCart';

function wasRefused(error: unknown) {
  if (error instanceof CartLimitError) return true;
  const status = (error as { status?: unknown } | null)?.status;
  return status === 409 || status === 422;
}

export function CartActions({
  cart,
  line,
  rentNowDisabled,
  onRentNow,
  onOpenCart,
}: {
  cart: CartSnapshot;
  line: CartLine;
  /** Only renting needs a valid schedule; the cart keeps costumes for later. */
  rentNowDisabled: boolean;
  /** Checks out this costume alone, without touching the cart. */
  onRentNow: () => void;
  onOpenCart: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ variantId: string; message: string; added: boolean }>();

  const addToCart = async () => {
    setBusy(true);
    setResult(undefined);
    try {
      await cartStore.add(line, 'ADD');
      setResult({
        variantId: line.variantId,
        added: true,
        message: `Đã thêm vào giỏ. Giỏ có ${cartUnits(cartStore.getSnapshot().state.lines)} bộ.`,
      });
    } catch (error) {
      setResult({
        variantId: line.variantId,
        added: false,
        message: wasRefused(error)
          ? (error as Error).message
          : 'Chưa lưu được vào giỏ. Hãy kiểm tra giỏ rồi thử lại, hoặc chọn Thuê ngay.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="costume-detail-start">
        <Button
          variant="secondary"
          disabled={cart.status === 'loading' || busy}
          loading={busy}
          onClick={() => void addToCart()}
        >
          Thêm vào giỏ
        </Button>
        <Button disabled={rentNowDisabled} onClick={onRentNow}>
          Thuê ngay
        </Button>
      </div>
      <p
        className={`cart-result ${result && !result.added ? 'cart-result--failed' : ''}`}
        role="status"
      >
        {result?.variantId === line.variantId && (
          <>
            {result.message}{' '}
            {result.added && (
              <button type="button" className="text-button" onClick={onOpenCart}>
                Xem giỏ
              </button>
            )}
          </>
        )}
      </p>
    </>
  );
}
