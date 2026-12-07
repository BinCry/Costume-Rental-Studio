import { useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { paymentCheckoutUrl, type PickupQrCheckout } from '../api/client';
import { money } from '../components/support';
import { Button, Feedback, StatusLabel } from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';

export type PickupQrAction = 'CREATE' | 'REFRESH' | 'CANCEL';

export function PickupQrPayment({
  available,
  ready,
  paid,
  amount,
  checkout,
  busy,
  issue,
  onAction,
}: {
  available: boolean;
  ready: boolean;
  paid: boolean;
  amount: number;
  checkout?: PickupQrCheckout | null;
  busy?: PickupQrAction;
  issue?: string;
  onAction: (action: PickupQrAction) => void;
}) {
  const [now, setNow] = useState(Date.now);
  const deadline = Date.parse(checkout?.expiresAt ?? '');
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deadline]);

  if (paid)
    return (
      <Feedback
        tone="success"
        title={checkout?.status === 'SUCCEEDED' ? 'payOS đã xác nhận thanh toán' : 'Đã thu đủ tiền'}
      />
    );
  if (!available)
    return (
      <Feedback tone="warning" title="Thanh toán QR chưa được bật">
        Chi nhánh có thể chọn tiền mặt để tiếp tục.
      </Feedback>
    );

  const pending = checkout?.status === 'PENDING';
  const expired = pending && deadline <= now;
  const canScan =
    pending && !expired && !checkout.issue && checkout.providerStatus !== 'PROCESSING';
  const qrCode = canScan ? checkout.qrCode : null;
  const checkoutUrl = canScan ? paymentCheckoutUrl(checkout.checkoutUrl) : undefined;
  const initializing = canScan && !qrCode && !checkoutUrl;
  const closed = checkout?.status === 'CANCELLED' || checkout?.status === 'FAILED';
  const status =
    checkout?.issue || expired || checkout?.providerStatus === 'PROCESSING'
      ? 'Đang đối soát'
      : pending
        ? initializing
          ? 'Đang tạo mã'
          : 'Chờ thanh toán'
        : closed
          ? checkout.providerStatus === 'EXPIRED'
            ? 'Mã đã hết hạn'
            : 'Mã đã đóng'
          : undefined;

  return (
    <section className="pickup-qr-payment" aria-label="Thanh toán bằng mã QR" aria-busy={!!busy}>
      {qrCode && (
        <div className="pickup-qr-image">
          <QRCodeCanvas
            value={qrCode}
            size={224}
            marginSize={4}
            level="M"
            style={{ width: '100%', height: 'auto' }}
            role="img"
            aria-label="Mã VietQR để thanh toán tổng tiền tại quầy"
          />
        </div>
      )}
      <div className="pickup-qr-details">
        <div className="pickup-qr-amount">
          <span>Số tiền chuyển khoản</span>
          <strong>{money(pending ? Number(checkout.amountVnd) : amount)}</strong>
        </div>
        {status && (
          <div role="status">
            <StatusLabel text={status} tone={pending ? 'warning' : 'info'} />
          </div>
        )}
        {checkout?.issue ? (
          <p className="field-hint">{checkout.issue}</p>
        ) : expired ? (
          <p className="field-hint">
            Mã đã hết thời gian quét. Kiểm tra trạng thái trước khi tạo mã mới.
          </p>
        ) : qrCode ? (
          <p className="field-hint">
            Khách quét mã bằng ứng dụng ngân hàng.
            {checkout?.expiresAt && ` Mã dùng đến ${formatVietnamDateTime(checkout.expiresAt)}.`}
          </p>
        ) : checkoutUrl ? (
          <p className="field-hint">
            <a href={checkoutUrl} target="_blank" rel="noreferrer">
              Mở QR trên payOS
            </a>
          </p>
        ) : null}
        {issue && (
          <p className="field-error" role="alert">
            {issue}
          </p>
        )}
        <div className="pickup-qr-actions">
          {(!pending || initializing) && (
            <Button
              disabled={!ready || !!busy}
              loading={busy === 'CREATE'}
              onClick={() => onAction('CREATE')}
            >
              {initializing ? 'Thử tạo lại mã QR' : 'Tạo mã QR'}
            </Button>
          )}
          {pending && (
            <>
              <Button
                variant="secondary"
                disabled={!!busy}
                loading={busy === 'REFRESH'}
                onClick={() => onAction('REFRESH')}
              >
                Kiểm tra thanh toán
              </Button>
              {!checkout.issue && (
                <Button
                  variant="quiet"
                  disabled={!!busy}
                  loading={busy === 'CANCEL'}
                  onClick={() => onAction('CANCEL')}
                >
                  Hủy mã QR
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
