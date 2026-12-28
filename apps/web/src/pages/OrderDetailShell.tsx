import { useEffect, useRef, useState } from 'react';
import type { Navigate } from '../App';
import {
  Button,
  ConfirmDialog,
  DateTimeField,
  EmptyState,
  Feedback,
  Field,
  Icon,
  MoneyBreakdown,
  SelectField,
  StatusLabel,
  TextAreaField,
  Skeleton,
} from '../components/ui';
import {
  money,
  staffOrderStatus as orderStatus,
  returnConditionLabel,
} from '../components/support';
import { useFixtureResource } from '../components/useFixtureResource';
import { branches, fixtureAdapter, returnSnapshots } from '../fixtures/adapter';
import type { DemoScenario, Order } from '../fixtures/types';
import {
  ApiClientError,
  apiEnabled,
  getOrderSettlement,
  getReturnSettlementOrder,
  completeOrderSettlement,
  assessOrderReturn,
  prepareOrderSettlement,
  listOrderRefunds,
  createDepositRefund,
  completeDepositRefund,
  createPickupQrCheckout,
  hasAccessToken,
  listOrderPayments,
  pickupOrder as pickupApiOrder,
  recordBankTransferPayment,
  recordCashPayment,
  reconcilePickupQrCheckout,
  returnOrder as returnApiOrder,
  validatePickupOrder,
  type SettlementSnapshot,
  type ReturnSettlementOrderDetails,
  type OrderRefundRecord,
  type PaymentRecord,
  type RefundConfirmation,
  uploadRentalEvidence,
} from '../api/client';
import { OnlineCheckoutNotice } from './OnlineCheckoutNotice';
import { PickupQrPayment, type PickupQrAction } from './PickupQrPayment';
import { collectionLine } from '../utils/money-lines';
import { toDateTimeLocal } from '../utils/rental-period';
import { displayPhone } from '../utils/phone';

function parseVndAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function completionSummary(snapshot?: SettlementSnapshot): string {
  if (!snapshot) return 'Đơn đã chuyển sang Hoàn tất. Bộ trang phục được chuyển sang vệ sinh.';
  const amount = (value?: string) => parseVndAmount(value) ?? 0;
  const parts = [
    `Đã thu tiền thuê ${settlementMoney(snapshot.rental.paidVnd)}`,
    `cọc ${settlementMoney(snapshot.deposit.paidVnd)}`,
  ];
  if (amount(snapshot.deposit.deductionVnd) > 0)
    parts.push(`trừ vào cọc ${settlementMoney(snapshot.deposit.deductionVnd)}`);
  if (amount(snapshot.extra.paidVnd) > 0)
    parts.push(`thu thêm ${settlementMoney(snapshot.extra.paidVnd)}`);
  parts.push(`đã hoàn khách ${settlementMoney(snapshot.deposit.refundedVnd)}`);
  return `Đơn đã chuyển sang Hoàn tất. ${parts.join(', ')}.`;
}

function settlementMoney(value: unknown): string {
  const amount = parseVndAmount(value);
  return amount === null ? 'Chưa có dữ liệu' : money(amount);
}

const loadOrders = (scenario: DemoScenario) => fixtureAdapter.listOrders(scenario);

type ReturnWorkflowDetailsResource =
  | { orderId: string; requestKey: string; status: 'loading' }
  | {
      orderId: string;
      requestKey: string;
      status: 'success';
      details: ReturnSettlementOrderDetails;
    }
  | { orderId: string; requestKey: string; status: 'error'; message: string };
type RefundsResource =
  | { orderId: string; requestKey: string; status: 'loading' }
  | { orderId: string; requestKey: string; status: 'success'; refunds: OrderRefundRecord[] }
  | { orderId: string; requestKey: string; status: 'error'; message: string };

function amountText(value: string | number | bigint | null | undefined) {
  return String(value ?? '0');
}
function validVndInput(value: string) {
  return /^\d+$/.test(value);
}
function inspectionLabel(status: string | null | undefined) {
  if (status === 'PENDING_ASSESSMENT') return 'Chờ lưu kết quả kiểm';
  if (status === 'PASSED') return 'Đã kiểm · không hư hỏng, đủ đồ';
  if (status === 'HAS_DAMAGE') return 'Đã kiểm · có hư hỏng/thiếu';
  if (status === 'HAS_MISSING_ITEM') return 'Đã kiểm · có đồ thiếu';
  return status ?? 'Chưa có trạng thái';
}
function refundLabel({ status, paymentPurpose }: OrderRefundRecord) {
  if (status === 'COMPLETED') return paymentPurpose === 'DEPOSIT' ? 'Đã hoàn cọc' : 'Đã hoàn tiền';
  if (status === 'PROCESSING' || status === 'REQUESTED' || status === 'PENDING')
    return 'Đang chờ xử lý';
  if (status === 'FAILED') return 'Thất bại';
  if (status === 'CANCELLED') return 'Đã hủy';
  return status;
}

function isPendingRefund(refund: OrderRefundRecord) {
  return refund.status === 'REQUESTED' || refund.status === 'PROCESSING';
}

function ReturnSettlementWorkflow({
  order,
  snapshot,
  canReadPayments,
  canAssess,
  canPrepare,
  canCollect,
  canApproveRefund,
  canComplete,
  onRefresh,
  onRefreshSettlement,
  onCompleted,
}: {
  order: Order;
  snapshot?: SettlementSnapshot;
  canReadPayments: boolean;
  canAssess: boolean;
  canPrepare: boolean;
  canCollect: boolean;
  canApproveRefund: boolean;
  canComplete: boolean;
  onRefresh: () => void;
  onRefreshSettlement: () => void;
  onCompleted?: (summary: string) => void;
}) {
  const closedBeforePickup = order.status === 'CANCELLED' || order.status === 'NO_SHOW';
  const refundLabelText = closedBeforePickup ? 'hoàn tiền' : 'hoàn cọc';
  const [reloadRevision, setReloadRevision] = useState(0);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    body: string;
    confirmText: string;
    run: () => Promise<void>;
  }>();
  const workflowKey = JSON.stringify([order.id, order.version, canReadPayments, reloadRevision]);
  const [detailsResource, setDetailsResource] = useState<ReturnWorkflowDetailsResource>({
    orderId: order.id,
    requestKey: workflowKey,
    status: 'loading',
  });
  const [refundsResource, setRefundsResource] = useState<RefundsResource>({
    orderId: order.id,
    requestKey: workflowKey,
    status: 'loading',
  });
  const [assessmentDraft, setAssessmentDraft] = useState<
    Record<string, { damage: string; missing: string }>
  >({});
  const [settlementDraft, setSettlementDraft] = useState({
    depositDeduction: '0',
    otherFee: '0',
    note: '',
  });
  const [busy, setBusy] = useState(false);
  const [extraMethod, setExtraMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [extraTransferReference, setExtraTransferReference] = useState('');
  const [extraAttemptKey, setExtraAttemptKey] = useState(() => crypto.randomUUID());
  const [depositSources, setDepositSources] = useState<{
    requestKey: string;
    payments?: PaymentRecord[];
    error?: string;
  }>();
  const [refundTargetId, setRefundTargetId] = useState('');
  const [refundAmountInput, setRefundAmountInput] = useState<string>();
  const [refundMethod, setRefundMethod] = useState<RefundConfirmation['method'] | ''>('');
  const [refundReference, setRefundReference] = useState('');
  const [cashRefundAttemptId, setCashRefundAttemptId] = useState(() => crypto.randomUUID());
  const [issue, setIssue] = useState('');
  const [message, setMessage] = useState('');
  const currentDetailsResource =
    detailsResource.orderId === order.id && detailsResource.requestKey === workflowKey
      ? detailsResource
      : undefined;
  const details =
    currentDetailsResource?.status === 'success' ? currentDetailsResource.details : undefined;
  const currentRefundsResource =
    refundsResource.orderId === order.id && refundsResource.requestKey === workflowKey
      ? refundsResource
      : undefined;
  const refunds =
    currentRefundsResource?.status === 'success' ? currentRefundsResource.refunds : undefined;
  const detailsLoading = !currentDetailsResource || currentDetailsResource.status === 'loading';
  const detailsError =
    currentDetailsResource?.status === 'error' ? currentDetailsResource.message : '';
  const refundsLoading =
    canReadPayments && (!currentRefundsResource || currentRefundsResource.status === 'loading');
  const refundsError =
    currentRefundsResource?.status === 'error' ? currentRefundsResource.message : '';
  const assessmentComplete =
    closedBeforePickup ||
    (!!details &&
      ['PASSED', 'HAS_DAMAGE', 'HAS_MISSING_ITEM'].includes(details.inspectionStatus ?? ''));
  const refundStage = closedBeforePickup ? order.status : 'RETURN_INSPECTION';
  const settlementEdited =
    !!details &&
    (settlementDraft.depositDeduction !== amountText(details.depositDeductionVnd) ||
      settlementDraft.otherFee !== amountText(details.otherFeeVnd) ||
      settlementDraft.note !== (details.settlementNote ?? '') ||
      details.items.some((item) =>
        [
          { key: item.id, ...item },
          ...item.accessories.map((accessory) => ({
            key: `${item.id}:${accessory.id}`,
            ...accessory,
          })),
        ].some(({ key, damageFeeVnd, missingFeeVnd }) => {
          const draft = assessmentDraft[key];
          return (
            draft &&
            (draft.damage !== amountText(damageFeeVnd) ||
              draft.missing !== amountText(missingFeeVnd))
          );
        }),
      ));
  const pendingRefunds = refunds?.filter(isPendingRefund) ?? [];
  const outstanding = parseVndAmount(snapshot?.outstandingVnd) ?? 0;
  const refundAwaitingConfirmation =
    parseVndAmount(snapshot?.deposit.refundInProgressVnd) ??
    pendingRefunds.reduce((total, refund) => total + (parseVndAmount(refund.amountVnd) ?? 0), 0);
  const refundStillDue = Math.max(
    0,
    (parseVndAmount(snapshot?.deposit.refundRemainingVnd) ?? 0) - refundAwaitingConfirmation,
  );
  const depositRefundAvailable = parseVndAmount(snapshot?.deposit.refundAvailableVnd) ?? 0;
  const currentDeduction = parseVndAmount(details?.depositDeductionVnd) ?? 0;
  const suggestedDeduction =
    currentDeduction +
    Math.min(parseVndAmount(snapshot?.extra.remainingVnd) ?? 0, depositRefundAvailable);
  const rentalRefundAvailable = closedBeforePickup
    ? (parseVndAmount(snapshot?.rental.refundAvailableVnd) ?? 0)
    : 0;
  const currentDepositSources =
    depositSources?.requestKey === workflowKey ? depositSources : undefined;
  const refundablePayments = (canPrepare && refunds ? (currentDepositSources?.payments ?? []) : [])
    .filter(
      (payment) =>
        payment.status === 'SUCCEEDED' &&
        (payment.purpose === 'DEPOSIT' || (closedBeforePickup && payment.purpose === 'RENTAL')),
    )
    .map((payment) => {
      const reserved = (refunds ?? [])
        .filter(
          (refund) =>
            refund.paymentId === payment.id &&
            (isPendingRefund(refund) || refund.status === 'COMPLETED'),
        )
        .reduce((total, refund) => total + (parseVndAmount(refund.amountVnd) ?? 0), 0);
      const available =
        payment.purpose === 'DEPOSIT' ? depositRefundAvailable : rentalRefundAvailable;
      const limit = Math.min(available, (parseVndAmount(payment.amountVnd) ?? 0) - reserved);
      return { payment, limit };
    })
    .filter(({ limit }) => Number.isSafeInteger(limit) && limit > 0);
  const selectedRefundTargetId =
    refundTargetId || pendingRefunds[0]?.id || refundablePayments[0]?.payment.id;
  const pendingRefund = pendingRefunds.find(({ id }) => id === selectedRefundTargetId);
  const refundSource = refundablePayments.find(
    ({ payment }) => payment.id === selectedRefundTargetId,
  );
  const refundTarget = pendingRefund ?? refundSource;
  const refundAmount = Number(refundAmountInput ?? refundSource?.limit);
  const validRefundAmount =
    !!refundSource &&
    Number.isSafeInteger(refundAmount) &&
    refundAmount > 0 &&
    refundAmount <= refundSource.limit &&
    (refundAmountInput === undefined || validVndInput(refundAmountInput));
  const reference = refundReference.trim();
  const duplicateReference = refunds?.some((refund) => refund.providerRefundId === reference);
  const validRefundMethod =
    refundMethod === 'CASH' ||
    (refundMethod === 'BANK_TRANSFER' &&
      !!reference &&
      reference.length <= 255 &&
      !duplicateReference);
  const canRecordRefund =
    canApproveRefund &&
    canReadPayments &&
    assessmentComplete &&
    details?.status === refundStage &&
    snapshot?.orderId === details.id &&
    snapshot.status === refundStage &&
    !!refunds &&
    !busy &&
    validRefundMethod &&
    (!!pendingRefund || (!settlementEdited && validRefundAmount));

  useEffect(() => {
    let active = true;
    void getReturnSettlementOrder(order.id)
      .then((loaded) => {
        if (!active) return;
        setDetailsResource({
          orderId: order.id,
          requestKey: workflowKey,
          status: 'success',
          details: loaded,
        });
        setAssessmentDraft(
          Object.fromEntries(
            loaded.items.map((item) => [
              item.id,
              { damage: amountText(item.damageFeeVnd), missing: amountText(item.missingFeeVnd) },
            ]),
          ),
        );
        setSettlementDraft({
          depositDeduction: amountText(loaded.depositDeductionVnd),
          otherFee: amountText(loaded.otherFeeVnd),
          note: loaded.settlementNote ?? '',
        });
      })
      .catch((caught: unknown) => {
        if (active)
          setDetailsResource({
            orderId: order.id,
            requestKey: workflowKey,
            status: 'error',
            message: caught instanceof Error ? caught.message : 'Không tải được biên bản kiểm tra.',
          });
      });
    if (canReadPayments) {
      void listOrderRefunds(order.id)
        .then((loaded) => {
          if (active)
            setRefundsResource({
              orderId: order.id,
              requestKey: workflowKey,
              status: 'success',
              refunds: loaded,
            });
        })
        .catch((caught: unknown) => {
          if (active)
            setRefundsResource({
              orderId: order.id,
              requestKey: workflowKey,
              status: 'error',
              message:
                caught instanceof Error ? caught.message : 'Không tải được trạng thái hoàn cọc.',
            });
        });
      if (canPrepare) {
        void listOrderPayments(order.id)
          .then((payments) => {
            if (active) setDepositSources({ requestKey: workflowKey, payments });
          })
          .catch((caught: unknown) => {
            if (active)
              setDepositSources({
                requestKey: workflowKey,
                error:
                  caught instanceof Error ? caught.message : 'Không tải được giao dịch thu cọc.',
              });
          });
      }
    }
    return () => {
      active = false;
    };
  }, [workflowKey, order.id, order.version, canReadPayments, canPrepare, reloadRevision]);

  const refreshWorkflow = () => {
    setMessage('');
    setReloadRevision((revision) => revision + 1);
    onRefresh();
  };
  const assess = async () => {
    if (details?.status !== 'RETURN_INSPECTION' || !canAssess || busy) return;
    const items = details.items.map((item) => {
      const fee = assessmentDraft[item.id] ?? {
        damage: amountText(item.damageFeeVnd),
        missing: amountText(item.missingFeeVnd),
      };
      return {
        orderItemId: item.id,
        damageFeeVnd: fee.damage,
        missingFeeVnd: fee.missing,
        accessories: item.accessories.map((accessory) => {
          const feeKey = `${item.id}:${accessory.id}`;
          const accessoryFee = assessmentDraft[feeKey] ?? {
            damage: amountText(accessory.damageFeeVnd),
            missing: amountText(accessory.missingFeeVnd),
          };
          return {
            accessoryId: accessory.id,
            damageFeeVnd: accessoryFee.damage,
            missingFeeVnd: accessoryFee.missing,
          };
        }),
      };
    });
    if (
      items.some(
        (item) =>
          !validVndInput(item.damageFeeVnd) ||
          !validVndInput(item.missingFeeVnd) ||
          item.accessories.some(
            (accessory) =>
              !validVndInput(accessory.damageFeeVnd) || !validVndInput(accessory.missingFeeVnd),
          ),
      )
    ) {
      setIssue('Nhập phí bằng số nguyên VND không âm cho từng bộ và phụ kiện.');
      return;
    }
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      await assessOrderReturn(order.id, details.version, items);
      setMessage('Đã lưu kết quả kiểm. Số tiền quyết toán bên dưới đã được cập nhật.');
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } catch (caught: unknown) {
      setIssue(caught instanceof Error ? caught.message : 'Không lưu được đánh giá.');
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };
  const prepare = async (depositDeduction = settlementDraft.depositDeduction) => {
    if (details?.status !== 'RETURN_INSPECTION' || !assessmentComplete || !canPrepare || busy)
      return;
    if (!validVndInput(depositDeduction) || !validVndInput(settlementDraft.otherFee)) {
      setIssue('Nhập khoản cấn trừ và phí khác bằng số nguyên VND không âm.');
      return;
    }
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      await prepareOrderSettlement(
        order.id,
        details.version,
        depositDeduction,
        settlementDraft.otherFee,
        settlementDraft.note,
      );
      setSettlementDraft((current) => ({ ...current, depositDeduction }));
      setMessage('Đã lưu quyết toán. Số tiền cần thu và cần hoàn bên dưới đã được cập nhật.');
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } catch (caught: unknown) {
      setIssue(caught instanceof Error ? caught.message : 'Không lưu được quyết toán.');
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };
  const collectExtra = async () => {
    if (!canCollect || !canReadPayments || busy || !details || !assessmentComplete) return;
    if (extraMethod === 'BANK_TRANSFER' && !extraTransferReference.trim()) {
      setIssue('Nhập mã giao dịch ngân hàng để đối chiếu trước khi ghi nhận.');
      return;
    }
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      const current = await getOrderSettlement(order.id);
      const amount = parseVndAmount(current.extra.remainingVnd);
      if (
        current.orderId !== order.id ||
        current.status !== 'RETURN_INSPECTION' ||
        amount === null ||
        amount <= 0
      )
        throw new ApiClientError(
          409,
          'SETTLEMENT_SNAPSHOT_STALE',
          'Số phí còn phải thu đã thay đổi. Tải lại quyết toán trước khi tiếp tục.',
        );
      const payments = await listOrderPayments(order.id);
      if (
        payments.some(
          (payment) =>
            payment.purpose === 'EXTRA' && ['PENDING', 'PROCESSING'].includes(payment.status),
        )
      )
        throw new ApiClientError(
          409,
          'PAYMENT_RECONCILIATION_REQUIRED',
          'Đang có khoản thu bổ sung chờ xác minh. Đối soát khoản đó trước khi thử lại.',
        );
      if (extraMethod === 'CASH')
        await recordCashPayment(order.id, 'EXTRA', amount, extraAttemptKey);
      else
        await recordBankTransferPayment(order.id, 'EXTRA', amount, extraTransferReference.trim());
      setExtraAttemptKey(crypto.randomUUID());
      setMessage(`Đã ghi nhận khoản thu bổ sung ${money(amount)}. Đang cập nhật quyết toán.`);
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } catch (caught: unknown) {
      setIssue(caught instanceof Error ? caught.message : 'Không ghi nhận được khoản thu bổ sung.');
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };
  const recordRefund = async () => {
    if (!canRecordRefund || !refundMethod || (!pendingRefund && !refundSource)) return;
    const confirmation: RefundConfirmation =
      refundMethod === 'CASH'
        ? { method: 'CASH' }
        : { method: 'BANK_TRANSFER', transactionReference: reference };
    const attempt =
      confirmation.method === 'CASH'
        ? { ...confirmation, attemptId: cashRefundAttemptId }
        : confirmation;
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      const refund =
        pendingRefund ??
        (refundSource &&
          (await createDepositRefund(
            refundSource.payment.id,
            refundAmount,
            attempt,
            closedBeforePickup ? 'Hoàn khoản đã thu trước khi giao đồ' : undefined,
          )));
      if (!refund) return;
      setRefundTargetId(refund.id);
      await completeDepositRefund(refund.id, confirmation);
      setRefundTargetId('');
      setRefundAmountInput(undefined);
      setRefundMethod('');
      setRefundReference('');
      setCashRefundAttemptId(crypto.randomUUID());
      setMessage(
        closedBeforePickup
          ? `Đã ghi nhận hoàn ${money(Number(refund.amountVnd))} cho khách.`
          : `Đã ghi nhận hoàn cọc ${money(Number(refund.amountVnd))} cho khách. Đang cập nhật quyết toán.`,
      );
    } catch (caught: unknown) {
      setIssue(
        caught instanceof Error ? caught.message : `Không ghi nhận được ${refundLabelText}.`,
      );
    } finally {
      setReloadRevision((revision) => revision + 1);
      onRefreshSettlement();
      setBusy(false);
    }
  };
  const complete = async () => {
    if (!canComplete || !canReadPayments || busy || !details) return;
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      await completeOrderSettlement(order.id);
      setMessage('Đã hoàn tất đơn.');
      onCompleted?.(completionSummary(snapshot));
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } catch (caught: unknown) {
      setIssue(caught instanceof Error ? caught.message : 'Không thể hoàn tất đơn.');
      setReloadRevision((revision) => revision + 1);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };
  const setFee = (key: string, field: 'damage' | 'missing', value: string) => {
    setAssessmentDraft((current) => ({
      ...current,
      [key]: { ...(current[key] ?? { damage: '0', missing: '0' }), [field]: value },
    }));
  };

  return (
    <section
      className="task-card return-settlement-workflow"
      aria-labelledby="return-workflow-title"
    >
      {pendingConfirm && (
        <ConfirmDialog
          title={pendingConfirm.title}
          confirmText={pendingConfirm.confirmText}
          loading={busy}
          onClose={() => setPendingConfirm(undefined)}
          onConfirm={() => {
            const action = pendingConfirm.run;
            setPendingConfirm(undefined);
            void action();
          }}
        >
          <p>{pendingConfirm.body}</p>
        </ConfirmDialog>
      )}
      <div className="task-card-heading">
        {!closedBeforePickup && <span className="round-step">04</span>}
        <div>
          {!closedBeforePickup && <p className="eyebrow">KIỂM TRA VÀ QUYẾT TOÁN</p>}
          <h2 id="return-workflow-title">
            {closedBeforePickup ? 'Khoản cần hoàn' : 'Biên bản trả và bước tiếp theo'}
          </h2>
        </div>
      </div>
      {busy && (
        <p className="section-help" role="status" aria-live="polite">
          Đang xử lý…
        </p>
      )}
      {detailsLoading && (
        <Skeleton label={closedBeforePickup ? 'Đang tải giao dịch' : 'Đang tải biên bản trả đồ'} />
      )}
      {detailsError && (
        <Feedback tone="danger" title="Không tải được biên bản">
          {detailsError}
          <Button variant="secondary" disabled={busy} onClick={refreshWorkflow}>
            Tải lại trạng thái
          </Button>
        </Feedback>
      )}
      {details && (
        <>
          {!closedBeforePickup && (
            <>
              <Feedback
                tone={details.inspectionStatus === 'PENDING_ASSESSMENT' ? 'warning' : 'info'}
                title={inspectionLabel(details.inspectionStatus)}
              />
              <div className="return-assessment-list">
                {details.items.map((item, index) => {
                  const mappedItem = order.items.find((entry) => entry.id === item.id);
                  const draft = assessmentDraft[item.id] ?? {
                    damage: amountText(item.damageFeeVnd),
                    missing: amountText(item.missingFeeVnd),
                  };
                  return (
                    <fieldset className="check-unit" key={item.id}>
                      <legend>
                        {mappedItem?.costume ?? `Bộ ${index + 1}`} ·{' '}
                        {mappedItem?.variant ?? item.id}
                      </legend>
                      <p className="section-help">
                        {mappedItem?.unitCode ? `Mã bộ ${mappedItem.unitCode} · ` : ''}
                        {item.isMissing !== true &&
                          `Tình trạng trả: ${returnConditionLabel(item.returnConditionGrade)} · `}
                        {item.isMissing === true
                          ? 'Thất lạc'
                          : item.isMissing === false
                            ? 'Đã nhận lại'
                            : 'Chưa có dữ liệu'}
                      </p>
                      <div className="two-fields">
                        <Field
                          label="Phí hư hỏng (VND)"
                          type="text"
                          inputMode="numeric"
                          value={draft.damage}
                          disabled={!canAssess || busy}
                          aria-label={`Phí hư hỏng bộ ${mappedItem?.unitCode ?? item.id} VND`}
                          onChange={(event) => setFee(item.id, 'damage', event.target.value)}
                        />
                        <Field
                          label="Phí thiếu đồ (VND)"
                          type="text"
                          inputMode="numeric"
                          value={draft.missing}
                          disabled={!canAssess || busy}
                          aria-label={`Phí thiếu bộ ${mappedItem?.unitCode ?? item.id} VND`}
                          onChange={(event) => setFee(item.id, 'missing', event.target.value)}
                        />
                      </div>
                      {item.isMissing === true && Number(draft.missing) === 0 && (
                        <p className="field-hint" role="status">
                          Bộ thất lạc nhưng phí thiếu đồ đang là 0đ. Nhập phí đền nếu khách phải
                          trả.
                        </p>
                      )}
                      {item.accessories.map((accessory) => {
                        const key = `${item.id}:${accessory.id}`;
                        const accessoryDraft = assessmentDraft[key] ?? {
                          damage: amountText(accessory.damageFeeVnd),
                          missing: amountText(accessory.missingFeeVnd),
                        };
                        return (
                          <div className="return-accessory-assessment" key={accessory.id}>
                            <strong>
                              {accessory.accessoryName ?? 'Phụ kiện'} · đã trả{' '}
                              {accessory.quantityReturned === null ||
                              accessory.quantityReturned === undefined
                                ? 'Chưa ghi nhận'
                                : String(accessory.quantityReturned) +
                                  '/' +
                                  String(accessory.quantityOut)}
                            </strong>
                            <p className="section-help">
                              Tình trạng khi nhận trả: {returnConditionLabel(accessory.conditionIn)}
                            </p>
                            <div className="two-fields">
                              <Field
                                label="Phí hư hỏng phụ kiện (VND)"
                                type="text"
                                inputMode="numeric"
                                value={accessoryDraft.damage}
                                disabled={!canAssess || busy}
                                aria-label={`Phí hư hỏng phụ kiện ${accessory.accessoryName ?? accessory.id} VND`}
                                onChange={(event) => setFee(key, 'damage', event.target.value)}
                              />
                              <Field
                                label="Phí thiếu phụ kiện (VND)"
                                type="text"
                                inputMode="numeric"
                                value={accessoryDraft.missing}
                                disabled={!canAssess || busy}
                                aria-label={`Phí thiếu phụ kiện ${accessory.accessoryName ?? accessory.id} VND`}
                                onChange={(event) => setFee(key, 'missing', event.target.value)}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </fieldset>
                  );
                })}
              </div>
              {canAssess ? (
                <div className="task-final">
                  <Button
                    disabled={busy || details.items.length === 0}
                    loading={busy}
                    onClick={() => void assess()}
                  >
                    {details.inspectionStatus === 'PENDING_ASSESSMENT'
                      ? 'Lưu kết quả kiểm'
                      : 'Cập nhật kết quả kiểm'}
                  </Button>
                </div>
              ) : (
                <Feedback tone="warning" title="Bạn chưa có quyền đánh giá">
                  Nhờ quản lý chi nhánh nhập phí và lưu kết quả kiểm.
                </Feedback>
              )}
              {!assessmentComplete ? (
                <Feedback tone="warning" title="Chưa thể quyết toán">
                  Bấm Lưu kết quả kiểm cho tất cả bộ và phụ kiện trước. Chưa có khoản thu hoặc hoàn
                  cọc nào được ghi.
                </Feedback>
              ) : (
                <div className="return-settlement-form">
                  <h3>Chuẩn bị quyết toán</h3>
                  {canPrepare && suggestedDeduction > currentDeduction && (
                    <Feedback
                      tone="info"
                      title={`Gợi ý: trừ ${money(suggestedDeduction - currentDeduction)} vào tiền cọc`}
                      action={
                        <Button
                          variant="secondary"
                          disabled={busy || details.status !== 'RETURN_INSPECTION'}
                          onClick={() => void prepare(String(suggestedDeduction))}
                        >
                          Trừ vào cọc
                        </Button>
                      }
                    >
                      Khách không phải trả thêm tiền mặt; số cọc còn lại sẽ được hoàn. Nếu khách
                      muốn trả phí riêng, bỏ qua gợi ý này và dùng mục Thu phí còn thiếu.
                    </Feedback>
                  )}
                  <div className="two-fields">
                    <Field
                      label="Trừ phí vào tiền cọc (VND)"
                      type="text"
                      inputMode="numeric"
                      value={settlementDraft.depositDeduction}
                      disabled={!canPrepare || busy}
                      onChange={(event) =>
                        setSettlementDraft((current) => ({
                          ...current,
                          depositDeduction: event.target.value,
                        }))
                      }
                    />
                    <Field
                      label="Phí khác đã thống nhất với khách (VND)"
                      type="text"
                      inputMode="numeric"
                      value={settlementDraft.otherFee}
                      disabled={!canPrepare || busy}
                      onChange={(event) =>
                        setSettlementDraft((current) => ({
                          ...current,
                          otherFee: event.target.value,
                        }))
                      }
                    />
                  </div>
                  <TextAreaField
                    label="Ghi chú quyết toán"
                    rows={3}
                    value={settlementDraft.note}
                    disabled={!canPrepare || busy}
                    onChange={(event) =>
                      setSettlementDraft((current) => ({ ...current, note: event.target.value }))
                    }
                  />
                  {canPrepare ? (
                    <Button
                      disabled={
                        busy || details.status !== 'RETURN_INSPECTION' || !assessmentComplete
                      }
                      loading={busy}
                      onClick={() => void prepare()}
                    >
                      Lưu quyết toán
                    </Button>
                  ) : (
                    <Feedback tone="warning" title="Bạn chưa có quyền chuẩn bị quyết toán">
                      Nhờ quản lý chi nhánh lưu quyết toán.
                    </Feedback>
                  )}
                </div>
              )}
              {assessmentComplete &&
                canReadPayments &&
                (parseVndAmount(snapshot?.extra.remainingVnd) ?? 0) > 0 && (
                  <div className="return-settlement-form">
                    <h3>Thu phí còn thiếu</h3>
                    {snapshot && (
                      <p role="status">
                        Còn phải thu bổ sung:{' '}
                        <strong>{settlementMoney(snapshot.extra.remainingVnd)}</strong>
                      </p>
                    )}
                    {order.feeNote && <p className="section-help">{order.feeNote}</p>}
                    <SelectField
                      label="Phương thức thu"
                      value={extraMethod}
                      disabled={!canCollect || busy}
                      onChange={(event) =>
                        setExtraMethod(event.target.value as 'CASH' | 'BANK_TRANSFER')
                      }
                    >
                      <option value="CASH">Tiền mặt</option>
                      <option value="BANK_TRANSFER">Chuyển khoản (đã thấy tiền vào)</option>
                    </SelectField>
                    {extraMethod === 'BANK_TRANSFER' && (
                      <Field
                        label="Mã giao dịch ngân hàng"
                        type="text"
                        value={extraTransferReference}
                        disabled={!canCollect || busy}
                        onChange={(event) => setExtraTransferReference(event.target.value)}
                        hint="Nhập mã giao dịch đã nhìn thấy trên tài khoản Studio."
                      />
                    )}
                    {canCollect ? (
                      <Button
                        disabled={
                          busy ||
                          details.status !== 'RETURN_INSPECTION' ||
                          !assessmentComplete ||
                          !snapshot ||
                          (parseVndAmount(snapshot.extra.remainingVnd) ?? 0) <= 0 ||
                          (extraMethod === 'BANK_TRANSFER' && !extraTransferReference.trim())
                        }
                        loading={busy}
                        onClick={() =>
                          setPendingConfirm({
                            title: `Thu thêm ${money(parseVndAmount(snapshot?.extra.remainingVnd) ?? 0)}?`,
                            body: `Ghi nhận khách đã trả ${money(parseVndAmount(snapshot?.extra.remainingVnd) ?? 0)} bằng ${extraMethod === 'CASH' ? 'tiền mặt' : 'chuyển khoản'}. Chỉ bấm xác nhận khi tiền đã nhận đủ.`,
                            confirmText: 'Đã nhận tiền, ghi nhận',
                            run: collectExtra,
                          })
                        }
                      >
                        Ghi nhận khoản thu bổ sung
                      </Button>
                    ) : (
                      <Feedback tone="warning" title="Bạn chưa có quyền thu tiền">
                        Cần quyền thu thanh toán tại chi nhánh nhận đồ.
                      </Feedback>
                    )}
                  </div>
                )}
            </>
          )}
          {canReadPayments && (
            <div
              className="return-refund-history"
              id="return-refunds"
              tabIndex={-1}
              aria-live="polite"
            >
              <h3>Trạng thái {refundLabelText}</h3>
              {refundsLoading && <Skeleton label={`Đang tải giao dịch ${refundLabelText}`} />}
              {refundsError && (
                <Feedback tone="danger" title={`Không tải được giao dịch ${refundLabelText}`}>
                  {refundsError}
                  <Button variant="secondary" disabled={busy} onClick={refreshWorkflow}>
                    Tải lại trạng thái
                  </Button>
                </Feedback>
              )}
              {refunds &&
                (refunds.length ? (
                  <ul className="return-refund-list">
                    {refunds.map((refund) => (
                      <li key={refund.id}>
                        <strong>{settlementMoney(refund.amountVnd)}</strong>
                        {closedBeforePickup && refund.paymentPurpose && (
                          <span>
                            {refund.paymentPurpose === 'RENTAL' ? 'Tiền thuê' : 'Tiền cọc'}
                          </span>
                        )}
                        <span>{refundLabel(refund)}</span>
                        {refund.method === 'CASH' && <span>Tiền mặt</span>}
                        {refund.method === 'BANK_TRANSFER' && (
                          <span>
                            Chuyển khoản{refund.providerRefundId && ` · ${refund.providerRefundId}`}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="section-help">Chưa ghi nhận {refundLabelText}.</p>
                ))}
              {assessmentComplete && details.status === refundStage && canApproveRefund && (
                <div className="return-settlement-form">
                  {canPrepare &&
                    depositRefundAvailable + rentalRefundAvailable > 0 &&
                    !currentDepositSources && <Skeleton label="Đang tải khoản đã thu." />}
                  {currentDepositSources?.error && (
                    <Feedback tone="danger" title="Không tải được giao dịch thu cọc">
                      {currentDepositSources.error}
                      <Button variant="secondary" disabled={busy} onClick={refreshWorkflow}>
                        Tải lại giao dịch
                      </Button>
                    </Feedback>
                  )}
                  {(pendingRefunds.length > 0 || refundablePayments.length > 0) && (
                    <>
                      <SelectField
                        label={closedBeforePickup ? 'Khoản cần hoàn' : 'Khoản cọc cần hoàn'}
                        value={refundTarget ? selectedRefundTargetId : ''}
                        selectedText={
                          pendingRefund
                            ? `${settlementMoney(pendingRefund.amountVnd)} · Chờ xác nhận`
                            : refundSource
                              ? `${money(refundSource.limit)} · ${refundSource.payment.method === 'CASH' ? 'Tiền mặt' : 'Qua ngân hàng'}`
                              : undefined
                        }
                        disabled={busy}
                        onChange={(event) => {
                          setRefundTargetId(event.target.value);
                          setRefundAmountInput(undefined);
                          setRefundMethod('');
                          setRefundReference('');
                        }}
                      >
                        {!refundTarget && (
                          <option value="" disabled>
                            Chọn khoản cọc
                          </option>
                        )}
                        {pendingRefunds.map((refund) => (
                          <option key={refund.id} value={refund.id}>
                            {closedBeforePickup
                              ? refund.paymentPurpose === 'RENTAL'
                                ? 'Tiền thuê'
                                : 'Tiền cọc'
                              : 'Yêu cầu chờ xác nhận'}{' '}
                            · {settlementMoney(refund.amountVnd)}
                          </option>
                        ))}
                        {refundablePayments.map(({ payment, limit }) => (
                          <option key={payment.id} value={payment.id}>
                            {closedBeforePickup
                              ? payment.purpose === 'RENTAL'
                                ? 'Tiền thuê'
                                : 'Tiền cọc'
                              : payment.method === 'CASH'
                                ? 'Cọc tiền mặt'
                                : 'Cọc thanh toán qua ngân hàng'}
                            {` · đã thu ${money(Number(payment.amountVnd))}`}
                            {payment.transactionReference
                              ? ` · mã chuyển khoản ${payment.transactionReference}`
                              : ''}
                            {' · còn có thể hoàn '}
                            {money(limit)}
                          </option>
                        ))}
                      </SelectField>
                      {refundSource && (
                        <Field
                          label="Số tiền đã hoàn (VND)"
                          inputMode="numeric"
                          value={refundAmountInput ?? String(refundSource.limit)}
                          placeholder={String(refundSource.limit)}
                          maxLength={16}
                          disabled={busy}
                          onChange={(event) => {
                            setRefundTargetId(refundSource.payment.id);
                            setRefundAmountInput(event.target.value);
                          }}
                          hint={`Tối đa ${money(refundSource.limit)} cho khoản này.`}
                          error={
                            validRefundAmount
                              ? undefined
                              : `Nhập số nguyên dương, tối đa ${money(refundSource.limit)}.`
                          }
                        />
                      )}
                      {refundSource && settlementEdited && (
                        <p role="status">
                          Lưu kết quả kiểm và quyết toán vừa sửa trước khi ghi nhận hoàn cọc.
                        </p>
                      )}
                      {refundTarget && (
                        <SelectField
                          label={`Phương thức ${refundLabelText}`}
                          value={refundMethod}
                          disabled={busy}
                          onChange={(event) => {
                            setRefundTargetId(selectedRefundTargetId ?? '');
                            setRefundMethod(
                              event.target.value as RefundConfirmation['method'] | '',
                            );
                            setRefundReference('');
                          }}
                        >
                          <option value="" disabled>
                            Chọn phương thức
                          </option>
                          <option value="CASH">Tiền mặt</option>
                          <option value="BANK_TRANSFER">Chuyển khoản</option>
                        </SelectField>
                      )}
                      {refundTarget && refundMethod === 'CASH' && (
                        <p className="section-help">
                          Chỉ ghi nhận sau khi đã giao tiền mặt cho khách.
                        </p>
                      )}
                      {refundTarget && refundMethod === 'BANK_TRANSFER' && (
                        <Field
                          label={`Mã giao dịch ${refundLabelText}`}
                          value={refundReference}
                          required
                          maxLength={255}
                          disabled={busy}
                          onChange={(event) => {
                            setRefundTargetId(selectedRefundTargetId ?? '');
                            setRefundReference(event.target.value);
                          }}
                          hint="Nhập mã giao dịch sau khi đã chuyển tiền thành công cho khách."
                          error={
                            duplicateReference
                              ? 'Mã giao dịch này đã được ghi nhận cho đơn.'
                              : undefined
                          }
                        />
                      )}
                      <Button
                        disabled={!canRecordRefund}
                        loading={busy}
                        onClick={() =>
                          setPendingConfirm({
                            title: `Hoàn ${money(pendingRefund ? Number(pendingRefund.amountVnd) : refundAmount)} cho khách?`,
                            body: `Ghi nhận đã ${refundLabelText} ${money(pendingRefund ? Number(pendingRefund.amountVnd) : refundAmount)} bằng ${refundMethod === 'CASH' ? 'tiền mặt' : 'chuyển khoản'}. Chỉ bấm xác nhận sau khi đã đưa tiền hoặc chuyển khoản xong.`,
                            confirmText: `Đã ${refundLabelText}, ghi nhận`,
                            run: recordRefund,
                          })
                        }
                      >
                        Ghi nhận đã {refundLabelText}
                      </Button>
                      {!canRecordRefund && !busy && (
                        <p className="field-hint" role="status">
                          {!refundMethod
                            ? `Chọn phương thức ${refundLabelText} để ghi nhận.`
                            : refundMethod === 'BANK_TRANSFER' && !refundReference.trim()
                              ? 'Nhập mã giao dịch để ghi nhận.'
                              : ''}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {canComplete && (
            <div className="task-final">
              <Button
                disabled={
                  busy ||
                  !canReadPayments ||
                  snapshot?.orderId !== details.id ||
                  snapshot?.status !== 'RETURN_INSPECTION' ||
                  snapshot?.canComplete !== true ||
                  details.status !== 'RETURN_INSPECTION' ||
                  !assessmentComplete ||
                  detailsLoading ||
                  !!detailsError ||
                  refundsLoading ||
                  !!refundsError
                }
                loading={busy}
                onClick={() =>
                  setPendingConfirm({
                    title: 'Hoàn tất đơn?',
                    body: `${completionSummary(snapshot).replace('Đơn đã chuyển sang Hoàn tất. ', '')} Sau khi hoàn tất, đơn đóng lại và không ghi thêm khoản thu hay hoàn nào.`,
                    confirmText: 'Hoàn tất đơn',
                    run: complete,
                  })
                }
              >
                Hoàn tất đơn
              </Button>
              {!canReadPayments && <p role="status">Cần quyền xem thanh toán để hoàn tất đơn.</p>}
              {snapshot?.canComplete === false && (
                <div className="section-help" role="status">
                  {outstanding > 0 && <p>Còn phải thu {money(outstanding)}.</p>}
                  {refundStillDue > 0 && <p>Còn phải hoàn cọc {money(refundStillDue)}.</p>}
                  {refundAwaitingConfirmation > 0 && (
                    <p>Chờ xác nhận hoàn cọc {money(refundAwaitingConfirmation)}.</p>
                  )}
                  {canApproveRefund &&
                    assessmentComplete &&
                    (refundStillDue > 0 || refundAwaitingConfirmation > 0) && (
                      <a className="text-link" href="#return-refunds">
                        Đến phần hoàn cọc
                      </a>
                    )}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {issue && (
        <Feedback tone="danger" title="Thao tác chưa hoàn tất">
          {issue}
          <Button variant="secondary" disabled={busy} onClick={refreshWorkflow}>
            Tải lại trạng thái, không gửi lại thao tác
          </Button>
        </Feedback>
      )}
      {message && (
        <Feedback tone="success" title="Đã lưu">
          {message}
        </Feedback>
      )}
    </section>
  );
}

function lateLabel(ms: number) {
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 24) return `Trễ giờ nhận ${Math.floor(hours / 24)} ngày`;
  if (hours >= 1) return `Trễ giờ nhận ${hours} giờ`;
  return `Trễ giờ nhận ${Math.max(1, Math.floor(ms / 60_000))} phút`;
}

interface TaskProgress {
  matchedCodes?: string[];
  checks?: Record<string, boolean>;
  returnConditions?: Record<
    string,
    'PASSED' | 'PENDING_ASSESSMENT' | 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED'
  >;
  missingItems?: Record<string, boolean>;
  missingConfirmed?: Record<string, boolean>;
  missingNotes?: Record<string, string>;
  repairBlockedUntil?: Record<string, string>;
  returnAccessories?: Record<string, { quantityReturned: string; conditionIn: string }>;
  note?: string;
}
function readTaskProgress(mode: string, orderId: string): TaskProgress | undefined {
  if (!orderId || typeof window === 'undefined') return undefined;
  const key = `costume-rental.task-progress.${mode}.${orderId}`;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as TaskProgress | null;
    if (!saved) return undefined;
    return saved.matchedCodes?.length || Object.values(saved.missingItems ?? {}).some(Boolean)
      ? saved
      : undefined;
  } catch {
    window.sessionStorage.removeItem(key);
    return undefined;
  }
}

export function OrderDetailShell({
  scenario,
  mode,
  go,
  initialOrderId,
  initialBranch,
  canReadPayments = true,
  canCollectPayments = true,
  canReturn = true,
  canAssessReturn = true,
  canPrepareSettlement = true,
  canApproveRefund = false,
  canCompleteSettlement = true,
}: {
  scenario: DemoScenario;
  mode: 'handover' | 'return';
  go: Navigate;
  initialOrderId: string;
  initialBranch: string;
  canReadPayments?: boolean;
  canCollectPayments?: boolean;
  canReturn?: boolean;
  canAssessReturn?: boolean;
  canPrepareSettlement?: boolean;
  canApproveRefund?: boolean;
  canCompleteSettlement?: boolean;
}) {
  const realApiMode = apiEnabled && hasAccessToken();
  const [branch, setBranch] = useState(initialBranch);
  const [orderId, setOrderId] = useState(initialOrderId);
  const [initialProgress] = useState(() => readTaskProgress(mode, initialOrderId));
  const [progressRestored, setProgressRestored] = useState(Boolean(initialProgress));
  const [barcode, setBarcode] = useState('');
  const [matchedCode, setMatchedCode] = useState('');
  const [matchedCodes, setMatchedCodes] = useState<string[]>(initialProgress?.matchedCodes ?? []);
  const [scanIssue, setScanIssue] = useState('');
  const [partialReturnNotice, setPartialReturnNotice] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [taskStep, setTaskStep] = useState(0);
  const [checks, setChecks] = useState<Record<string, boolean>>(initialProgress?.checks ?? {});
  const [returnConditions, setReturnConditions] = useState<
    Record<string, 'PASSED' | 'PENDING_ASSESSMENT' | 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED'>
  >(initialProgress?.returnConditions ?? {});
  const [missingItems, setMissingItems] = useState<Record<string, boolean>>(
    initialProgress?.missingItems ?? {},
  );
  const [missingConfirmed, setMissingConfirmed] = useState<Record<string, boolean>>(
    initialProgress?.missingConfirmed ?? {},
  );
  const [missingNotes, setMissingNotes] = useState<Record<string, string>>(
    initialProgress?.missingNotes ?? {},
  );
  const [repairBlockedUntil, setRepairBlockedUntil] = useState<Record<string, string>>(
    initialProgress?.repairBlockedUntil ?? {},
  );
  const [repairScheduleValidity, setRepairScheduleValidity] = useState<Record<string, boolean>>({});
  const [returnAccessories, setReturnAccessories] = useState<
    Record<string, { quantityReturned: string; conditionIn: string }>
  >(initialProgress?.returnAccessories ?? {});
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | null>(null);
  const [rentPreview, setRentPreview] = useState(false);
  const [depositPreview, setDepositPreview] = useState(false);
  const [note, setNote] = useState(initialProgress?.note ?? '');
  const [pickupAction, setPickupAction] = useState<{
    orderId: string;
    busy?: PickupQrAction;
    issue?: string;
  }>();
  const pickupActionInFlight = useRef<string | null>(null);
  const [evidenceFiles, setEvidenceFiles] = useState<Record<string, File[]>>({});
  const evidenceCache = useRef(
    new Map<
      string,
      { files: File[]; evidence: Awaited<ReturnType<typeof uploadRentalEvidence>>[] }
    >(),
  );
  const [operationBusy, setOperationBusy] = useState(false);
  const [handoverConfirmOpen, setHandoverConfirmOpen] = useState(false);
  const [operationIssue, setOperationIssue] = useState('');
  const [operationIssueCode, setOperationIssueCode] = useState('');
  const [operationTime, setOperationTime] = useState(Date.now);
  const [settlementResource, setSettlementResource] = useState<
    | { orderId: string; status: 'loading' }
    | { orderId: string; status: 'success'; snapshot: SettlementSnapshot }
    | { orderId: string; status: 'error'; message: string }
  >();
  const [result, setResult] = useState<{
    text: string;
    signature: string;
    completed?: boolean;
  } | null>(null);
  // Giữ tiến độ quét/kiểm theo đơn trong phiên trình duyệt, để rời màn rồi quay lại không mất.
  // Ảnh không lưu được vào sessionStorage nên phải chọn lại.
  const progressKey = orderId ? `costume-rental.task-progress.${mode}.${orderId}` : '';
  useEffect(() => {
    if (!progressKey) return;
    if (!matchedCodes.length && !Object.values(missingItems).some(Boolean)) {
      window.sessionStorage.removeItem(progressKey);
      return;
    }
    window.sessionStorage.setItem(
      progressKey,
      JSON.stringify({
        matchedCodes,
        checks,
        returnConditions,
        missingItems,
        missingConfirmed,
        missingNotes,
        repairBlockedUntil,
        returnAccessories,
        note,
      }),
    );
  }, [
    progressKey,
    matchedCodes,
    checks,
    returnConditions,
    missingItems,
    missingConfirmed,
    missingNotes,
    repairBlockedUntil,
    returnAccessories,
    note,
  ]);
  useEffect(() => {
    if (!result?.completed || !progressKey) return;
    window.sessionStorage.removeItem(progressKey);
  }, [result, progressKey]);
  useEffect(() => {
    const unsavedEvidence = Object.values(evidenceFiles).some((files) => files.length > 0);
    if (!unsavedEvidence || result?.completed) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [evidenceFiles, result]);
  const { loading, data, error, retry } = useFixtureResource(scenario, loadOrders);
  const eligible = (data ?? []).filter(
    (entry) =>
      entry.branch === branch &&
      (mode === 'handover'
        ? entry.status === 'READY_FOR_PICKUP'
        : ['ACTIVE', 'RETURN_INSPECTION'].includes(entry.status) ||
          (realApiMode &&
            canReadPayments &&
            entry.id === orderId &&
            ['CANCELLED', 'NO_SHOW'].includes(entry.status))),
  );
  const order: Order | undefined = eligible.find((entry) => entry.id === orderId);
  const knownOrder = orderId ? (data ?? []).find((entry) => entry.id === orderId) : undefined;
  const notEligibleTitle = !knownOrder
    ? `Không tìm thấy đơn ${orderId} tại ${branch}`
    : knownOrder.branch !== branch
      ? `Đơn ${orderId} thuộc ${knownOrder.branch}. Đổi chi nhánh làm việc để xử lý.`
      : mode === 'handover'
        ? ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(knownOrder.status) &&
          knownOrder.apiPlannedDueAt &&
          Date.parse(knownOrder.apiPlannedDueAt) <= operationTime
          ? `Đơn ${orderId} đã quá hạn trả (${knownOrder.returnAt}) mà khách chưa nhận đồ nên không giao được nữa. Liên hệ khách để đặt lại lịch hoặc hủy đơn ở chi tiết đơn.`
          : ['CONFIRMED', 'PREPARING'].includes(knownOrder.status)
            ? `Đơn ${orderId} đang chuẩn bị, chưa thể giao. Hoàn tất kiểm bộ ở chi tiết đơn.`
            : knownOrder.status === 'ACTIVE'
              ? `Đơn ${orderId} đã giao cho khách. Dùng màn Nhận trả khi khách mang đồ về.`
              : `Đơn ${orderId} đang ở trạng thái ${orderStatus[knownOrder.status].text}, không cần giao.`
        : [
              'PENDING_CONFIRMATION',
              'PENDING_DEPOSIT',
              'CONFIRMED',
              'PREPARING',
              'READY_FOR_PICKUP',
            ].includes(knownOrder.status)
          ? `Đơn ${orderId} chưa giao cho khách nên chưa có gì để nhận trả.`
          : `Đơn ${orderId} đang ở trạng thái ${orderStatus[knownOrder.status].text}. Xem kết quả ở chi tiết đơn.`;
  const isScheduledHandover = realApiMode && mode === 'handover' && !!order;
  const pickupTime = Date.parse(order?.apiPlannedStartAt ?? '');
  const returnTime = Date.parse(order?.apiPlannedDueAt ?? '');
  const tooEarlyForPickup = isScheduledHandover && operationTime < pickupTime;
  const pickupPeriodEnded = isScheduledHandover && operationTime >= returnTime;
  useEffect(() => {
    if (!isScheduledHandover) return;
    const nextChangeAt = tooEarlyForPickup ? pickupTime : returnTime;
    if (!Number.isFinite(nextChangeAt) || nextChangeAt <= operationTime) return;
    const timer = window.setTimeout(
      () => setOperationTime(Date.now()),
      Math.min(nextChangeAt - operationTime + 1, 2_147_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [isScheduledHandover, operationTime, pickupTime, returnTime, tooEarlyForPickup]);
  const activeOrderId = order?.id;
  const settlementRequestEnabled = realApiMode && !!activeOrderId && canReadPayments;
  const currentSettlementResource =
    settlementRequestEnabled && settlementResource?.orderId === activeOrderId
      ? settlementResource
      : undefined;
  const backendSettlement =
    currentSettlementResource?.status === 'success'
      ? currentSettlementResource.snapshot
      : undefined;
  const settlementLoading =
    settlementRequestEnabled &&
    (!currentSettlementResource || currentSettlementResource.status === 'loading');
  const settlementError =
    currentSettlementResource?.status === 'error' ? currentSettlementResource.message : '';
  const rental = order?.money.find((line) => line.label === 'Tiền thuê');
  const deposit = order?.money.find((line) => line.label === 'Tiền cọc');
  const settlement = realApiMode ? undefined : order ? returnSnapshots[order.id] : undefined;
  const returnableItems =
    mode === 'return' && realApiMode
      ? (order?.items ?? []).filter((item) =>
          ['ACTIVE', 'CONFIRMED'].includes(item.apiAllocationStatus ?? ''),
        )
      : (order?.items ?? []);
  const operationItems = mode === 'return' ? returnableItems : (order?.items ?? []);
  const scannedItems = operationItems.filter(
    (item) => !!item.unitCode && matchedCodes.includes(item.unitCode),
  );
  const selectedReturnItems =
    mode === 'return'
      ? operationItems.filter(
          (item) =>
            (!!item.unitCode && matchedCodes.includes(item.unitCode)) || !!missingItems[item.id],
        )
      : scannedItems;
  const allReturnItemsScanned =
    !!order &&
    (order.status === 'RETURN_INSPECTION' || selectedReturnItems.length === returnableItems.length);
  const backendReturnReady =
    realApiMode && mode === 'return' && order?.status === 'RETURN_INSPECTION';
  const requiresChecks = order
    ? (mode === 'return' ? selectedReturnItems : order.items).flatMap((item) =>
        mode === 'return'
          ? missingItems[item.id]
            ? []
            : [`${item.id}-accessories`]
          : [`${item.id}-condition`, `${item.id}-accessories`],
      )
    : [];
  // Bộ thất lạc không có gì để đếm: phụ kiện của nó được ghi là trả 0.
  const accessoriesReviewed = (item: Order['items'][number]) =>
    !!missingItems[item.id] ||
    (item.accessories ?? []).every((accessory) => {
      if (!accessory.id) return false;
      const review = returnAccessories[`${item.id}:${accessory.id}`];
      if (!review || review.quantityReturned.trim() === '') return false;
      const quantity = Number(review.quantityReturned);
      return (
        Number.isInteger(quantity) &&
        quantity >= 0 &&
        quantity <= accessory.quantityOut &&
        (quantity === 0 || !!review.conditionIn)
      );
    });
  const accessoryReviewComplete =
    !realApiMode || mode !== 'return' || selectedReturnItems.every(accessoriesReviewed);
  const accessoryNeedsAssessment =
    realApiMode &&
    mode === 'return' &&
    selectedReturnItems.some((item) =>
      (missingItems[item.id] ? [] : (item.accessories ?? [])).some((accessory) => {
        const review = returnAccessories[`${item.id}:${accessory.id}`];
        return (
          (!!review && Number(review.quantityReturned) < accessory.quantityOut) ||
          (!!review?.conditionIn && ['FAIR', 'POOR', 'DAMAGED'].includes(review.conditionIn))
        );
      }),
    );
  const repairScheduleComplete =
    !realApiMode ||
    mode !== 'return' ||
    selectedReturnItems.every((item) => {
      if (missingItems[item.id] || !['POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? ''))
        return true;
      const value = repairBlockedUntil[item.id];
      return (
        !!value && Number.isFinite(Date.parse(value)) && repairScheduleValidity[item.id] === true
      );
    });
  const missingReportsComplete =
    !realApiMode ||
    mode !== 'return' ||
    selectedReturnItems.every(
      (item) =>
        !missingItems[item.id] || (!!missingConfirmed[item.id] && !!missingNotes[item.id]?.trim()),
    );
  const allChecked =
    backendReturnReady ||
    ((mode === 'return' ? selectedReturnItems.length > 0 : requiresChecks.length > 0) &&
      requiresChecks.every((key) => checks[key]) &&
      (mode === 'handover' ||
        selectedReturnItems.every(
          (item) => !!missingItems[item.id] || !!returnConditions[item.id],
        )) &&
      accessoryReviewComplete &&
      repairScheduleComplete &&
      missingReportsComplete);
  const needsAssessment =
    mode === 'return' &&
    (accessoryNeedsAssessment ||
      selectedReturnItems.some((item) => !!missingItems[item.id]) ||
      selectedReturnItems.some((item) =>
        realApiMode
          ? ['FAIR', 'POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? '')
          : returnConditions[item.id] === 'PENDING_ASSESSMENT',
      ));
  // Bộ thất lạc đã có ghi chú riêng, nên ô mô tả chung chỉ bắt buộc khi có đồ hỏng hoặc thiếu.
  const assessmentNoteRequired =
    accessoryNeedsAssessment ||
    selectedReturnItems.some(
      (item) =>
        !missingItems[item.id] &&
        (realApiMode
          ? ['FAIR', 'POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? '')
          : returnConditions[item.id] === 'PENDING_ASSESSMENT'),
    );
  const needsAssessmentNote =
    (assessmentNoteRequired && !note.trim()) ||
    (mode === 'return' &&
      selectedReturnItems.some(
        (item) =>
          !!missingItems[item.id] && (!missingConfirmed[item.id] || !missingNotes[item.id]?.trim()),
      ));
  const evidenceItems = mode === 'handover' ? (order?.items ?? []) : selectedReturnItems;
  const allEvidenceSelected =
    !realApiMode || evidenceItems.every((item) => (evidenceFiles[item.id]?.length ?? 0) > 0);
  // Nói đúng việc còn thiếu đầu tiên thay vì chỉ khóa nút.
  const nextCheckHint = () => {
    for (const item of evidenceItems) {
      const code = item.unitCode ?? item.costume;
      if (mode === 'return' && missingItems[item.id]) {
        if (!missingNotes[item.id]?.trim()) return `Bộ ${code}: ghi chú việc thất lạc.`;
        if (!missingConfirmed[item.id]) return `Bộ ${code}: tick ô xác nhận thất lạc.`;
      } else {
        if (mode === 'handover' && !checks[`${item.id}-condition`])
          return `Bộ ${code}: tick ô đã kiểm tra tình trạng.`;
        if (mode === 'return' && !returnConditions[item.id])
          return `Bộ ${code}: chọn tình trạng thực tế.`;
        if (
          mode === 'return' &&
          realApiMode &&
          ['POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? '') &&
          repairScheduleValidity[item.id] !== true
        )
          return `Bộ ${code}: nhập thời điểm dự kiến sửa xong.`;
        if (mode === 'return' && realApiMode && !accessoriesReviewed(item))
          return `Bộ ${code}: nhập số lượng và tình trạng phụ kiện nhận lại.`;
        if (!checks[`${item.id}-accessories`]) return `Bộ ${code}: tick ô đã kiểm phụ kiện.`;
      }
      if (realApiMode && !evidenceFiles[item.id]?.length)
        return `Bộ ${code}: chọn ít nhất một ảnh bằng chứng.`;
    }
    return 'Mô tả vấn đề cần đánh giá để tiếp tục.';
  };
  const missingReturnItems = selectedReturnItems.filter((item) => !!missingItems[item.id]);
  const remainingReturnItems = operationItems.filter((item) => !selectedReturnItems.includes(item));
  const settlementReady = realApiMode ? !!backendSettlement : !!settlement;
  const settlementAmountsValid =
    !!backendSettlement &&
    [
      backendSettlement.rental.dueVnd,
      backendSettlement.rental.paidVnd,
      backendSettlement.rental.remainingVnd,
      backendSettlement.deposit.dueVnd,
      backendSettlement.deposit.paidVnd,
      backendSettlement.deposit.deductionVnd,
      backendSettlement.deposit.refundedVnd,
      backendSettlement.deposit.refundAvailableVnd ?? backendSettlement.deposit.refundRemainingVnd,
      backendSettlement.extra.remainingVnd,
      backendSettlement.outstandingVnd,
    ].every((value) => parseVndAmount(value) !== null);
  const rentalRemaining = realApiMode
    ? (parseVndAmount(backendSettlement?.rental.remainingVnd) ?? 0)
    : (rental?.amount ?? 0);
  const depositRemaining = realApiMode
    ? (parseVndAmount(backendSettlement?.deposit.remainingVnd) ??
      Math.max(
        0,
        (parseVndAmount(backendSettlement?.deposit.dueVnd) ?? 0) -
          (parseVndAmount(backendSettlement?.deposit.paidVnd) ?? 0),
      ))
    : (deposit?.amount ?? 0);
  const pickupCheckout = mode === 'handover' ? backendSettlement?.pickupCheckout : undefined;
  const pickupPending = pickupCheckout?.status === 'PENDING';
  const currentPickupAction = pickupAction?.orderId === activeOrderId ? pickupAction : undefined;
  const pickupBusy = currentPickupAction?.busy;
  const pendingCollection =
    backendSettlement?.pendingPickupCollection ??
    (order?.apiPayments ?? []).some(
      (payment) =>
        ['RENTAL', 'DEPOSIT'].includes(payment.purpose) &&
        ['PENDING', 'PROCESSING'].includes(payment.status),
    );
  const validHandoverBalance =
    !realApiMode ||
    (!tooEarlyForPickup &&
      !pickupPeriodEnded &&
      canReadPayments &&
      settlementAmountsValid &&
      !settlementLoading &&
      !settlementError);
  const handoverPaymentReady = validHandoverBalance && !pendingCollection && !pickupBusy;
  const paymentConfirmed = backendSettlement?.canPickup === true && !pendingCollection;
  const cashChecksComplete =
    (rentalRemaining <= 0 || rentPreview) && (depositRemaining <= 0 || depositPreview);
  const paidAdvanceDeposit =
    order?.advanceDepositVnd &&
    Number(backendSettlement?.deposit.paidVnd) >= order.advanceDepositVnd
      ? order.advanceDepositVnd
      : 0;
  const handoverMoney =
    mode === 'handover' && settlementAmountsValid && backendSettlement
      ? order?.money.map<Order['money'][number]>((line) => {
          const balance =
            line.label === 'Tiền thuê'
              ? backendSettlement.rental
              : line.label === 'Tiền cọc'
                ? backendSettlement.deposit
                : undefined;
          if (!balance) return line;
          const purpose = line.label === 'Tiền thuê' ? 'RENTAL' : 'DEPOSIT';
          return collectionLine(line.label, Number(balance.dueVnd), Number(balance.paidVnd), {
            pending:
              pickupPending ||
              (backendSettlement.onlineCheckouts?.some(
                (checkout) => checkout.purpose === purpose,
              ) ??
                pendingCollection),
            advance: purpose === 'DEPOSIT' ? order.advanceDepositVnd : 0,
          });
        })
      : undefined;
  const snapshotConditionMismatch =
    mode === 'return' &&
    !!settlement &&
    allReturnItemsScanned &&
    allChecked &&
    scannedItems.every((item) =>
      ['PASSED', 'NEW', 'GOOD'].includes(returnConditions[item.id] ?? ''),
    ) &&
    (settlement.damageFee > 0 || settlement.missingFee > 0);
  const onlineCheckouts = backendSettlement?.onlineCheckouts ?? [];
  const onlineCheckoutNotice = activeOrderId && (
    <OnlineCheckoutNotice
      key={activeOrderId}
      orderId={activeOrderId}
      checkouts={onlineCheckouts}
      canCollect={canCollectPayments}
      onUpdated={(snapshot) => {
        setSettlementResource((current) =>
          current?.orderId === activeOrderId
            ? { orderId: activeOrderId, status: 'success', snapshot }
            : current,
        );
        if (mode === 'return' && !snapshot.onlineCheckouts?.length) retry();
      }}
    />
  );
  const refreshSettlement = async () => {
    if (!settlementRequestEnabled || !activeOrderId) return;
    const targetOrderId = activeOrderId;
    setSettlementResource({ orderId: targetOrderId, status: 'loading' });
    try {
      const snapshot = await getOrderSettlement(targetOrderId);
      if (orderId === targetOrderId)
        setSettlementResource({ orderId: targetOrderId, status: 'success', snapshot });
    } catch (caught: unknown) {
      if (orderId === targetOrderId)
        setSettlementResource({
          orderId: targetOrderId,
          status: 'error',
          message: caught instanceof Error ? caught.message : 'Không tải được quyết toán.',
        });
    }
  };
  useEffect(() => {
    if (!settlementRequestEnabled || !activeOrderId) return;
    let active = true;
    void getOrderSettlement(activeOrderId)
      .then((snapshot) => {
        if (active) setSettlementResource({ orderId: activeOrderId, status: 'success', snapshot });
      })
      .catch((caught: unknown) => {
        if (active)
          setSettlementResource({
            orderId: activeOrderId,
            status: 'error',
            message: caught instanceof Error ? caught.message : 'Không tải được quyết toán.',
          });
      });
    return () => {
      active = false;
    };
  }, [activeOrderId, settlementRequestEnabled]);
  useEffect(() => {
    if (!activeOrderId || !pickupPending || pickupBusy) return;
    let active = true;
    let timer: number | undefined;
    const check = async () => {
      if (!document.hidden) {
        try {
          const snapshot = await getOrderSettlement(activeOrderId);
          if (!active) return;
          setSettlementResource({ orderId: activeOrderId, status: 'success', snapshot });
          if (snapshot.pickupCheckout?.status !== 'PENDING') return;
        } catch {
          // Keep the last known status and retry without interrupting the cashier.
        }
      }
      if (active) timer = window.setTimeout(() => void check(), 3_000);
    };
    timer = window.setTimeout(() => void check(), 3_000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeOrderId, pickupPending, pickupBusy]);
  const onOrderChange = (id: string) => {
    const saved = readTaskProgress(mode, id);
    setTaskStep(0);
    setProgressRestored(Boolean(saved));
    setOrderId(id);
    setBarcode('');
    setMatchedCode('');
    setMatchedCodes(saved?.matchedCodes ?? []);
    setChecks(saved?.checks ?? {});
    setReturnConditions(saved?.returnConditions ?? {});
    setMissingItems(saved?.missingItems ?? {});
    setMissingConfirmed(saved?.missingConfirmed ?? {});
    setMissingNotes(saved?.missingNotes ?? {});
    setRepairBlockedUntil(saved?.repairBlockedUntil ?? {});
    setReturnAccessories(saved?.returnAccessories ?? {});
    setRentPreview(false);
    setDepositPreview(false);
    setNote(saved?.note ?? '');
    setPickupAction(undefined);
    setEvidenceFiles({});
    setOperationIssue('');
    setOperationIssueCode('');
    setSettlementResource(undefined);
    setScanIssue('');
    setPartialReturnNotice('');
    setResult(null);
    if (id)
      window.history.replaceState(
        null,
        '',
        `/van-hanh/don-thue/${encodeURIComponent(id)}/${mode === 'handover' ? 'giao' : 'tra'}`,
      );
  };
  const setUnitMissing = (item: Order['items'][number], missing: boolean) => {
    setMissingItems((current) => ({ ...current, [item.id]: missing }));
    setMissingConfirmed((current) => ({ ...current, [item.id]: false }));
    setEvidenceFiles((current) => ({ ...current, [item.id]: [] }));
    if (!missing) setMissingNotes((current) => ({ ...current, [item.id]: '' }));
    setMatchedCode('');
    setScanIssue('');
    setPartialReturnNotice('');
  };
  const unscanUnit = (item: Order['items'][number]) => {
    setMatchedCodes((current) => current.filter((code) => code !== item.unitCode));
    setChecks((current) => ({ ...current, [`${item.id}-accessories`]: false }));
    setReturnConditions((current) => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    setEvidenceFiles((current) => ({ ...current, [item.id]: [] }));
    setMatchedCode('');
  };
  const lookup = async () => {
    setScanBusy(true);
    setPartialReturnNotice('');
    setScanIssue('');
    setMatchedCode('');
    setResult(null);
    try {
      const normalizedBarcode = barcode.trim().toUpperCase();
      const hit = realApiMode
        ? (() => {
            // Một bộ có thể đã được đặt cho nhiều đơn nối tiếp nhau, nên xét đơn đang mở trước.
            const hitOrder = [...(order ? [order] : []), ...(data ?? [])].find((entry) =>
              entry.items.some((item) => item.unitCode === normalizedBarcode),
            );
            if (!hitOrder)
              throw new ApiClientError(
                404,
                'BARCODE_NOT_FOUND',
                'Không tìm thấy bộ có mã này. Kiểm tra lại tem hoặc nhập tay mã in trên bộ.',
              );
            return {
              order: hitOrder,
              itemIndex: hitOrder.items.findIndex((item) => item.unitCode === normalizedBarcode),
            };
          })()
        : await fixtureAdapter.lookupBarcode(barcode, branch, scenario);
      if (hit.order.branch !== branch) {
        setScanIssue(
          `Mã ${barcode.toUpperCase()} thuộc ${hit.order.branch}, không thuộc chi nhánh đang mở. Chưa ghi nhận giao/trả.`,
        );
      } else if (hit.order.id !== order?.id) {
        setScanIssue(
          `Mã ${barcode.toUpperCase()} thuộc đơn ${hit.order.id}, không khớp đơn ${order?.id}. Chưa ghi nhận giao/trả.`,
        );
      } else {
        const hitItem = hit.order.items[hit.itemIndex];
        const code = hitItem.unitCode ?? '';
        if (
          mode === 'return' &&
          realApiMode &&
          !['ACTIVE', 'CONFIRMED'].includes(hitItem.apiAllocationStatus ?? '')
        ) {
          setScanIssue(`Bộ ${code} đã được ghi nhận trả trước đó, không cần quét lại.`);
        } else {
          if (missingItems[hitItem.id]) setUnitMissing(hitItem, false);
          setMatchedCode(code);
          setMatchedCodes((current) => (current.includes(code) ? current : [...current, code]));
        }
      }
    } catch (caught) {
      setScanIssue(caught instanceof Error ? caught.message : 'Chưa tra cứu được mã bộ.');
    } finally {
      setScanBusy(false);
    }
  };
  const restricted =
    ['permission', 'version', 'cancelled', 'conflict', 'unitBlocked'].includes(scenario) ||
    (mode === 'return' && scenario === 'refundFailed' && order?.id === 'RT-1033');
  const effectiveMethod =
    scenario === 'bankPending' || pickupPending
      ? 'BANK_TRANSFER'
      : (method ?? (pickupCheckout?.status === 'SUCCEEDED' ? 'BANK_TRANSFER' : 'CASH'));
  const allScanned =
    !!order && order.items.every((item) => !!item.unitCode && matchedCodes.includes(item.unitCode));
  const canCreatePickupQr =
    validHandoverBalance &&
    canCollectPayments &&
    (!pendingCollection || pickupPending) &&
    allScanned &&
    allChecked &&
    allEvidenceSelected &&
    !restricted;
  const runPickupQrAction = async (action: PickupQrAction) => {
    if (
      !order ||
      !canCollectPayments ||
      !canReadPayments ||
      pickupActionInFlight.current === order.id ||
      (action === 'CREATE' ? !canCreatePickupQr : !pickupPending)
    )
      return;
    const targetOrderId = order.id;
    pickupActionInFlight.current = targetOrderId;
    setPickupAction({ orderId: targetOrderId, busy: action });
    let issue: string | undefined;
    const applySnapshot = (snapshot: SettlementSnapshot) => {
      setSettlementResource((current) =>
        current?.orderId === targetOrderId
          ? { orderId: targetOrderId, status: 'success', snapshot }
          : current,
      );
    };
    try {
      applySnapshot(
        await (action === 'CREATE'
          ? createPickupQrCheckout(targetOrderId, order.version)
          : reconcilePickupQrCheckout(targetOrderId, pickupCheckout!.id, action)),
      );
    } catch (error) {
      issue = error instanceof Error ? error.message : 'Chưa cập nhật được giao dịch QR.';
      // A timed-out create can still have reserved the balance on the server.
      try {
        applySnapshot(await getOrderSettlement(targetOrderId));
      } catch {
        // The next reconciliation can recover the reserved checkout.
      }
    } finally {
      if (pickupActionInFlight.current === targetOrderId) pickupActionInFlight.current = null;
      setPickupAction((current) =>
        current?.orderId === targetOrderId ? { orderId: targetOrderId, issue } : current,
      );
    }
  };
  const scannedEnough =
    mode === 'handover'
      ? allScanned
      : realApiMode
        ? selectedReturnItems.length > 0
        : scannedItems.length > 0;
  // The furthest step that is ready. Moving forward is always the employee's own click.
  const reachableTaskStep = backendReturnReady
    ? 2
    : !scannedEnough
      ? 0
      : !allChecked || !allEvidenceSelected || needsAssessmentNote || !repairScheduleComplete
        ? 1
        : 2;
  const displayedTaskStep = backendReturnReady ? 2 : Math.min(taskStep, reachableTaskStep);
  const openTaskStep = (step: number) => {
    setTaskStep(step);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.task-jump-nav button[aria-current="step"]')?.focus();
    });
  };
  const previewSignature = JSON.stringify([
    scenario,
    mode,
    branch,
    order?.id,
    order?.version,
    matchedCodes,
    checks,
    returnConditions,
    missingItems,
    missingConfirmed,
    missingNotes,
    repairBlockedUntil,
    effectiveMethod,
    rentPreview,
    depositPreview,
    note,
  ]);
  const previewHandover = () => {
    if (
      !order ||
      !allScanned ||
      !allChecked ||
      !rentPreview ||
      !depositPreview ||
      effectiveMethod !== 'CASH' ||
      restricted
    )
      return;
    setResult({
      text: 'Checklist và tiền mặt đã đủ trong bản xem trước. Chỉ backend mới có thể xác nhận giao, thu tiền và chuyển đơn sang Đang thuê. Chưa có thay đổi nào được lưu.',
      signature: previewSignature,
    });
  };
  const previewReturn = () => {
    if (!order || !scannedEnough || !allChecked || needsAssessmentNote || restricted) return;
    setResult({
      text: needsAssessment
        ? `Đã xem trước nhận ${scannedItems.length}/${returnableItems.length} bộ có vấn đề cần đánh giá. Ghi chú được giữ trong phiên demo; cọc vẫn đang giữ, chưa tính phí hoặc hoàn tiền. Backend cần tạo biên bản PENDING_ASSESSMENT và phân công xử lý.`
        : order.status === 'ACTIVE'
          ? scannedItems.length < returnableItems.length
            ? `Đã xem trước nhận ${scannedItems.length}/${returnableItems.length} bộ còn ở khách. Các bộ đã nhận lần trước không cần quét lại; chưa quyết toán hoặc hoàn cọc.`
            : 'Đã xem trước kết quả kiểm tra. Backend cần ghi nhận trả để chuyển đơn sang Đang kiểm tra đồ trả; chưa hoàn cọc.'
          : 'Đã xem trước quyết toán. Backend cần xác nhận cấn trừ, hoàn cọc và điều kiện hoàn tất; bản demo chưa ghi giao dịch.',
      signature: previewSignature,
    });
  };
  const uploadEvidence = async (itemId: string, phase: 'PICKUP' | 'RETURN') => {
    const files = evidenceFiles[itemId] ?? [];
    if (files.length === 0)
      throw new ApiClientError(400, 'EVIDENCE_REQUIRED', 'Mỗi bộ cần ít nhất một ảnh bằng chứng.');
    const cacheKey = `${order?.id ?? orderId}:${itemId}:${phase}`;
    const cached = evidenceCache.current.get(cacheKey);
    if (
      cached?.files.length === files.length &&
      cached?.files.every((file, index) => file === files[index])
    )
      return cached.evidence;
    const evidence = await Promise.all(
      files.slice(0, 10).map((file) => uploadRentalEvidence(itemId, phase, file)),
    );
    evidenceCache.current.set(cacheKey, { files: files.slice(0, 10), evidence });
    return evidence;
  };
  const ensureCashPayment = async (purpose: 'RENTAL' | 'DEPOSIT', amount: number) => {
    if (amount <= 0) return;
    const existing = (await listOrderPayments(order?.id ?? '')).filter(
      (payment) => payment.purpose === purpose,
    );
    const pending = existing.some(
      (payment) => payment.status === 'PENDING' || payment.status === 'PROCESSING',
    );
    if (pending)
      throw new ApiClientError(
        409,
        'PAYMENT_RECONCILIATION_REQUIRED',
        'Có khoản thu đang chờ xác minh. Đối soát giao dịch trước khi thử lại.',
      );
    const paid = existing
      .filter((payment) => ['SUCCEEDED', 'PAID'].includes(payment.status))
      .reduce((sum, payment) => sum + Number(payment.amountVnd), 0);
    const remaining = Math.max(0, Math.round(amount) - paid);
    if (remaining <= 0) return;
    await recordCashPayment(order?.id ?? '', purpose, remaining);
  };
  const performHandover = async () => {
    if (!realApiMode) {
      previewHandover();
      return;
    }
    if (
      !order ||
      !allScanned ||
      !allChecked ||
      !allEvidenceSelected ||
      !canCollectPayments ||
      !handoverPaymentReady ||
      !(effectiveMethod === 'CASH' ? cashChecksComplete : paymentConfirmed) ||
      restricted
    )
      return;
    setOperationBusy(true);
    setOperationIssue('');
    setOperationIssueCode('');
    setResult(null);
    try {
      await validatePickupOrder(order.id, order.version);
      const evidence = await Promise.all(
        order.items.map(async (item) => ({
          orderItemId: item.id,
          conditionGrade: 'GOOD' as const,
          conditionNotes: note.trim() || undefined,
          evidence: await uploadEvidence(item.id, 'PICKUP'),
        })),
      );
      if (effectiveMethod === 'CASH' && !paymentConfirmed) {
        await ensureCashPayment('RENTAL', parseVndAmount(backendSettlement?.rental.dueVnd) ?? 0);
        await ensureCashPayment('DEPOSIT', parseVndAmount(backendSettlement?.deposit.dueVnd) ?? 0);
      }
      const collected =
        effectiveMethod === 'CASH' && !paymentConfirmed
          ? (parseVndAmount(backendSettlement?.rental.dueVnd) ?? 0) +
            (parseVndAmount(backendSettlement?.deposit.dueVnd) ?? 0)
          : 0;
      await pickupApiOrder(order.id, order.version, evidence);
      setResult({
        text: `Đã giao ${order.items.length} bộ cho ${order.customer}${
          collected > 0 ? `, đã thu ${money(collected)} tiền mặt` : ''
        }. Nhắc khách hẹn trả lúc ${order.returnAt}.`,
        signature: previewSignature,
        completed: true,
      });
      retry();
      await refreshSettlement();
    } catch (caught) {
      const code = caught instanceof ApiClientError ? caught.code : '';
      setOperationIssueCode(code);
      retry();
      void refreshSettlement();
      if (code === 'ORDER_VERSION_CONFLICT' || code === 'INVALID_ORDER_TRANSITION') {
        setMatchedCodes([]);
        setMatchedCode('');
        setChecks({});
        setEvidenceFiles({});
      }
      setOperationIssue(
        code === 'UNIT_STILL_WITH_CUSTOMER'
          ? 'Chưa giao được: bộ đã gán chưa được trả từ đơn thuê trước. Chưa có tiền nào bị trừ thêm. Bấm "Mở đơn để phân công bộ thay thế" để đổi sang bộ khác cùng size, hoặc chờ khách trước trả đồ.'
          : code === 'UNIT_NOT_READY'
            ? 'Chưa giao được: bộ đã gán chưa ở trạng thái Sẵn sàng (có thể đang vệ sinh hoặc sửa). Chưa có tiền nào bị trừ thêm. Mở đơn để đổi sang bộ khác, hoặc nhờ kho chuyển bộ sang Sẵn sàng.'
            : caught instanceof Error
              ? caught.message
              : 'Không thể hoàn tất giao trang phục.',
      );
    } finally {
      setOperationBusy(false);
    }
  };
  const performReturn = async () => {
    if (!realApiMode) {
      previewReturn();
      return;
    }
    if (!canReturn) {
      setOperationIssue('Bạn chưa có quyền nhận trả tại phạm vi chi nhánh.');
      return;
    }
    if (!order || !scannedEnough || !allChecked || !allEvidenceSelected || restricted) return;
    if (order.status !== 'ACTIVE') {
      setOperationIssue(
        'Đơn đã ở bước kiểm tra/quyết toán. Không gửi lại thao tác nhận trả; hãy lưu kết quả kiểm và hoàn cọc ở bước 3. Nếu không thấy nút, nhờ quản lý chi nhánh làm bước này.',
      );
      return;
    }
    const invalidRepairSchedule = selectedReturnItems.find((item) => {
      if (missingItems[item.id] || !['POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? ''))
        return false;
      const value = repairBlockedUntil[item.id];
      return !value || !Number.isFinite(Date.parse(value)) || Date.parse(value) <= Date.now();
    });
    if (invalidRepairSchedule) {
      setOperationIssue(
        `Chọn thời điểm sửa xong sau hiện tại cho bộ ${invalidRepairSchedule.unitCode ?? invalidRepairSchedule.id}.`,
      );
      return;
    }
    setOperationBusy(true);
    setOperationIssue('');
    setResult(null);
    try {
      const items = await Promise.all(
        selectedReturnItems.map(async (item) => {
          const isMissing = !!missingItems[item.id];
          return {
            orderItemId: item.id,
            ...(isMissing
              ? {}
              : {
                  returnConditionGrade: (['NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED'].includes(
                    returnConditions[item.id] ?? '',
                  )
                    ? returnConditions[item.id]
                    : returnConditions[item.id] === 'PENDING_ASSESSMENT'
                      ? 'FAIR'
                      : 'GOOD') as 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED',
                }),
            isMissing,
            damageNotes: isMissing
              ? missingNotes[item.id]?.trim()
              : needsAssessment
                ? note.trim()
                : undefined,
            ...(!isMissing
              ? {
                  nextOperationalStatus: ['POOR', 'DAMAGED'].includes(
                    returnConditions[item.id] ?? '',
                  )
                    ? ('REPAIR' as const)
                    : ('CLEANING' as const),
                  repairBlockedUntil: ['POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? '')
                    ? new Date(repairBlockedUntil[item.id]).toISOString()
                    : undefined,
                }
              : {}),
            evidence: await uploadEvidence(item.id, 'RETURN'),
            accessories: (item.accessories ?? []).map((accessory) => {
              const review = returnAccessories[`${item.id}:${accessory.id}`];
              const quantityReturned = isMissing ? 0 : Number(review?.quantityReturned);
              return {
                accessoryId: accessory.id,
                quantityReturned,
                conditionIn:
                  quantityReturned > 0
                    ? (review?.conditionIn as 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED')
                    : null,
              };
            }),
          };
        }),
      );
      await returnApiOrder(
        order.id,
        order.version,
        selectedReturnItems.length < returnableItems.length,
        note.trim(),
        items,
      );
      if (remainingReturnItems.length)
        setPartialReturnNotice(
          `Đã ghi nhận ${selectedReturnItems.map((item) => item.unitCode).join(', ')}. Còn ở khách: ${remainingReturnItems.map((item) => item.unitCode).join(', ')}. Cọc vẫn được giữ đến khi xử lý hết các bộ.`,
        );
      setTaskStep(0);
      setMatchedCode('');
      setBarcode('');
      setNote('');
      setResult({
        text:
          selectedReturnItems.length < returnableItems.length
            ? `Đã ghi nhận ${selectedReturnItems.length}/${returnableItems.length} bộ đã trả hoặc báo thất lạc. Đơn còn bộ chưa xử lý; cọc vẫn được giữ.`
            : 'Đã ghi nhận đủ bộ đã trả hoặc báo thất lạc. Đơn đang chờ đánh giá và quyết toán cọc.',
        signature: previewSignature,
      });
      retry();
    } catch (caught) {
      const code = caught instanceof ApiClientError ? caught.code : '';
      setOperationIssueCode(code);
      if (code === 'ORDER_VERSION_CONFLICT' || code === 'INVALID_ORDER_TRANSITION') {
        setMatchedCodes([]);
        setMatchedCode('');
        setChecks({});
        setReturnConditions({});
        setMissingItems({});
        setMissingConfirmed({});
        setMissingNotes({});
        setReturnAccessories({});
        setRepairBlockedUntil({});
        setEvidenceFiles({});
      }
      retry();
      void refreshSettlement();
      setOperationIssue(caught instanceof Error ? caught.message : 'Không thể hoàn tất nhận trả.');
    } finally {
      setOperationBusy(false);
    }
  };
  if (
    realApiMode &&
    mode === 'return' &&
    order &&
    ['CANCELLED', 'NO_SHOW'].includes(order.status)
  ) {
    return (
      <div className="page staff-page task-page">
        <div className="staff-page-heading">
          <h1>Hoàn tiền đơn {order.id}</h1>
          <Button variant="secondary" onClick={() => go('orders', { order: order.id })}>
            ← Về đơn thuê
          </Button>
        </div>
        {settlementError && (
          <Feedback
            tone="danger"
            title="Chưa tải được số tiền hoàn"
            action={
              <Button variant="secondary" onClick={() => void refreshSettlement()}>
                Tải lại
              </Button>
            }
          >
            {settlementError}
          </Feedback>
        )}
        <ReturnSettlementWorkflow
          key={order.id}
          order={order}
          snapshot={backendSettlement}
          canReadPayments={canReadPayments}
          canAssess={false}
          canPrepare={canPrepareSettlement}
          canCollect={false}
          canApproveRefund={canApproveRefund && order.branch === initialBranch}
          canComplete={false}
          onRefresh={() => {
            retry();
            void refreshSettlement();
          }}
          onRefreshSettlement={() => void refreshSettlement()}
        />
      </div>
    );
  }
  return (
    <div className="page staff-page task-page">
      <div className="staff-page-heading">
        <div>
          <button
            type="button"
            className="text-link task-back"
            onClick={() => go('orders', { order: order?.id ?? orderId })}
          >
            ← Về đơn thuê
          </button>
          <h1>{mode === 'handover' ? 'Giao trang phục' : 'Nhận trả trang phục'}</h1>
        </div>
      </div>
      {tooEarlyForPickup && (
        <Feedback title="Chưa đến giờ giao đồ">
          Thu tiền và bàn giao từ {order?.pickup} theo lịch hẹn.
        </Feedback>
      )}
      {pickupPeriodEnded && (
        <Feedback tone="warning" title="Kỳ thuê đã kết thúc">
          Quay lại chi tiết đơn để xử lý lịch đã qua.
        </Feedback>
      )}
      <div className="task-top">
        <div className="task-toolbar">
          {!realApiMode && (
            <SelectField
              label="Chi nhánh thao tác"
              value={branch}
              onChange={(event) => {
                setBranch(event.target.value);
                onOrderChange('');
              }}
            >
              {branches.map((entry) => (
                <option key={entry}>{entry}</option>
              ))}
            </SelectField>
          )}
          <SelectField
            label="Đơn đang xử lý"
            value={order?.id ?? ''}
            selectedText={order?.id}
            disabled={loading || eligible.length === 0}
            onChange={(event) => onOrderChange(event.target.value)}
          >
            <option value="">
              {loading
                ? 'Đang tải danh sách đơn…'
                : eligible.length === 0
                  ? 'Chưa có đơn phù hợp'
                  : 'Chọn đơn'}
            </option>
            {eligible.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.id} · {entry.customer}
              </option>
            ))}
          </SelectField>
        </div>
        {order && (
          <nav className="task-jump-nav" aria-label="Các bước xử lý đơn">
            {(backendReturnReady
              ? [{ label: 'Quyết toán', step: 2 }]
              : [
                  {
                    label: `${mode === 'return' ? 'Đối chiếu bộ' : 'Quét mã'} · ${selectedReturnItems.length}/${operationItems.length}`,
                    step: 0,
                  },
                  { label: 'Kiểm tra tình trạng', step: 1 },
                  { label: mode === 'handover' ? 'Thu tiền & giao' : 'Quyết toán', step: 2 },
                ]
            ).map(({ label, step: targetStep }) => (
              <button
                type="button"
                key={targetStep}
                className={displayedTaskStep === targetStep ? 'active' : ''}
                aria-current={displayedTaskStep === targetStep ? 'step' : undefined}
                disabled={targetStep > reachableTaskStep}
                onClick={() => openTaskStep(targetStep)}
              >
                {!backendReturnReady && (
                  <span className="task-step-number" aria-hidden="true">
                    {targetStep < displayedTaskStep ? (
                      <Icon name="check" size={14} />
                    ) : (
                      targetStep + 1
                    )}
                  </span>
                )}
                {label}
              </button>
            ))}
          </nav>
        )}
      </div>
      {scenario === 'permission' && (
        <Feedback tone="danger" title="Bạn không còn quyền xử lý đơn tại chi nhánh này">
          Không gửi thao tác cũ. Chuyển chi nhánh có quyền hoặc về tổng quan.
        </Feedback>
      )}
      {scenario === 'cancelled' && (
        <Feedback tone="danger" title="Đơn đã hủy trong lúc bạn thao tác">
          Mở lịch sử đơn và về hàng đợi; không giao hoặc nhận trả theo dữ liệu cũ.
        </Feedback>
      )}
      {scenario === 'version' && (
        <Feedback tone="warning" title="Đơn đã thay đổi từ lúc bạn mở">
          Kiểm tra phiên bản và trạng thái mới trước khi tiếp tục. Checklist chưa gửi vẫn được giữ.
        </Feedback>
      )}
      {scenario === 'conflict' && (
        <Feedback tone="warning" title="Bộ vừa thay đổi khả dụng">
          Mã bộ cần được kiểm tra lại trên đơn; không tự thay bộ và không ghi giao/trả.
        </Feedback>
      )}
      {scenario === 'unitBlocked' && (
        <Feedback tone="warning" title="Bộ đang vệ sinh hoặc sửa chữa">
          Bộ chưa sẵn sàng cho giao/nhận tiếp theo. Báo quản lý hoặc chọn bộ/kỳ khác trên đơn.
        </Feedback>
      )}
      {error && (
        <Feedback
          tone="danger"
          title="Không tải được đơn"
          action={
            <Button variant="secondary" onClick={retry}>
              Thử lại
            </Button>
          }
        >
          {error}
        </Feedback>
      )}
      {loading && (
        <div className="task-skeleton">
          <div className="shimmer" />
          <div className="shimmer" />
        </div>
      )}
      {!loading && !error && !order && !result?.completed && (
        <EmptyState
          title={
            orderId
              ? notEligibleTitle
              : mode === 'handover'
                ? 'Chưa có đơn sẵn sàng giao tại chi nhánh này'
                : 'Chưa có đơn cần nhận trả tại chi nhánh này'
          }
          action={
            knownOrder ? (
              <Button variant="secondary" onClick={() => go('orders', { order: knownOrder.id })}>
                Mở chi tiết đơn
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => go('orders')}>
                Mở danh sách đơn
              </Button>
            )
          }
        />
      )}
      {!loading && !error && !order && result?.completed && (
        <Feedback
          tone="success"
          title={mode === 'handover' ? 'Đã giao trang phục' : 'Đã hoàn tất đơn'}
          action={
            <Button variant="secondary" onClick={() => go('orders', { order: orderId })}>
              Mở đơn thuê
            </Button>
          }
        >
          {result.text}
        </Feedback>
      )}
      {handoverConfirmOpen && order && (
        <ConfirmDialog
          title={
            Math.max(0, rentalRemaining) + Math.max(0, depositRemaining) > 0 &&
            effectiveMethod === 'CASH' &&
            !paymentConfirmed
              ? `Thu ${money(Math.max(0, rentalRemaining) + Math.max(0, depositRemaining))} tiền mặt và giao ${order.items.length} bộ?`
              : `Giao ${order.items.length} bộ cho ${order.customer}?`
          }
          confirmText="Xác nhận giao"
          loading={operationBusy}
          onClose={() => setHandoverConfirmOpen(false)}
          onConfirm={() => {
            setHandoverConfirmOpen(false);
            void performHandover();
          }}
        >
          <p>
            Tiền thuê {money(Math.max(0, rentalRemaining))} · tiền cọc{' '}
            {money(Math.max(0, depositRemaining))}. Hẹn trả lúc {order.returnAt}.
          </p>
          <p>Sau khi xác nhận, đơn chuyển sang Đang thuê và không hoàn tác được.</p>
        </ConfirmDialog>
      )}
      {!loading && !error && order && (
        <div className="task-layout">
          <div className="task-main">
            <section className="task-order-card">
              <div className="task-order-top">
                <div>
                  <p className="eyebrow">ĐƠN ĐANG MỞ · {order.id}</p>
                  <h2>{order.customer}</h2>
                  <p>
                    {displayPhone(order.phone)} · {order.branch}
                  </p>
                </div>
                <div className="task-order-labels">
                  <StatusLabel
                    text={orderStatus[order.status].text}
                    tone={orderStatus[order.status].tone}
                  />
                  {mode === 'handover' &&
                    pickupTime &&
                    operationTime - pickupTime > 30 * 60_000 && (
                      <StatusLabel text={lateLabel(operationTime - pickupTime)} tone="warning" />
                    )}
                  {mode === 'return' &&
                    order.status === 'ACTIVE' &&
                    order.apiPlannedDueAt &&
                    operationTime > Date.parse(order.apiPlannedDueAt) && (
                      <StatusLabel
                        text={`Quá hạn trả ${lateLabel(operationTime - Date.parse(order.apiPlannedDueAt)).replace('Trễ giờ nhận ', '')}`}
                        tone="warning"
                      />
                    )}
                </div>
              </div>
              <div className="task-order-meta">
                <span>
                  <Icon name="calendar" size={17} /> Nhận: {order.pickup}
                </span>
                <span>
                  <Icon name="clock" size={17} /> Hẹn trả: {order.returnAt}
                </span>
              </div>
            </section>
            {order.note.trim() && (
              <Feedback tone="info" title="Ghi chú của khách">
                {order.note}
              </Feedback>
            )}
            {progressRestored && !result?.completed && (
              <Feedback tone="info" title="Đã khôi phục tiến độ lần trước">
                Các bộ đã quét và ô đã tick vẫn còn. Ảnh bằng chứng cần chọn lại.
              </Feedback>
            )}
            {!backendReturnReady && (
              <section className="task-card" id="task-scan" hidden={displayedTaskStep !== 0}>
                <div className="task-card-heading">
                  <span className="round-step">01</span>
                  <div>
                    <h2>Quét hoặc nhập barcode</h2>
                  </div>
                </div>
                <p className="section-help">
                  {mode === 'return' && realApiMode
                    ? 'Quét bộ khách mang trả. Bộ khách làm mất thì bấm Báo thất lạc, không cần quét. '
                    : 'Quét từng bộ để chắc đúng đồ. '}
                  Chưa có gì được ghi cho đến khi bạn bấm xác nhận ở bước cuối.
                </p>

                <div className="scan-form">
                  <Field
                    label="Barcode bộ trang phục"
                    placeholder="Quét tem hoặc nhập mã trên bộ trang phục"
                    value={barcode}
                    onChange={(event) => {
                      setBarcode(event.target.value);
                      setScanIssue('');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void lookup();
                      }
                    }}
                  />
                  <Button
                    onClick={() => {
                      void lookup();
                    }}
                    loading={scanBusy}
                  >
                    <Icon name="scan" size={18} /> Tra cứu
                  </Button>
                </div>
                {scanIssue && (
                  <Feedback
                    tone="danger"
                    title={
                      scenario === 'barcodeOtherBranch'
                        ? 'Mã thuộc chi nhánh khác'
                        : 'Chưa tìm thấy bộ phù hợp'
                    }
                  >
                    {scanIssue}
                  </Feedback>
                )}
                {matchedCode && (
                  <p className="field-hint" role="status">
                    Đã đối chiếu {matchedCode} với đơn {order.id}.
                  </p>
                )}
                {partialReturnNotice && (
                  <Feedback tone="success" title="Đã nhận trả một phần">
                    {partialReturnNotice}
                  </Feedback>
                )}
                {mode === 'return' && realApiMode && (
                  <ul className="return-unit-list" aria-label="Các bộ của đơn cần đối chiếu">
                    {operationItems.map((item) => {
                      const code = item.unitCode ?? item.costume;
                      const scanned = scannedItems.includes(item);
                      const missing = !!missingItems[item.id];
                      return (
                        <li key={item.id}>
                          <div>
                            <strong>{code}</strong>
                            <span>
                              {item.costume} · {item.variant}
                            </span>
                          </div>
                          <StatusLabel
                            text={missing ? 'Báo thất lạc' : scanned ? 'Đã quét' : 'Chưa đối chiếu'}
                            tone={missing ? 'warning' : scanned ? 'success' : 'neutral'}
                          />
                          <Button
                            variant="quiet"
                            disabled={operationBusy}
                            aria-label={
                              scanned
                                ? `Bỏ quét ${code}`
                                : missing
                                  ? `Bỏ báo thất lạc ${code}`
                                  : `Báo thất lạc ${code}`
                            }
                            onClick={() =>
                              scanned ? unscanUnit(item) : setUnitMissing(item, !missing)
                            }
                          >
                            {scanned ? 'Bỏ quét' : missing ? 'Bỏ báo thất lạc' : 'Báo thất lạc'}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div
                  className="expected-units"
                  hidden={mode === 'return' && realApiMode}
                  role="status"
                  aria-live="polite"
                  aria-label={
                    mode === 'return' ? 'Mã bộ và tình trạng nhận trả' : 'Mã bộ cần đối chiếu'
                  }
                >
                  <span>{'Bộ cần quét:'}</span>
                  {operationItems.map((item) => (
                    <span
                      className={
                        'barcode-chip' +
                        (matchedCodes.includes(item.unitCode ?? '') ? ' scanned' : '')
                      }
                      key={item.id}
                    >
                      {missingItems[item.id]
                        ? 'Báo thất lạc · '
                        : matchedCodes.includes(item.unitCode ?? '')
                          ? '✓ '
                          : ''}
                      {item.unitCode ?? 'Chưa gán mã'}
                    </span>
                  ))}
                </div>
                {mode === 'return' && returnableItems.length > 0 && (
                  <p className="section-help" role="status">
                    Đã đối chiếu hoặc báo thất lạc {selectedReturnItems.length}/
                    {returnableItems.length} bộ. Tiền cọc được quyết toán ở bước 3, sau khi kiểm đồ.
                  </p>
                )}
                <div className="task-step-actions">
                  {!scannedEnough && (
                    <p className="field-hint">
                      {mode === 'handover'
                        ? 'Quét đủ mã các bộ của đơn để tiếp tục.'
                        : realApiMode
                          ? 'Quét hoặc báo thất lạc ít nhất một bộ để tiếp tục.'
                          : 'Quét ít nhất một bộ để tiếp tục.'}
                    </p>
                  )}
                  <Button disabled={reachableTaskStep < 1} onClick={() => openTaskStep(1)}>
                    Tiếp tục kiểm tra
                  </Button>
                </div>
              </section>
            )}
            {!backendReturnReady && (
              <section className="task-card" id="task-check" hidden={displayedTaskStep !== 1}>
                <div className="task-card-heading">
                  <span className="round-step">02</span>
                  <div>
                    <h2>{mode === 'handover' ? 'Tình trạng và phụ kiện' : 'Kiểm tra từng bộ'}</h2>
                  </div>
                </div>
                {operationItems.map((item) => (
                  <div className="check-unit" key={item.id}>
                    <div className="check-unit-head">
                      <strong>
                        {item.costume} · {item.variant}
                      </strong>
                      <span>{item.unitCode}</span>
                    </div>
                    {mode === 'handover' && (
                      <label className="check-row">
                        <input
                          type="checkbox"
                          aria-label={`Kiểm tra tình trạng xuất ${item.unitCode ?? item.costume}`}
                          checked={!!checks[`${item.id}-condition`]}
                          disabled={!matchedCodes.includes(item.unitCode ?? '')}
                          onChange={(event) =>
                            setChecks((current) => ({
                              ...current,
                              [`${item.id}-condition`]: event.target.checked,
                            }))
                          }
                        />
                        <span>Đã kiểm tra tình trạng xuất của bộ</span>
                      </label>
                    )}
                    {mode === 'return' && realApiMode && !selectedReturnItems.includes(item) && (
                      <p className="section-help">
                        Chưa đối chiếu, tính là khách còn giữ và nhận sau.{' '}
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => openTaskStep(0)}
                        >
                          Quay lại quét hoặc báo thất lạc
                        </button>
                      </p>
                    )}
                    {mode === 'return' && realApiMode && !!missingItems[item.id] && (
                      <div className="return-missing-report">
                        {missingItems[item.id] && (
                          <>
                            <Feedback
                              tone="warning"
                              title="Bộ được báo thất lạc"
                              action={
                                <Button
                                  variant="secondary"
                                  disabled={operationBusy}
                                  onClick={() => {
                                    setUnitMissing(item, false);
                                    openTaskStep(0);
                                  }}
                                >
                                  Bỏ báo thất lạc
                                </Button>
                              }
                            >
                              Sau khi xác nhận ở bước cuối, bộ này ngừng cho thuê và phụ kiện đi kèm
                              ghi là chưa trả. Phí đền nhập ở phần quyết toán.
                            </Feedback>
                            <TextAreaField
                              label="Ghi chú về bộ thất lạc"
                              rows={2}
                              value={missingNotes[item.id] ?? ''}
                              disabled={operationBusy}
                              onChange={(event) =>
                                setMissingNotes((current) => ({
                                  ...current,
                                  [item.id]: event.target.value,
                                }))
                              }
                            />
                            <label className="check-row">
                              <input
                                type="checkbox"
                                checked={!!missingConfirmed[item.id]}
                                disabled={operationBusy || !missingNotes[item.id]?.trim()}
                                onChange={(event) =>
                                  setMissingConfirmed((current) => ({
                                    ...current,
                                    [item.id]: event.target.checked,
                                  }))
                                }
                              />
                              <span>Tôi đã xác minh và xác nhận ghi nhận thất lạc cho bộ này</span>
                            </label>
                          </>
                        )}
                      </div>
                    )}
                    {((mode === 'handover' && matchedCodes.includes(item.unitCode ?? '')) ||
                      (mode === 'return' &&
                        (matchedCodes.includes(item.unitCode ?? '') ||
                          !!missingItems[item.id]))) && (
                      <label className="field file-field">
                        <span className="file-field-label">
                          Ảnh bằng chứng {realApiMode ? '(bắt buộc)' : '(tuỳ chọn)'}
                          {mode === 'return' && missingItems[item.id]
                            ? ' · liên quan đến thất lạc'
                            : ''}
                        </span>
                        <span className="file-pick">
                          <span className="button button-secondary">Chọn ảnh</span>
                          <input
                            type="file"
                            className="sr-only"
                            accept="image/jpeg,image/png,image/webp"
                            multiple
                            onChange={(event) =>
                              setEvidenceFiles((current) => ({
                                ...current,
                                [item.id]: Array.from(event.target.files ?? []).slice(0, 10),
                              }))
                            }
                          />
                          <small>
                            {(evidenceFiles[item.id]?.length ?? 0) > 0
                              ? `Đã chọn ${evidenceFiles[item.id]?.length ?? 0} ảnh`
                              : mode === 'return' && missingItems[item.id]
                                ? 'Ví dụ: ảnh giấy xác nhận của khách hoặc biên bản mất đồ'
                                : 'Ảnh tình trạng thực tế của bộ, lưu cùng đơn khi xác nhận'}
                          </small>
                        </span>
                      </label>
                    )}
                    {mode === 'return' &&
                      (matchedCodes.includes(item.unitCode ?? '') || !!missingItems[item.id]) &&
                      !missingItems[item.id] && (
                        <>
                          <SelectField
                            label={`Tình trạng thực tế ${item.unitCode ?? item.costume}`}
                            value={returnConditions[item.id] ?? ''}
                            onChange={(event) =>
                              setReturnConditions((current) => ({
                                ...current,
                                [item.id]: event.target.value as
                                  | 'PASSED'
                                  | 'PENDING_ASSESSMENT'
                                  | 'NEW'
                                  | 'GOOD'
                                  | 'FAIR'
                                  | 'POOR'
                                  | 'DAMAGED',
                              }))
                            }
                          >
                            <option value="">Chọn tình trạng sau khi kiểm</option>
                            {realApiMode ? (
                              <>
                                <option value="NEW">Như mới</option>
                                <option value="GOOD">Tốt, chỉ cần vệ sinh</option>
                                <option value="FAIR">Trầy xước nhẹ (ghi phí nếu có)</option>
                                <option value="POOR">Hư hỏng nhẹ, sửa được (ghi phí)</option>
                                <option value="DAMAGED">Hư hỏng nặng (ghi phí)</option>
                              </>
                            ) : (
                              <>
                                <option value="PASSED">Đạt · không thấy vấn đề</option>
                                <option value="PENDING_ASSESSMENT">
                                  Cần đánh giá hư hỏng hoặc thiếu
                                </option>
                              </>
                            )}
                          </SelectField>
                          {realApiMode &&
                            ['POOR', 'DAMAGED'].includes(returnConditions[item.id] ?? '') && (
                              <DateTimeField
                                label="Dự kiến sẵn sàng sau sửa chữa (bắt buộc)"
                                required
                                hint="Nhập thời điểm dự kiến bộ có thể đưa vào sử dụng sau sửa chữa."
                                min={toDateTimeLocal(new Date().toISOString())}
                                value={repairBlockedUntil[item.id] ?? ''}
                                onChange={(value) => {
                                  const valid =
                                    !!value &&
                                    Number.isFinite(Date.parse(value)) &&
                                    Date.parse(value) > Date.now();
                                  setRepairBlockedUntil((current) => ({
                                    ...current,
                                    [item.id]: value,
                                  }));
                                  setRepairScheduleValidity((current) => ({
                                    ...current,
                                    [item.id]: valid,
                                  }));
                                }}
                                error={
                                  repairBlockedUntil[item.id] &&
                                  repairScheduleValidity[item.id] !== true
                                    ? 'Thời điểm này đã qua. Chọn giờ sau hiện tại.'
                                    : undefined
                                }
                              />
                            )}
                          {realApiMode && (item.accessories ?? []).length > 0 && (
                            <div
                              className="stack-form return-accessories"
                              aria-label="Đối chiếu phụ kiện trả"
                            >
                              <strong>Đếm phụ kiện thực nhận</strong>
                              {(item.accessories ?? []).map((accessory, index) => {
                                const key = `${item.id}:${accessory.id}`;
                                const review = returnAccessories[key] ?? {
                                  quantityReturned: '',
                                  conditionIn: '',
                                };
                                return (
                                  <div className="two-fields" key={key || index}>
                                    <Field
                                      label={`${accessory.name ?? `Phụ kiện ${index + 1}`}: số nhận lại (đã giao ${accessory.quantityOut})`}
                                      type="number"
                                      min={0}
                                      max={accessory.quantityOut}
                                      step={1}
                                      value={review.quantityReturned}
                                      onChange={(event) =>
                                        setReturnAccessories((current) => ({
                                          ...current,
                                          [key]: {
                                            ...review,
                                            quantityReturned: event.target.value,
                                          },
                                        }))
                                      }
                                      error={
                                        !accessory.id
                                          ? 'Thiếu mã phụ kiện từ máy chủ; chưa thể ghi nhận trả.'
                                          : undefined
                                      }
                                    />
                                    <SelectField
                                      label="Tình trạng phụ kiện"
                                      value={review.conditionIn}
                                      disabled={
                                        !review.quantityReturned ||
                                        Number(review.quantityReturned) === 0
                                      }
                                      onChange={(event) =>
                                        setReturnAccessories((current) => ({
                                          ...current,
                                          [key]: { ...review, conditionIn: event.target.value },
                                        }))
                                      }
                                    >
                                      <option value="">Chọn tình trạng</option>
                                      <option value="NEW">Như mới</option>
                                      <option value="GOOD">Tốt</option>
                                      <option value="FAIR">Trầy xước nhẹ</option>
                                      <option value="POOR">Hư hỏng nhẹ, sửa được</option>
                                      <option value="DAMAGED">Hư hỏng nặng</option>
                                    </SelectField>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    <label
                      className="check-row"
                      hidden={mode === 'return' && realApiMode && !scannedItems.includes(item)}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Đối chiếu phụ kiện ${item.unitCode ?? item.costume}`}
                        checked={!!checks[`${item.id}-accessories`]}
                        disabled={
                          !matchedCodes.includes(item.unitCode ?? '') && !missingItems[item.id]
                        }
                        onChange={(event) =>
                          setChecks((current) => ({
                            ...current,
                            [`${item.id}-accessories`]: event.target.checked,
                          }))
                        }
                      />
                      <span>
                        {mode === 'handover'
                          ? 'Đã kiểm đủ phụ kiện giao cho khách'
                          : 'Đã kiểm phụ kiện trả về, đã ghi phần thiếu hoặc hỏng'}
                      </span>
                    </label>
                  </div>
                ))}
                <TextAreaField
                  label={
                    assessmentNoteRequired
                      ? 'Mô tả vấn đề cần đánh giá (bắt buộc)'
                      : 'Ghi chú tình trạng / lý do phí'
                  }
                  rows={3}
                  required={assessmentNoteRequired}
                  placeholder="Ví dụ: vết xước nhỏ ở tà áo, thiếu 1 thắt lưng"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                {assessmentNoteRequired && (
                  <Feedback tone="warning" title="Cần kiểm kỹ, tiếp tục giữ cọc">
                    Ghi rõ vết hỏng và bộ liên quan. Phí và tiền hoàn cọc sẽ chốt ở bước Quyết toán
                    sau khi nhận trả.
                  </Feedback>
                )}
                <div className="task-step-actions">
                  {reachableTaskStep < 2 && (
                    <p className="field-hint" role="status">
                      {nextCheckHint()}
                    </p>
                  )}
                  <Button disabled={reachableTaskStep < 2} onClick={() => openTaskStep(2)}>
                    {mode === 'handover' ? 'Tiếp tục thu tiền' : 'Tiếp tục quyết toán'}
                  </Button>
                </div>
              </section>
            )}
            <section className="task-card" id="task-money" hidden={displayedTaskStep !== 2}>
              <div className="task-card-heading">
                <span className="round-step">03</span>
                <div>
                  <h2>
                    {mode === 'handover' ? 'Tiền thuê và tiền cọc' : 'Phí, cấn trừ và hoàn cọc'}
                  </h2>
                </div>
              </div>
              {mode === 'handover' ? (
                <>
                  {realApiMode && settlementLoading && (
                    <Skeleton label="Đang tải số dư thanh toán…" />
                  )}
                  {realApiMode && settlementError && (
                    <Feedback
                      tone="danger"
                      title="Không tải được số dư thanh toán"
                      action={
                        <Button variant="secondary" onClick={() => void refreshSettlement()}>
                          Tải lại
                        </Button>
                      }
                    >
                      {settlementError}
                    </Feedback>
                  )}
                  {realApiMode && !canReadPayments && (
                    <Feedback tone="warning" title="Bạn chưa có quyền xem khoản thu">
                      Cần quyền đọc thanh toán tại chi nhánh trước khi xác nhận giao đồ.
                    </Feedback>
                  )}
                  {onlineCheckoutNotice}
                  {realApiMode &&
                    pendingCollection &&
                    !pickupPending &&
                    !onlineCheckouts.length && (
                      <Feedback tone="warning" title="Có khoản thu đang chờ đối soát">
                        Chưa thu lại hoặc giao đồ cho đến khi giao dịch được xác minh.
                      </Feedback>
                    )}
                  {realApiMode &&
                    !settlementLoading &&
                    !settlementError &&
                    canReadPayments &&
                    !settlementAmountsValid && (
                      <Feedback tone="danger" title="Số dư thanh toán chưa đầy đủ">
                        Không xác nhận giao đồ cho đến khi máy chủ trả đủ tiền thuê, cọc và số còn
                        phải thu.
                        <Button variant="secondary" onClick={() => void refreshSettlement()}>
                          Tải lại số dư
                        </Button>
                      </Feedback>
                    )}
                  <SelectField
                    label={realApiMode ? 'Phương thức thu' : 'Phương thức thu (bản xem trước)'}
                    value={effectiveMethod}
                    disabled={
                      scenario === 'bankPending' ||
                      pickupPending ||
                      paymentConfirmed ||
                      !!pickupBusy ||
                      (realApiMode && !canCollectPayments)
                    }
                    onChange={(event) => {
                      setMethod(event.target.value as 'CASH' | 'BANK_TRANSFER');
                      setRentPreview(false);
                      setDepositPreview(false);
                    }}
                  >
                    <option value="CASH">Tiền mặt</option>
                    <option value="BANK_TRANSFER">Chuyển khoản QR</option>
                  </SelectField>
                  <div className="collection-table">
                    <div className="collection-head">
                      <span>Khoản</span>
                      <span>Cần thu</span>
                      <span>{realApiMode ? 'Đã ghi nhận' : 'Đánh dấu nhận (demo)'}</span>
                      <span>Còn thiếu</span>
                    </div>
                    <div>
                      <strong>Tiền thuê</strong>
                      <span>
                        <span className="collection-mobile-label">Cần thu</span>
                        {realApiMode
                          ? settlementMoney(backendSettlement?.rental.dueVnd)
                          : money(rental?.amount ?? 0)}
                      </span>
                      <span>
                        <span className="collection-mobile-label">
                          {realApiMode ? 'Đã ghi nhận' : 'Đánh dấu nhận (demo)'}
                        </span>
                        {realApiMode
                          ? settlementMoney(backendSettlement?.rental.paidVnd)
                          : effectiveMethod === 'CASH' && rentPreview
                            ? money(rental?.amount ?? 0)
                            : money(0)}
                      </span>
                      <span>
                        <span className="collection-mobile-label">Còn thiếu</span>
                        {realApiMode
                          ? settlementMoney(backendSettlement?.rental.remainingVnd)
                          : effectiveMethod === 'CASH' && rentPreview
                            ? money(0)
                            : money(rental?.amount ?? 0)}
                      </span>
                    </div>
                    <div>
                      <strong>
                        Tiền cọc
                        {paidAdvanceDeposit > 0 && (
                          <small className="collection-part-note">
                            Đã gồm cọc giữ chỗ {money(paidAdvanceDeposit)}
                          </small>
                        )}
                      </strong>
                      <span>
                        <span className="collection-mobile-label">Cần thu</span>
                        {realApiMode
                          ? settlementMoney(backendSettlement?.deposit.dueVnd)
                          : money(deposit?.amount ?? 0)}
                      </span>
                      <span>
                        <span className="collection-mobile-label">
                          {realApiMode ? 'Đã ghi nhận' : 'Đã đánh dấu nhận'}
                        </span>
                        {realApiMode
                          ? settlementMoney(backendSettlement?.deposit.paidVnd)
                          : effectiveMethod === 'CASH' && depositPreview
                            ? money(deposit?.amount ?? 0)
                            : money(0)}
                      </span>
                      <span>
                        <span className="collection-mobile-label">Còn thiếu</span>
                        {realApiMode
                          ? money(depositRemaining)
                          : effectiveMethod === 'CASH' && depositPreview
                            ? money(0)
                            : money(deposit?.amount ?? 0)}
                      </span>
                    </div>
                  </div>
                  {effectiveMethod === 'CASH' && paymentConfirmed ? (
                    <Feedback tone="success" title="Đã thu đủ tiền" />
                  ) : effectiveMethod === 'CASH' ? (
                    <div className="cash-checks">
                      <p className="section-help">
                        {realApiMode && tooEarlyForPickup
                          ? `Các ô thu tiền mở lúc ${order.pickup} (giờ nhận đồ trên đơn). Chưa thu tiền trước giờ này.`
                          : realApiMode
                            ? 'Đánh dấu sau khi đã nhận đủ từng khoản tiền mặt tại quầy.'
                            : 'Chỉ xem trước việc đối chiếu tiền mặt; chưa ghi giao dịch hoặc giao bộ.'}
                      </p>
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={rentPreview}
                          disabled={
                            realApiMode &&
                            (!canCollectPayments || !handoverPaymentReady || rentalRemaining <= 0)
                          }
                          onChange={(event) => setRentPreview(event.target.checked)}
                        />
                        <span>
                          {realApiMode
                            ? 'Đã nhận phần tiền thuê còn phải thu bằng tiền mặt'
                            : 'Xem trước: đã nhận tiền thuê bằng tiền mặt'}
                        </span>
                      </label>
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={depositPreview}
                          disabled={
                            realApiMode &&
                            (!canCollectPayments || !handoverPaymentReady || depositRemaining <= 0)
                          }
                          onChange={(event) => setDepositPreview(event.target.checked)}
                        />
                        <span>
                          {realApiMode
                            ? 'Đã nhận phần tiền cọc còn phải thu bằng tiền mặt'
                            : 'Xem trước: đã nhận tiền cọc bằng tiền mặt'}
                        </span>
                      </label>
                    </div>
                  ) : realApiMode && canReadPayments && canCollectPayments && backendSettlement ? (
                    <PickupQrPayment
                      available={backendSettlement.pickupQrAvailable === true || !!pickupCheckout}
                      ready={canCreatePickupQr}
                      paid={paymentConfirmed}
                      amount={Math.max(0, rentalRemaining) + Math.max(0, depositRemaining)}
                      checkout={pickupCheckout}
                      busy={pickupBusy}
                      issue={currentPickupAction?.issue}
                      onAction={(action) => void runPickupQrAction(action)}
                    />
                  ) : !realApiMode && scenario !== 'bankPending' ? (
                    <Feedback tone="info" title="Bản xem trước thanh toán QR">
                      Mã QR được tạo khi kết nối cổng thanh toán.
                    </Feedback>
                  ) : null}
                  {scenario === 'bankPending' && (
                    <Feedback tone="warning" title="Giao dịch đang chờ xác minh">
                      Không đánh dấu Đã thu hoặc giao bộ cho đến khi đối soát xong.
                    </Feedback>
                  )}
                  {realApiMode && !canCollectPayments && (
                    <Feedback tone="warning" title="Bạn chưa có quyền thu tiền cho đơn này">
                      Cần quyền đọc và thu tiền tại chi nhánh nhận đồ. Liên hệ quản trị viên để được
                      phân quyền.
                    </Feedback>
                  )}
                </>
              ) : (
                <>
                  {realApiMode && !canReadPayments && (
                    <Feedback tone="warning" title="Bạn chưa có quyền xem quyết toán">
                      Số tiền và trạng thái hoàn cọc chỉ hiển thị cho nhân viên có quyền đọc thanh
                      toán tại chi nhánh.
                    </Feedback>
                  )}
                  {realApiMode && settlementLoading && <Skeleton label="Đang tải quyết toán" />}
                  {realApiMode && settlementError && (
                    <Feedback tone="danger" title="Không tải được quyết toán">
                      {settlementError}
                    </Feedback>
                  )}
                  {realApiMode && backendSettlement && (
                    <>
                      <div className="settlement-table">
                        <div>
                          <span>Tiền cọc của đơn</span>
                          <strong>{settlementMoney(backendSettlement.deposit.dueVnd)}</strong>
                        </div>
                        <div>
                          <span>Cọc đã cấn trừ</span>
                          <strong>{settlementMoney(backendSettlement.deposit.deductionVnd)}</strong>
                        </div>
                        <div>
                          <span>Đã hoàn / còn có thể hoàn</span>
                          <strong>
                            {settlementMoney(backendSettlement.deposit.refundedVnd)} /{' '}
                            {settlementMoney(
                              backendSettlement.deposit.refundAvailableVnd ??
                                backendSettlement.deposit.refundRemainingVnd,
                            )}
                          </strong>
                        </div>
                        <div>
                          <span>Còn phải thu khác</span>
                          <strong>{settlementMoney(backendSettlement.extra.remainingVnd)}</strong>
                        </div>
                        <div className="settlement-total">
                          <span>Trạng thái đơn</span>
                          <strong>
                            {orderStatus[backendSettlement.status as Order['status']]?.text ??
                              'Đang xử lý'}
                          </strong>
                        </div>
                      </div>
                      {!settlementAmountsValid && (
                        <Feedback
                          tone="warning"
                          title="Chưa tải đủ dữ liệu quyết toán"
                          action={
                            <Button
                              variant="secondary"
                              loading={settlementLoading}
                              onClick={() => void refreshSettlement()}
                            >
                              Tải lại quyết toán
                            </Button>
                          }
                        />
                      )}
                    </>
                  )}
                  {onlineCheckoutNotice}
                  {realApiMode && backendReturnReady && order && (
                    <ReturnSettlementWorkflow
                      key={order.id}
                      order={order}
                      snapshot={settlementAmountsValid ? backendSettlement : undefined}
                      canReadPayments={canReadPayments}
                      canAssess={canAssessReturn}
                      canPrepare={canPrepareSettlement}
                      canCollect={canCollectPayments}
                      canApproveRefund={canApproveRefund && order.branch === initialBranch}
                      canComplete={canCompleteSettlement}
                      onRefresh={() => {
                        retry();
                        void refreshSettlement();
                      }}
                      onRefreshSettlement={() => void refreshSettlement()}
                      onCompleted={(summary) =>
                        setResult({
                          text: summary,
                          signature: previewSignature,
                          completed: true,
                        })
                      }
                    />
                  )}
                  {!realApiMode &&
                    settlement &&
                    allReturnItemsScanned &&
                    allChecked &&
                    !needsAssessment && (
                      <>
                        <div className="settlement-table">
                          <div>
                            <span>Cọc đang giữ</span>
                            <strong>{money(settlement.heldDeposit)}</strong>
                          </div>
                          <div>
                            <span>Phí trễ / hỏng / thiếu</span>
                            <strong>
                              {money(settlement.lateFee)} / {money(settlement.damageFee)} /{' '}
                              {money(settlement.missingFee)}
                            </strong>
                          </div>
                          <div>
                            <span>Cấn trừ</span>
                            <strong>{money(settlement.offset)}</strong>
                          </div>
                          <div>
                            <span>Đã hoàn</span>
                            <strong>{money(settlement.refunded)}</strong>
                          </div>
                          <div className="settlement-total">
                            <span>Còn dự kiến hoàn</span>
                            <strong>{money(settlement.remainingRefund)}</strong>
                          </div>
                        </div>
                        <p className="section-help">
                          Đây là snapshot fixture. Phí và số hoàn thực tế phải do backend quyết
                          toán; giao diện không tự tính.
                        </p>
                        {snapshotConditionMismatch && (
                          <Feedback tone="warning" title="Kết quả kiểm khác snapshot phí">
                            Bộ được chọn là Đạt nhưng snapshot vẫn có phí hỏng hoặc thiếu. Đối chiếu
                            chứng từ trước khi quyết toán; giao diện không tự sửa số tiền.
                          </Feedback>
                        )}
                        {scenario === 'refundFailed' && (
                          <Feedback tone="danger" title="Hoàn cọc chưa thành công">
                            Giao dịch RF-DEMO-01 chưa hoàn tất. Giữ nguyên lịch sử refund; xem lý do
                            và thử lại theo quyền sau khi kiểm tra, tránh hoàn trùng.
                          </Feedback>
                        )}
                      </>
                    )}
                </>
              )}
              {mode === 'return' &&
                !needsAssessment &&
                !realApiMode &&
                (!settlementReady || !allReturnItemsScanned || !allChecked) && (
                  <Feedback
                    title={
                      !allReturnItemsScanned
                        ? 'Chưa đối chiếu đủ barcode để xem quyết toán'
                        : !allChecked
                          ? 'Chưa hoàn tất kiểm từng bộ'
                          : 'Chưa có snapshot quyết toán'
                    }
                  >
                    {!allReturnItemsScanned
                      ? scannedItems.length === 0
                        ? 'Chưa quét bộ nào trong phiên này. Đối chiếu barcode trước khi xem số quyết toán; cọc vẫn đang giữ.'
                        : 'Còn barcode chưa quét trong phiên này. Theo dõi tình trạng từng bộ và tiếp tục giữ cọc; chưa dùng số dự kiến hoàn để chốt tiền.'
                      : !allChecked
                        ? 'Đối chiếu số lượng, tình trạng phụ kiện và chọn tình trạng thực tế cho từng bộ đã quét trước khi xem số tiền.'
                        : 'Cần backend trả số phí, cấn trừ và khoản còn hoàn từ chứng từ trước khi quyết toán.'}
                  </Feedback>
                )}
              {mode === 'return' && !realApiMode && (
                <p className="section-help">
                  Phương thức hoàn cọc qua SePay chưa chốt. Chỉ hiển thị trạng thái giao dịch thực
                  tế; không suy ra đã hoàn từ số dự kiến hoàn.
                </p>
              )}
              {result?.signature === previewSignature && !restricted && (
                <Feedback
                  tone="success"
                  title={
                    realApiMode
                      ? 'Đã cập nhật đơn trên máy chủ'
                      : 'Đã kiểm tra điều kiện trong phiên demo'
                  }
                >
                  {result.text}
                </Feedback>
              )}
              {operationIssue && (
                <Feedback
                  tone="danger"
                  title={mode === 'handover' ? 'Chưa giao được đồ' : 'Chưa nhận trả được'}
                  action={
                    ['ORDER_VERSION_CONFLICT', 'INVALID_ORDER_TRANSITION'].includes(
                      operationIssueCode,
                    ) ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          retry();
                          void refreshSettlement();
                          setOperationIssue('');
                          setOperationIssueCode('');
                        }}
                      >
                        Tải lại đơn và quét lại
                      </Button>
                    ) : undefined
                  }
                >
                  {operationIssue}
                </Feedback>
              )}
              {mode === 'handover' &&
                ['UNIT_STILL_WITH_CUSTOMER', 'UNIT_NOT_READY'].includes(operationIssueCode) && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      go('orders', { order: order?.id ?? orderId, filter: 'Sắp giao' })
                    }
                  >
                    Mở đơn để phân công bộ thay thế
                  </Button>
                )}
              {mode === 'return' && result?.signature === previewSignature && !restricted && (
                <div
                  className="return-review"
                  aria-label={
                    realApiMode
                      ? 'Tóm tắt các bộ đã cập nhật'
                      : 'Tóm tắt các bộ đã kiểm trong bản xem trước'
                  }
                >
                  <strong>
                    Đã kiểm {selectedReturnItems.length}/{returnableItems.length} bộ
                  </strong>
                  <ul>
                    {scannedItems.map((item) => (
                      <li key={item.id}>
                        {item.unitCode} ·{' '}
                        {returnConditions[item.id] === 'PASSED' ||
                        returnConditions[item.id] === 'NEW' ||
                        returnConditions[item.id] === 'GOOD'
                          ? 'Đạt'
                          : returnConditions[item.id] === 'FAIR' ||
                              returnConditions[item.id] === 'POOR' ||
                              returnConditions[item.id] === 'DAMAGED' ||
                              returnConditions[item.id] === 'PENDING_ASSESSMENT'
                            ? 'Cần đánh giá'
                            : 'Chưa chọn tình trạng'}
                      </li>
                    ))}
                  </ul>
                  {remainingReturnItems.length > 0 && (
                    <p>
                      Còn ở khách: {remainingReturnItems.map((item) => item.unitCode).join(', ')}
                    </p>
                  )}
                </div>
              )}
              {realApiMode && mode === 'return' && !backendReturnReady && (
                <>
                  {missingReturnItems.length > 0 && (
                    <Feedback tone="warning" title={`Báo thất lạc ${missingReturnItems.length} bộ`}>
                      {missingReturnItems.map((item) => item.unitCode).join(', ')}. Sau khi xác
                      nhận, bộ ngừng cho thuê. Nhập phí đền ở phần quyết toán.
                    </Feedback>
                  )}
                  {remainingReturnItems.length > 0 && (
                    <Feedback tone="info" title="Nhận trả một phần">
                      Còn ở khách: {remainingReturnItems.map((item) => item.unitCode).join(', ')}.
                      Đơn vẫn đang thuê và cọc được giữ đến khi xử lý hết các bộ.
                    </Feedback>
                  )}
                </>
              )}
              {!backendReturnReady && (
                <div className="task-final">
                  <Button
                    onClick={() => {
                      if (mode === 'handover' && realApiMode) setHandoverConfirmOpen(true);
                      else void (mode === 'handover' ? performHandover() : performReturn());
                    }}
                    loading={operationBusy}
                    disabled={
                      !scannedEnough ||
                      !allChecked ||
                      !allEvidenceSelected ||
                      needsAssessmentNote ||
                      restricted ||
                      backendReturnReady ||
                      (realApiMode && mode === 'return' && !canReturn) ||
                      (realApiMode &&
                        mode === 'handover' &&
                        (!canCollectPayments || !handoverPaymentReady)) ||
                      (mode === 'handover' &&
                        ((effectiveMethod === 'CASH' && !cashChecksComplete) ||
                          (effectiveMethod === 'BANK_TRANSFER' && !paymentConfirmed)))
                    }
                  >
                    {mode === 'handover'
                      ? realApiMode
                        ? effectiveMethod === 'BANK_TRANSFER' || paymentConfirmed
                          ? 'Xác nhận giao đồ'
                          : 'Xác nhận thu tiền và giao đồ'
                        : 'Kiểm tra điều kiện giao'
                      : order.status === 'ACTIVE'
                        ? realApiMode
                          ? !scannedItems.length && missingReturnItems.length
                            ? `Xác nhận thất lạc ${missingReturnItems.length} bộ`
                            : `Xác nhận nhận ${scannedItems.length}/${returnableItems.length} bộ${missingReturnItems.length ? `, thất lạc ${missingReturnItems.length} bộ` : ''}`
                          : `Xem trước nhận ${scannedItems.length}/${returnableItems.length} bộ`
                        : realApiMode
                          ? 'Đang chờ xử lý quyết toán'
                          : 'Xem trước quyết toán'}
                  </Button>
                  {!scannedEnough && (
                    <p role="status">
                      {mode === 'handover'
                        ? 'Quét đủ các mã bộ của đơn trước khi kiểm tra.'
                        : 'Quét ít nhất một mã bộ của đơn trước khi kiểm tra.'}
                    </p>
                  )}
                  {scannedEnough && !allChecked && (
                    <p role="status">
                      {mode === 'return'
                        ? 'Đối chiếu phụ kiện và chọn kết quả kiểm cho các bộ đã quét.'
                        : 'Đánh dấu tình trạng và phụ kiện cho mọi bộ của đơn.'}
                    </p>
                  )}
                  {needsAssessmentNote && (
                    <p role="status">Mô tả vấn đề cần đánh giá trước khi xem kết quả nhận trả.</p>
                  )}
                  {realApiMode && mode === 'return' && scannedEnough && !repairScheduleComplete && (
                    <p role="status">
                      Bộ hư hỏng (nhẹ hoặc nặng) sẽ chuyển sang sửa: nhập ngày giờ dự kiến sửa xong,
                      sau thời điểm hiện tại.
                    </p>
                  )}
                  {realApiMode && !allEvidenceSelected && (
                    <p role="status">
                      Chọn ít nhất một ảnh bằng chứng cho mỗi bộ đã đối chiếu trước khi xác nhận.
                    </p>
                  )}
                  {realApiMode && backendReturnReady && (
                    <p role="status">
                      Đơn đã ở bước kiểm tra trả. Hãy dùng quyền quyết toán/hoàn cọc riêng; không
                      gửi lại nhận trả.
                    </p>
                  )}
                  {realApiMode && mode === 'return' && order.status === 'ACTIVE' && !canReturn && (
                    <p role="status">
                      Bạn có quyền xem hoặc đánh giá đơn nhưng chưa có quyền nhận trả tại phạm vi
                      chi nhánh.
                    </p>
                  )}
                  {mode === 'handover' &&
                    scannedEnough &&
                    allChecked &&
                    effectiveMethod === 'CASH' &&
                    !cashChecksComplete && (
                      <p role="status">
                        {tooEarlyForPickup
                          ? `Chưa đến giờ nhận đồ. Có thể thu tiền và giao từ ${order.pickup}.`
                          : 'Tick từng ô tiền thuê và tiền cọc sau khi đã nhận đủ, rồi bấm xác nhận giao.'}
                      </p>
                    )}
                  {mode === 'return' && (
                    <p>
                      {realApiMode
                        ? 'Sau khi xác nhận nhận trả, đơn chuyển sang bước kiểm tra đồ rồi quyết toán cọc.'
                        : 'Cọc chỉ hoàn sau kiểm tra và quyết toán được xác nhận.'}
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>
          <aside className="task-side">
            {!(realApiMode && backendReturnReady) && (
              <MoneyBreakdown
                lines={handoverMoney ?? order.money}
                title="Trạng thái tiền của đơn"
              />
            )}
            <div className="task-side-note">
              <p className="eyebrow">TÓM TẮT ĐƠN</p>
              <p>
                <strong>{order.items.length} bộ</strong> · {orderStatus[order.status].text}
              </p>
              {deposit?.status && (
                <p>
                  <strong>Cọc:</strong>{' '}
                  {handoverMoney?.find((line) => line.label === 'Tiền cọc')?.status ??
                    deposit.status}
                </p>
              )}
              <details>
                <summary>Trạng thái từng bộ</summary>
                <ul>
                  {order.items.map((item) => (
                    <li key={item.id}>
                      {item.unitCode ?? 'Chưa gán mã'} · {item.unitStatus}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
