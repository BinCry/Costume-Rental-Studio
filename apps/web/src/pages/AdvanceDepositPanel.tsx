import { useEffect, useState } from 'react';
import {
  createPaymentCheckout,
  getOrderSettlement,
  paymentCheckoutUrl,
  refreshAdvanceDeposit,
} from '../api/client';
import { KeyFacts, Panel } from '../components/studio';
import { money } from '../components/support';
import { Button, Feedback } from '../components/ui';
import type { CustomerOrder } from '../fixtures/studio';
import { formatVietnamDateTime } from '../utils/date-format';

export function AdvanceDepositPanel({
  order,
  checkoutState,
  onOrderChanged,
}: {
  order: CustomerOrder;
  checkoutState?: string | null;
  onOrderChanged: () => void;
}) {
  const amount = order.advanceDepositVnd ?? 0;
  const deadline = Date.parse(order.depositHoldUntil ?? '');
  const [expired, setExpired] = useState(() => !(deadline > Date.now()));
  const [busy, setBusy] = useState('');
  const [issue, setIssue] = useState('');
  const [paymentIssue, setPaymentIssue] = useState('');
  const returned = checkoutState === 'return' || checkoutState === 'cancel';
  const checkingPayment = checkoutState === 'return';

  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deadline]);

  useEffect(() => {
    if (!returned) return;
    let active = true;
    let timer: number | undefined;
    const check = async (attempt: number) => {
      try {
        const result = await (attempt === 0
          ? refreshAdvanceDeposit(order.id)
          : getOrderSettlement(order.id));
        if (active && result.advanceDepositIssue) {
          setPaymentIssue(result.advanceDepositIssue);
          return;
        }
        if (active && result.status !== 'PENDING_DEPOSIT') {
          onOrderChanged();
          return;
        }
      } catch {
        // The webhook can still finish the payment; recheck the saved status.
      }
      if (active && attempt < 4) timer = window.setTimeout(() => void check(attempt + 1), 3_000);
    };
    timer = window.setTimeout(() => void check(0), 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [onOrderChanged, order.id, returned]);

  const update = async () => {
    setBusy('refresh');
    setIssue('');
    try {
      const result = await refreshAdvanceDeposit(order.id);
      setPaymentIssue(result.advanceDepositIssue ?? '');
      if (result.status !== 'PENDING_DEPOSIT') onOrderChanged();
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Chưa cập nhật được trạng thái cọc.');
    } finally {
      setBusy('');
    }
  };

  const pay = async () => {
    setBusy('checkout');
    setIssue('');
    try {
      const checkout = await createPaymentCheckout(order.id, 'DEPOSIT', amount, { advance: true });
      if (checkout.payment.status === 'SUCCEEDED') {
        onOrderChanged();
        return;
      }
      const url = paymentCheckoutUrl(checkout.checkoutUrl);
      if (checkout.payment.status !== 'PENDING' || !url)
        throw new Error('Phiên đặt cọc chưa sẵn sàng. Hãy cập nhật trạng thái đơn.');
      window.location.assign(url);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Chưa mở được trang đặt cọc.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Panel
      title="Đặt cọc giữ chỗ"
      action={
        <Button variant="quiet" disabled={Boolean(busy)} onClick={() => void update()}>
          {busy === 'refresh' ? 'Đang cập nhật…' : 'Cập nhật trạng thái'}
        </Button>
      }
    >
      <KeyFacts
        rows={[
          { label: 'Cọc giữ chỗ (trả ngay)', value: money(amount) },
          { label: 'Cọc còn lại', value: money(order.deposit - amount) },
          { label: 'Tiền thuê', value: money(order.rental) },
          { label: 'Tổng trả khi nhận đồ', value: money(order.rental + order.deposit - amount) },
          ...(order.depositHoldUntil
            ? [{ label: 'Giữ bộ đến', value: formatVietnamDateTime(order.depositHoldUntil) }]
            : []),
        ]}
      />
      {paymentIssue && (
        <Feedback tone="warning" title="Cọc đang được đối soát">
          {paymentIssue}
        </Feedback>
      )}
      {!paymentIssue && (expired || checkingPayment || checkoutState === 'retry') && (
        <Feedback
          tone="info"
          title={
            expired
              ? 'Đang kiểm tra phiên hết hạn'
              : checkingPayment
                ? 'Đang xác minh giao dịch'
                : 'Tiếp tục đặt cọc'
          }
        >
          {expired || checkingPayment
            ? 'Studio sẽ cập nhật đơn khi xác định được giao dịch.'
            : 'Trang thanh toán chưa mở. Thử lại trên đơn này.'}
        </Feedback>
      )}
      {issue && (
        <Feedback tone="danger" title="Chưa thể tiếp tục">
          {issue}
        </Feedback>
      )}
      {!paymentIssue && !expired && !checkingPayment && amount > 0 && (
        <Button loading={busy === 'checkout'} disabled={Boolean(busy)} onClick={() => void pay()}>
          Đặt cọc {money(amount)}
        </Button>
      )}
    </Panel>
  );
}
