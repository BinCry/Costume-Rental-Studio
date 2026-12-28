import { Fragment, useState } from 'react';
import {
  reconcileOnlineCheckouts,
  type OnlineCheckout,
  type SettlementSnapshot,
} from '../api/client';
import { money } from '../components/support';
import { Button, Feedback } from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';

const purposeLabel = { RENTAL: 'tiền thuê', DEPOSIT: 'tiền cọc', EXTRA: 'phụ phí' };

/** Cho nhân viên biết khoản nào đang chờ khách trả online và cách xử lý ngay tại quầy. */
export function OnlineCheckoutNotice({
  orderId,
  checkouts,
  canCollect,
  onUpdated,
}: {
  orderId: string;
  checkouts: OnlineCheckout[];
  canCollect: boolean;
  onUpdated: (snapshot: SettlementSnapshot) => void;
}) {
  const [busy, setBusy] = useState<'REFRESH' | 'CANCEL'>();
  const [message, setMessage] = useState('');
  if (!checkouts.length) return null;

  const run = async (action: 'REFRESH' | 'CANCEL') => {
    setBusy(action);
    setMessage('');
    try {
      const snapshot = await reconcileOnlineCheckouts(orderId, action);
      if (snapshot.onlineCheckouts?.length) setMessage('payOS chưa ghi nhận đủ tiền cho link này.');
      onUpdated(snapshot);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Chưa kiểm tra được với payOS.');
    } finally {
      setBusy(undefined);
    }
  };
  const issue = checkouts.find((checkout) => checkout.issue)?.issue;

  return (
    <Feedback
      tone="warning"
      className="online-checkout-notice"
      title="Khách đang có link thanh toán online chưa hoàn tất"
      action={
        canCollect && (
          <div className="pickup-qr-actions">
            <Button
              variant="secondary"
              disabled={!!busy}
              loading={busy === 'REFRESH'}
              onClick={() => void run('REFRESH')}
            >
              Kiểm tra thanh toán
            </Button>
            {!issue && (
              <Button
                variant="quiet"
                disabled={!!busy}
                loading={busy === 'CANCEL'}
                onClick={() => void run('CANCEL')}
              >
                Đóng link, thu tại quầy
              </Button>
            )}
          </div>
        )
      }
    >
      {checkouts.map((checkout) => (
        <Fragment key={checkout.id}>
          Khoản chờ: {purposeLabel[checkout.purpose]} {money(Number(checkout.amountVnd))}
          {checkout.expiresAt && `, link hết hạn lúc ${formatVietnamDateTime(checkout.expiresAt)}`}.
          <br />
        </Fragment>
      ))}
      {issue ??
        'Nếu khách đã chuyển, bấm “Kiểm tra thanh toán”. Nếu khách muốn trả tại quầy, đóng link rồi thu tiền như bình thường.'}
      {message && (
        <>
          <br />
          <strong>{message}</strong>
        </>
      )}
    </Feedback>
  );
}
