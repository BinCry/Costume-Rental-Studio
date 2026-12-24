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
  onOpenBooking,
}: {
  cart: CartSnapshot;
  line: CartLine;
  schedule?: CartSchedule;
  disabled: boolean;
  /** stored is false when the cart could not keep the costume, so the link must carry it. */
  onOpenBooking: (stored: boolean) => void;
}) {
  const [busy, setBusy] = useState<'cart' | 'booking'>();
  const [choice, setChoice] = useState<'cart' | 'booking'>();
  const [result, setResult] = useState<{ variantId: string; message: string; added: boolean }>();
  const cartSchedule = cart.state.schedule;

  const store = async (target: 'cart' | 'booking', nextSchedule?: CartSchedule) => {
    setChoice(undefined);
    setBusy(target);
    setResult(undefined);
    try {
      await cartStore.add(line, target === 'booking' ? 'ENSURE' : 'ADD', nextSchedule);
      if (target === 'booking') {
        onOpenBooking(true);
        return;
      }
      setResult({
        variantId: line.variantId,
        added: true,
        message: `Đã thêm vào giỏ. Giỏ có ${cartUnits(cartStore.getSnapshot().state.lines)} bộ.`,
      });
    } catch (error) {
      if (target === 'booking' && !wasRefused(error)) {
        onOpenBooking(false);
        return;
      }
      setResult({
        variantId: line.variantId,
        added: false,
        message: wasRefused(error)
          ? (error as Error).message
          : 'Chưa lưu được vào giỏ. Hãy kiểm tra giỏ rồi thử lại, hoặc chọn Thuê ngay.',
      });
    } finally {
      setBusy(undefined);
    }
  };
  const start = (target: 'cart' | 'booking') => {
    const mustChoose =
      schedule &&
      cartSchedule &&
      cart.state.lines.length > 0 &&
      Date.parse(cartSchedule.pickup) > Date.now() &&
      !sameSchedule(schedule, cartSchedule);
    if (mustChoose) setChoice(target);
    else void store(target, schedule);
  };
  const waiting = disabled || cart.status === 'loading' || !!busy;

  return (
    <>
      <div className="costume-detail-start">
        <Button
          variant="secondary"
          disabled={waiting}
          loading={busy === 'cart'}
          onClick={() => start('cart')}
        >
          Thêm vào giỏ
        </Button>
        <Button disabled={waiting} loading={busy === 'booking'} onClick={() => start('booking')}>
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
              <button type="button" className="text-button" onClick={() => onOpenBooking(true)}>
                Xem giỏ
              </button>
            )}
          </>
        )}
      </p>
      {choice && cartSchedule && schedule && (
        <DetailDialog
          title="Giỏ đang dùng lịch khác"
          closeLabel="Đóng, không thêm vào giỏ"
          className="cart-schedule-dialog"
          onClose={() => setChoice(undefined)}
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
            <Button variant="secondary" onClick={() => void store(choice)}>
              Giữ lịch của giỏ
            </Button>
            <Button onClick={() => void store(choice, schedule)}>Đổi cả giỏ sang lịch này</Button>
          </div>
        </DetailDialog>
      )}
    </>
  );
}
