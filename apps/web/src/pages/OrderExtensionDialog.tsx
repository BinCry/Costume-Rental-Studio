import { useEffect, useState } from 'react';
import { extendOrder, previewOrderExtension, type ExtensionPreview } from '../api/client';
import { KeyFacts } from '../components/studio';
import { money } from '../components/support';
import { Button, ConfirmDialog, Feedback } from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';

export function OrderExtensionDialog({
  orderCode,
  newDueAt,
  reason,
  onClose,
  onExtended,
}: {
  orderCode: string;
  newDueAt: string;
  reason: string;
  onClose: () => void;
  onExtended: () => void;
}) {
  const [preview, setPreview] = useState<ExtensionPreview>();
  const [issue, setIssue] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void previewOrderExtension(orderCode, newDueAt).then(
      (result) => {
        if (active) setPreview(result);
      },
      (error: unknown) => {
        if (active)
          setIssue(error instanceof Error ? error.message : 'Chưa tính được phí gia hạn.');
      },
    );
    return () => {
      active = false;
    };
  }, [orderCode, newDueAt, revision]);

  const submit = async () => {
    if (!preview || busy) return;
    setBusy(true);
    try {
      await extendOrder(orderCode, preview.version, preview.newDueAt, reason);
      onExtended();
    } catch (error) {
      setPreview(undefined);
      setIssue(error instanceof Error ? error.message : 'Chưa gia hạn được đơn.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`Gia hạn đơn ${orderCode}`}
      confirmText="Xác nhận gia hạn"
      confirmDisabled={!preview}
      loading={busy}
      onConfirm={() => void submit()}
      onClose={onClose}
    >
      {preview && (
        <KeyFacts
          rows={[
            { label: 'Hạn trả mới', value: formatVietnamDateTime(preview.newDueAt) },
            { label: 'Số bộ gia hạn', value: preview.itemCount },
            { label: 'Phí phát sinh', value: money(Number(preview.additionalFeeVnd)) },
            { label: 'Lý do', value: reason },
          ]}
        />
      )}
      {!preview && !issue && <Feedback title="Đang tính phí gia hạn" />}
      {issue && (
        <Feedback
          tone="warning"
          title="Chưa thể gia hạn"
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
    </ConfirmDialog>
  );
}
