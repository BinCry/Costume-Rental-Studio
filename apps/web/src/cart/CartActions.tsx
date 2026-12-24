import { useState } from 'react';
import { Button, DetailDialog } from '../components/ui';
import { formatLocalDateTime } from '../utils/date-format';
import {
  CartLimitError,
  cartUnits,
  sameSchedule,
  type CartLine,
  type CartSchedule,
} from './cartModel';
import type { CartSnapshot } from './cartStore';
import { cartStore } from './useCart';

function wasRefused(error: unknown) {
  if (error instanceof CartLimitError) return true;
  const status = (error as { status?: unknown } | null)?.status;
  return status === 409 || status === 422;
}

function ScheduleText({ schedule }: { schedule: CartSchedule }) {
  return (
    <>
      {schedule.branch}
      <br />
      {formatLocalDateTime(schedule.pickup)} → {formatLocalDateTime(schedule.returnAt)}
    </>
  );
}

export function CartActions({
  cart,
  line,
  schedule,
  disabled,
  onRentNow,
  onOpenCart,
}: {
  cart: CartSnapshot;
  line: CartLine;
  schedule?: CartSchedule;
  disabled: boolean;
  /** Checks out this costume alone, without touching the cart. */
  onRentNow: () => void;
  onOpenCart: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [result, setResult] = useState<{ variantId: string; message: string; added: boolean }>();
  const cartSchedule = cart.state.schedule;

  const store = async (nextSchedule?: CartSchedule) => {
    setChoosing(false);
    setBusy(true);
    setResult(undefined);
    try {
      await cartStore.add(line, 'ADD', nextSchedule);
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
  const addToCart = () => {
    const mustChoose =
      schedule &&
      cartSchedule &&
      cart.state.lines.length > 0 &&
      Date.parse(cartSchedule.pickup) > Date.now() &&
      !sameSchedule(schedule, cartSchedule);
    if (mustChoose) setChoosing(true);
    else void store(schedule);
  };

  return (
    <>
      <div className="costume-detail-start">
        <Button
          variant="secondary"
          disabled={disabled || cart.status === 'loading' || busy}
          loading={busy}
          onClick={addToCart}
        >
          Thêm vào giỏ
        </Button>
        <Button disabled={disabled} onClick={onRentNow}>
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
      {choosing && cartSchedule && schedule && (
        <DetailDialog
          title="Giỏ đang dùng lịch khác"
          closeLabel="Đóng, không thêm vào giỏ"
          className="cart-schedule-dialog"
          onClose={() => setChoosing(false)}
        >
          <p>Cả giỏ dùng chung một chi nhánh và một kỳ thuê.</p>
          <dl className="cart-schedule-choices">
            <div>
              <dt>Lịch của giỏ</dt>
              <dd>
                <ScheduleText schedule={cartSchedule} />
              </dd>
            </div>
            <div>
              <dt>Lịch đang chọn</dt>
              <dd>
                <ScheduleText schedule={schedule} />
              </dd>
            </div>
          </dl>
          <div className="cart-schedule-actions">
            <Button variant="secondary" onClick={() => void store()}>
              Giữ lịch của giỏ
            </Button>
            <Button onClick={() => void store(schedule)}>Đổi cả giỏ sang lịch này</Button>
          </div>
        </DetailDialog>
      )}
    </>
  );
}
