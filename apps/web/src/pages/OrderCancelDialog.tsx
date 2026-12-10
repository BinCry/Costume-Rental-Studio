import { useEffect, useState } from 'react';
import {
  cancelOrder,
  previewOrderCancellation,
  type CancellationPreview,
  type CancellationSource,
} from '../api/client';
import { KeyFacts } from '../components/studio';
import { money } from '../components/support';
import { Button, ConfirmDialog, Feedback, SelectField, TextAreaField } from '../components/ui';

export function OrderCancelDialog({
  orderCode,
  staff = false,
  title = 'Hủy đơn thuê',
  onClose,
  onCancelled,
}: {
  orderCode: string;
  staff?: boolean;
  title?: string;
  onClose: () => void;
  onCancelled: (reason: string) => void;
}) {
  const [source, setSource] = useState<CancellationSource>(staff ? 'STUDIO' : 'CUSTOMER');
  const [preview, setPreview] = useState<CancellationPreview>();
  const [reason, setReason] = useState('');
  const [issue, setIssue] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void previewOrderCancellation(orderCode, source).then(
      (result) => {
        if (active) setPreview(result);
      },
      (error: unknown) => {
        if (active)
          setIssue(error instanceof Error ? error.message : 'Chưa tính được số tiền khi hủy.');
      },
    );
    return () => {
      active = false;
    };
  }, [orderCode, source, revision]);

  const submit = async () => {
    if (!preview || !reason.trim() || busy) return;
    setIssue('');
    setBusy(true);
    try {
      await cancelOrder(orderCode, preview.version, reason.trim(), {
        source,
        expectedCancellation: { feeVnd: preview.feeVnd, refundVnd: preview.refundVnd },
      });
      onCancelled(reason.trim());
    } catch (error) {
      setPreview(undefined);
      setIssue(error instanceof Error ? error.message : 'Chưa hủy được đơn.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={title}
      confirmText={
        Number(preview?.refundVnd ?? 0) > 0 ? 'Hủy và yêu cầu hoàn tiền' : 'Xác nhận hủy'
      }
      danger
      loading={busy}
      confirmDisabled={!preview || !reason.trim() || Boolean(issue)}
      onConfirm={() => void submit()}
      onClose={onClose}
    >
      {staff && (
        <SelectField
          label="Người đề nghị hủy"
          value={source}
          disabled={busy}
          onChange={(event) => {
            setPreview(undefined);
            setIssue('');
            setSource(event.target.value as CancellationSource);
          }}
        >
          <option value="STUDIO">Studio</option>
          <option value="CUSTOMER">Khách thuê</option>
        </SelectField>
      )}
      {preview ? (
        <KeyFacts
          rows={[
            { label: 'Đã thu', value: money(Number(preview.paidVnd)) },
            { label: 'Phí hủy', value: money(Number(preview.feeVnd)) },
            { label: 'Số tiền hoàn', value: money(Number(preview.refundVnd)) },
            ...(Number(preview.refundVnd) > 0 && preview.refundSlaBusinessDays
              ? [{ label: 'Dự kiến hoàn', value: `${preview.refundSlaBusinessDays} ngày làm việc` }]
              : []),
          ]}
        />
      ) : (
        !issue && <Feedback title="Đang tính số tiền khi hủy" />
      )}
      {issue && (
        <Feedback
          title="Chưa thể xác nhận hủy"
          tone="warning"
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setIssue('');
                setRevision((value) => value + 1);
              }}
            >
              Tải lại đơn
            </Button>
          }
        >
          {issue}
        </Feedback>
      )}
      <TextAreaField
        label="Lý do hủy (bắt buộc)"
        hint="Nút xác nhận chỉ bấm được sau khi nhập lý do."
        value={reason}
        rows={2}
        maxLength={10_000}
        disabled={busy}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmDialog>
  );
}
