import { useCallback, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Navigate } from '../App';
import {
  Button,
  ConfirmDialog,
  DateField,
  DateTimeField,
  DetailDialog,
  EmptyState,
  Feedback,
  Field,
  SelectField,
  TextAreaField,
  StatusLabel,
  Skeleton,
  Pagination,
  tablePageSize,
} from '../components/ui';
import { formatVietnamDateTime } from '../utils/date-format';
import {
  BranchSelector,
  FilterBar,
  InlineIssue,
  KeyFacts,
  PageHeading,
  Panel,
  StateGate,
  Timeline,
  UnitDetailPanel,
} from '../components/studio';
import {
  blockOverdueLabel,
  blockStatusLabels,
  blockTypeLabels,
  conditionLabels,
  unitStatusLabels,
} from '../components/statusLabels';
import { useFixtureResource } from '../components/useFixtureResource';
import { useBranchOptions } from '../components/useBranchOptions';
import {
  studioAdapter,
  type Transfer,
  type TransferStatus,
  type Unit,
  type UnitBlock,
} from '../fixtures/studio';
import type { DemoScenario } from '../fixtures/types';
import { newTransferHistory } from '../utils/transfer-history';
import { normalizeSearchText } from '../utils/search';
import {
  apiEnabled,
  cancelUnitBlock,
  changeInventoryUnitStatus,
  completeUnitBlock,
  createCapacityWindow,
  createInventoryUnit,
  createUnitBlock,
  deleteCapacityWindow,
  inspectInventoryUnit,
  listCapacityWindows,
  listInventoryUnitEvents,
  listUnitBlocks,
  hasAccessToken,
  retireInventoryUnit,
  startUnitBlock,
  updateCapacityWindow,
  updateUnitBlock,
  type CapacityWindowRecord,
  type ScheduledBlock,
} from '../api/client';
import { unitScheduleSummary } from '../utils/unit-schedule';
import { colorLabel, labelCase } from '../components/statusLabels';

const localDateTimeInput = (offsetMinutes: number) => {
  const value = new Date(Date.now() + offsetMinutes * 60_000);
  value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
  return value.toISOString().slice(0, 16);
};
const toLocalDateTimeInput = (value: string) => {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

function CreateInventoryUnitPanel({
  scenario,
  branch,
  onCreated,
}: {
  scenario: DemoScenario;
  branch: string;
  onCreated: (unit: Unit) => void;
}) {
  const { loading, error, data, retry } = useFixtureResource(scenario, studioAdapter.details);
  const [unitCode, setUnitCode] = useState('');
  const [variantId, setVariantId] = useState('');
  const [acquiredAt, setAcquiredAt] = useState('');
  const [acquiredDateValid, setAcquiredDateValid] = useState(true);
  const [cost, setCost] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    unitCode?: string;
    variantId?: string;
    cost?: string;
  }>({});
  const [notes, setNotes] = useState('');
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const variants = (data ?? [])
    .flatMap((model) =>
      model.variants.map((variant) => ({
        id: variant.apiId,
        label: `${model.name} · ${variant.size} / ${colorLabel(variant.color)}`,
      })),
    )
    .filter((variant): variant is { id: string; label: string } => !!variant.id);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!acquiredDateValid) {
      setIssue('Kiểm tra ngày nhập kho.');
      return;
    }
    const nextErrors = {
      unitCode: unitCode.trim() ? undefined : 'Nhập barcode của bộ.',
      variantId: variantId ? undefined : 'Chọn mẫu và biến thể.',
      cost:
        cost && (!Number.isSafeInteger(Number(cost)) || Number(cost) < 0)
          ? 'Giá nhập phải là số nguyên không âm.'
          : undefined,
    };
    setFieldErrors(nextErrors);
    if (nextErrors.unitCode || nextErrors.variantId || nextErrors.cost) return;
    setBusy(true);
    setIssue('');
    try {
      const unit = await createInventoryUnit({
        unitCode,
        variantId,
        branchName: branch,
        acquiredAt: acquiredAt || undefined,
        acquisitionCostVnd: cost ? Number(cost) : undefined,
        conditionNotes: notes.trim() || undefined,
      });
      onCreated(unit);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Không thể tạo bộ mới.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={`Ghi nhận bộ mới · ${branch}`}>
      {loading ? (
        <Skeleton label="Đang tải biến thể đang kinh doanh…" />
      ) : (
        <form
          className="stack-form inventory-unit-form"
          noValidate
          onSubmit={(event) => void save(event)}
        >
          <div className="feature-filters">
            <Field
              label="Barcode bộ"
              required
              value={unitCode}
              disabled={busy}
              error={fieldErrors.unitCode}
              onChange={(event) => {
                setUnitCode(event.target.value.toUpperCase());
                setFieldErrors((current) => ({ ...current, unitCode: undefined }));
              }}
              hint="Chỉ dùng chữ, số và dấu gạch nối."
            />
            <SelectField
              label="Mẫu / biến thể"
              required
              value={variantId}
              disabled={busy || !variants.length}
              error={fieldErrors.variantId}
              onChange={(event) => {
                setVariantId(event.target.value);
                setFieldErrors((current) => ({ ...current, variantId: undefined }));
              }}
            >
              <option value="">Chọn biến thể</option>
              {[...variants]
                .sort((left, right) => left.label.localeCompare(right.label, 'vi'))
                .map((variant) => (
                  <option value={variant.id} key={variant.id}>
                    {variant.label}
                  </option>
                ))}
            </SelectField>
            <DateField
              label="Ngày nhập"
              value={acquiredAt}
              disabled={busy}
              onChange={setAcquiredAt}
              onValidityChange={setAcquiredDateValid}
            />
            <Field
              label="Giá nhập (đ)"
              type="number"
              min="0"
              step="1000"
              value={cost}
              disabled={busy}
              error={fieldErrors.cost}
              onChange={(event) => {
                setCost(event.target.value);
                setFieldErrors((current) => ({ ...current, cost: undefined }));
              }}
            />
          </div>
          <TextAreaField
            label="Ghi chú tiếp nhận"
            value={notes}
            disabled={busy}
            onChange={(event) => setNotes(event.target.value)}
          />
          {!variants.length && !loading && (
            <Feedback tone="warning" title="Chưa có biến thể để nhập kho">
              Hãy kiểm tra quyền xem danh mục và trạng thái kinh doanh của biến thể.
            </Feedback>
          )}
          {error && (
            <Feedback tone="danger" title="Không tải được danh mục">
              {String(error)}{' '}
              <button type="button" className="text-button" onClick={retry}>
                Thử lại
              </button>
            </Feedback>
          )}
          {issue && (
            <Feedback tone="danger" title="Chưa tạo được bộ">
              {issue}
            </Feedback>
          )}
          <Button type="submit" loading={busy} disabled={loading || !variants.length}>
            Tạo bộ chờ kiểm tra
          </Button>
        </form>
      )}
    </Panel>
  );
}

const transferStatus: Record<TransferStatus, string> = {
  REQUESTED: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  IN_TRANSIT: 'Đang vận chuyển',
  RECEIVED: 'Đã nhận đủ',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy',
};
const transferNextStep: Partial<Record<TransferStatus, string>> = {
  REQUESTED: 'Chờ quản lý duyệt',
  APPROVED: 'Chờ chi nhánh xuất gửi đi',
  IN_TRANSIT: 'Chờ chi nhánh nhận kiểm và nhận',
};

export function InventoryPage({
  scenario,
  branch,
  go,
  canManage = true,
}: {
  scenario: DemoScenario;
  branch: string;
  go: Navigate;
  canManage?: boolean;
}) {
  const realApiMode = apiEnabled && hasAccessToken();
  const { loading, error, data, retry } = useFixtureResource(
    scenario,
    studioAdapter.units,
    branch,
    { keepDataOnRetry: true },
  );
  const loadBlocks = useCallback(
    async () => (realApiMode ? listUnitBlocks({ branchName: branch }) : []),
    [branch, realApiMode],
  );
  const blocksResource = useFixtureResource(scenario, loadBlocks, branch, {
    keepDataOnRetry: true,
  });
  const loadCapacity = useCallback(
    async () => (realApiMode && branch ? listCapacityWindows(branch) : []),
    [branch, realApiMode],
  );
  const capacityResource = useFixtureResource(scenario, loadCapacity, branch);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('Tất cả');
  const [selected, setSelected] = useState<Unit>();
  const [barcodeIssue, setBarcodeIssue] = useState('');
  const [blockType, setBlockType] = useState<UnitBlock['type']>('CLEANING');
  const [from, setFrom] = useState(() => localDateTimeInput(60));
  // Default window matches the default 60-minute effort.
  const [until, setUntil] = useState(() => localDateTimeInput(120));
  const [reason, setReason] = useState('');
  const [effort, setEffort] = useState('60');
  const [blockCost, setBlockCost] = useState('');
  const [capacityWindowId, setCapacityWindowId] = useState('');
  const [editingBlock, setEditingBlock] = useState<ScheduledBlock>();
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  const [blockIssue, setBlockIssue] = useState('');
  const [blockNotice, setBlockNotice] = useState('');
  const [scheduleIssue, setScheduleIssue] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [capacityIssue, setCapacityIssue] = useState('');
  const [capacityNotice, setCapacityNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCreateUnit, setShowCreateUnit] = useState(false);
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [inspectionGrade, setInspectionGrade] = useState<
    'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED'
  >('GOOD');
  const [unitTargetStatus, setUnitTargetStatus] = useState<'' | 'READY' | 'CLEANING' | 'REPAIR'>(
    '',
  );
  const [operationNotes, setOperationNotes] = useState('');
  const [retirementOpen, setRetirementOpen] = useState(false);
  const [retirementNotes, setRetirementNotes] = useState('');
  const [cancelTarget, setCancelTarget] = useState<ScheduledBlock>();
  const [cancelReason, setCancelReason] = useState('');
  const [windowStart, setWindowStart] = useState(() => localDateTimeInput(24 * 60 + 9 * 60));
  const [windowEnd, setWindowEnd] = useState(() => localDateTimeInput(24 * 60 + 12 * 60));
  const [windowMinutes, setWindowMinutes] = useState('120');
  const [windowNotes, setWindowNotes] = useState('');
  const [editingWindow, setEditingWindow] = useState<CapacityWindowRecord>();
  const [deleteWindowTarget, setDeleteWindowTarget] = useState<CapacityWindowRecord>();
  const activeDetailBarcodeRef = useRef<string | undefined>(undefined);
  const closeUnitDetail = () => {
    activeDetailBarcodeRef.current = undefined;
    setSelected(undefined);
  };
  const refreshUnitDetail = async (unit: Unit) => {
    if (!unit.apiId || !realApiMode) {
      if (activeDetailBarcodeRef.current === unit.barcode) setSelected(unit);
      return;
    }
    try {
      const [blocks, history] = await Promise.all([
        listUnitBlocks({ unitId: unit.apiId }),
        listInventoryUnitEvents(unit.apiId),
      ]);
      if (activeDetailBarcodeRef.current === unit.barcode) {
        setSelected({
          ...unit,
          blocks,
          history,
        });
      }
    } catch (error) {
      if (activeDetailBarcodeRef.current === unit.barcode) {
        setSelected(unit);
        setIssue(error instanceof Error ? error.message : 'Không tải được lịch sử bộ.');
      }
    }
  };
  const selectUnit = (unit: Unit) => {
    setIssue('');
    setNotice('');
    setUnitTargetStatus('');
    setBlockIssue('');
    setBlockNotice('');
    setScheduleIssue('');
    setScheduleNotice('');
    setEditingBlock(undefined);
    setShowBlockForm(false);
    activeDetailBarcodeRef.current = unit.barcode;
    setSelected(unit);
    void refreshUnitDetail(unit);
  };
  const addBlock = async () => {
    setBlockIssue('');
    setBlockNotice('');
    if (!selected || !reason.trim() || until <= from) {
      setBlockIssue('Nhập lý do và khoảng block hợp lệ.');
      return;
    }
    if (
      !Number.isInteger(Number(effort)) ||
      Number(effort) < 1 ||
      (blockCost && (!Number.isSafeInteger(Number(blockCost)) || Number(blockCost) < 0))
    ) {
      setBlockIssue('Kiểm tra số phút xử lý và chi phí dự kiến.');
      return;
    }
    setBusy(true);
    setBlockIssue('');
    setBlockNotice('');
    try {
      if (editingBlock && realApiMode) {
        await updateUnitBlock(editingBlock.id, {
          blockType: blockType,
          blockedFrom: from,
          blockedUntil: until,
          capacityWindowId: capacityWindowId || null,
          estimatedEffortMinutes: Number(effort),
          costVnd: blockCost ? Number(blockCost) : null,
          reason: reason.trim(),
          expectedUpdatedAt: editingBlock.updatedAt,
        });
        setEditingBlock(undefined);
        blocksResource.retry();
        await refreshUnitDetail(selected);
      } else if (realApiMode && selected.apiId) {
        await createUnitBlock(selected.apiId, {
          type: blockType,
          from,
          until,
          reason: reason.trim(),
          capacityWindowId: capacityWindowId || undefined,
          estimatedEffortMinutes: Number(effort),
          costVnd: blockCost ? Number(blockCost) : undefined,
        });
        blocksResource.retry();
        await refreshUnitDetail(selected);
      } else {
        const updated = await studioAdapter.addBlock(
          selected.barcode,
          { type: blockType, from, until, reason, status: 'PLANNED' },
          scenario,
        );
        if (activeDetailBarcodeRef.current === selected.barcode) setSelected(updated);
      }
      retry();
      setReason('');
      setBlockNotice(
        editingBlock
          ? `Đã cập nhật lịch ${blockTypeLabels[blockType]} cho ${selected.barcode}.`
          : realApiMode
            ? `Đã tạo lịch ${blockTypeLabels[blockType]} cho ${selected.barcode} trên hệ thống.`
            : `Đã tạo block ${blockTypeLabels[blockType]} cho ${selected.barcode} trong fixture.`,
      );
      setShowBlockForm(false);
    } catch (e) {
      setBlockIssue(e instanceof Error ? e.message : 'Không tạo được block.');
    } finally {
      setBusy(false);
    }
  };
  const updateUnit = async (operation: () => Promise<Unit>, successMessage: string) => {
    if (!selected) return;
    setBusy(true);
    setIssue('');
    setNotice('');
    try {
      const updated = await operation();
      const detailStillOpen = activeDetailBarcodeRef.current === selected.barcode;
      if (detailStillOpen)
        setSelected({ ...updated, blocks: selected.blocks, history: selected.history });
      retry();
      if (detailStillOpen) await refreshUnitDetail(updated);
      setOperationNotes('');
      setNotice(successMessage);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Không thể cập nhật bộ.');
    } finally {
      setBusy(false);
    }
  };
  const updateBlock = async (block: ScheduledBlock, action: 'start' | 'complete') => {
    setBusy(true);
    setScheduleIssue('');
    setScheduleNotice('');
    try {
      if (action === 'start') await startUnitBlock(block.id);
      else await completeUnitBlock(block.id);
      blocksResource.retry();
      retry();
      if (selected) await refreshUnitDetail(selected);
      setScheduleNotice(
        action === 'start'
          ? 'Đã bắt đầu lịch xử lý.'
          : 'Đã hoàn tất lịch xử lý; bộ đã chuyển sang sẵn sàng.',
      );
    } catch (error) {
      setScheduleIssue(error instanceof Error ? error.message : 'Không cập nhật được lịch xử lý.');
    } finally {
      setBusy(false);
    }
  };
  const confirmCancelBlock = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setBusy(true);
    setScheduleIssue('');
    setScheduleNotice('');
    try {
      await cancelUnitBlock(cancelTarget.id, cancelReason.trim());
      setCancelTarget(undefined);
      setCancelReason('');
      blocksResource.retry();
      retry();
      if (selected) await refreshUnitDetail(selected);
      setScheduleNotice('Đã hủy lịch; lịch sử vẫn được lưu.');
    } catch (error) {
      setScheduleIssue(error instanceof Error ? error.message : 'Không hủy được lịch xử lý.');
    } finally {
      setBusy(false);
    }
  };
  const addCapacityWindow = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCapacityIssue('');
    setCapacityNotice('');
    const availableMinutes = Number(windowMinutes);
    if (
      !branch ||
      !windowStart ||
      windowEnd <= windowStart ||
      !Number.isInteger(availableMinutes) ||
      availableMinutes < 1
    ) {
      setCapacityIssue('Kiểm tra khoảng thời gian và số phút làm việc.');
      return;
    }
    setBusy(true);
    setCapacityIssue('');
    setCapacityNotice('');
    try {
      if (editingWindow) {
        await updateCapacityWindow(editingWindow.id, {
          startsAt: windowStart,
          endsAt: windowEnd,
          availableMinutes,
          notes: windowNotes.trim() || null,
          expectedUpdatedAt: editingWindow.updatedAt,
        });
        setEditingWindow(undefined);
        setCapacityNotice('Đã cập nhật ca xử lý.');
      } else {
        await createCapacityWindow(branch, {
          startsAt: windowStart,
          endsAt: windowEnd,
          availableMinutes,
          notes: windowNotes.trim() || undefined,
        });
        setCapacityNotice('Đã thêm ca xử lý cho chi nhánh.');
      }
      capacityResource.retry();
      setWindowNotes('');
    } catch (error) {
      setCapacityIssue(error instanceof Error ? error.message : 'Không thể tạo ca xử lý.');
    } finally {
      setBusy(false);
    }
  };
  const confirmDeleteCapacityWindow = async () => {
    if (!deleteWindowTarget) return;
    setBusy(true);
    setCapacityIssue('');
    setCapacityNotice('');
    try {
      await deleteCapacityWindow(deleteWindowTarget.id);
      setDeleteWindowTarget(undefined);
      if (editingWindow?.id === deleteWindowTarget.id) setEditingWindow(undefined);
      capacityResource.retry();
      blocksResource.retry();
      setCapacityNotice(
        'Đã xóa ca xử lý. Các lịch xử lý đã gắn vẫn giữ nguyên, chỉ không còn thuộc ca này.',
      );
    } catch (error) {
      setCapacityIssue(error instanceof Error ? error.message : 'Không xóa được ca xử lý.');
    } finally {
      setBusy(false);
    }
  };
  const availableStatusTargets =
    selected?.status === 'READY'
      ? (['CLEANING', 'REPAIR'] as const)
      : selected?.status === 'CLEANING'
        ? (['READY', 'REPAIR'] as const)
        : selected?.status === 'REPAIR'
          ? (['READY'] as const)
          : ([] as const);
  const effectiveUnitTarget = availableStatusTargets.some((status) => status === unitTargetStatus)
    ? unitTargetStatus
    : '';
  return (
    <StateGate
      loading={loading && !data}
      error={error}
      data={data}
      retry={retry}
      emptyTitle="Kho chưa có bộ trang phục"
    >
      {(units) => {
        const lookupScannedBarcode = (event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          const code = search.trim().toUpperCase();
          if (!code) return;

          const unit = units.find((unit) => unit.barcode.toUpperCase() === code);
          const modelMatch = units.some(
            (unit) =>
              unit.branch === branch &&
              normalizeSearchText(`${unit.model} ${unit.variant}`).includes(
                normalizeSearchText(search),
              ),
          );
          const barcodeLike = /^[A-Z0-9][A-Z0-9._/-]{2,49}$/i.test(code) && /[0-9_-]/.test(code);
          if (!unit && (!barcodeLike || modelMatch)) return;

          event.preventDefault();
          setBarcodeIssue('');
          if (unit?.branch !== branch) {
            setBarcodeIssue('Không tìm thấy barcode này trong kho. Kiểm tra mã hoặc chi nhánh.');
            return;
          }
          setSearch(code);
          setFilter('Tất cả');
          selectUnit(unit);
        };
        const visible = units.filter(
          (u) =>
            u.branch === branch &&
            (filter === 'Tất cả' || u.status === filter) &&
            normalizeSearchText(`${u.barcode} ${u.model} ${u.variant}`).includes(
              normalizeSearchText(search),
            ),
        );
        const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / tablePageSize)));
        const pageUnits = visible.slice(
          (currentPage - 1) * tablePageSize,
          currentPage * tablePageSize,
        );
        return (
          <div className="page">
            <PageHeading
              title="Kho theo barcode"
              action={
                canManage ? (
                  <div className="feature-actions">
                    <Button variant="secondary" onClick={() => go('transfers')}>
                      Phiếu điều chuyển
                    </Button>
                    {realApiMode && (
                      <Button onClick={() => setShowCreateUnit((value) => !value)}>
                        {showCreateUnit ? 'Đóng nhập bộ' : '+ Nhập bộ mới'}
                      </Button>
                    )}
                  </div>
                ) : undefined
              }
            />
            {showCreateUnit && realApiMode && canManage && (
              <CreateInventoryUnitPanel
                scenario={scenario}
                branch={branch}
                onCreated={(unit) => {
                  setShowCreateUnit(false);
                  activeDetailBarcodeRef.current = unit.barcode;
                  setSelected(unit);
                  retry();
                  setNotice(`Đã ghi nhận ${unit.barcode}; bộ đang chờ kiểm tra đầu vào.`);
                }}
              />
            )}
            <div className="inventory-workspace">
              <div
                className="inventory-main-column"
                role="region"
                aria-label="Danh sách và lịch bộ"
                tabIndex={0}
              >
                <Panel title="Tra cứu bộ">
                  <FilterBar className="inventory-lookup">
                    <Field
                      label="Tìm mẫu hoặc quét barcode"
                      value={search}
                      placeholder="Tên mẫu, size/màu hoặc barcode"
                      autoComplete="off"
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                        setBarcodeIssue('');
                      }}
                      onKeyDown={lookupScannedBarcode}
                    />
                    <SelectField
                      label="Trạng thái vận hành"
                      value={filter}
                      onChange={(e) => {
                        setFilter(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option>Tất cả</option>
                      {Object.entries(unitStatusLabels).map(([code, label]) => (
                        <option value={code} key={code}>
                          {label}
                        </option>
                      ))}
                    </SelectField>
                  </FilterBar>
                  <InlineIssue text={barcodeIssue} />
                </Panel>
                <Panel title={`${visible.length} bộ tại ${branch}`}>
                  <div className="inventory-unit-cards" aria-label="Danh sách bộ trang phục">
                    {pageUnits.map((unit) => (
                      <article
                        className={`inventory-unit-card ${selected?.barcode === unit.barcode ? 'selected' : ''}`}
                        key={unit.barcode}
                        onClick={() => selectUnit(unit)}
                      >
                        <div className="inventory-unit-card__head">
                          <div>
                            <button
                              type="button"
                              className="row-open"
                              aria-label={`Chi tiết bộ ${unit.barcode}`}
                            >
                              {unit.barcode}
                            </button>
                            <span>{unit.model}</span>
                            <small>{unit.variant}</small>
                          </div>
                          <StatusLabel
                            text={
                              unit.activeRentalOrderCode
                                ? 'Đang thuê'
                                : unitStatusLabels[unit.status]
                            }
                            tone={
                              unit.activeRentalOrderCode
                                ? 'info'
                                : unit.status === 'READY'
                                  ? 'success'
                                  : unit.status === 'REPAIR'
                                    ? 'danger'
                                    : 'warning'
                            }
                          />
                        </div>
                        <dl className="inventory-unit-card__facts">
                          <div>
                            <dt>Tình trạng</dt>
                            <dd>{conditionLabels[unit.condition] ?? unit.condition}</dd>
                          </div>
                          <div>
                            <dt>Khả dụng</dt>
                            <dd>
                              {unit.activeRentalOrderCode
                                ? `Đang thuê · ${unit.activeRentalOrderCode}`
                                : unit.available
                                  ? 'Có sẵn'
                                  : 'Không khả dụng'}
                            </dd>
                          </div>
                          <div>
                            <dt>Lịch chặn</dt>
                            <dd>
                              {
                                unit.blocks.filter(
                                  (block) =>
                                    block.status !== 'COMPLETED' && block.status !== 'CANCELLED',
                                ).length
                              }
                            </dd>
                          </div>
                          <div>
                            <dt>Ngày nhập</dt>
                            <dd>
                              {unit.acquiredAt ? formatVietnamDateTime(unit.acquiredAt) : '—'}
                            </dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>
                  <p className="table-scroll-hint">Trên điện thoại, vuốt ngang để xem đủ cột.</p>
                  <div
                    className="responsive-table inventory-unit-table"
                    role="region"
                    aria-label="Bảng bộ trang phục, kéo ngang để xem thêm cột"
                    tabIndex={0}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Barcode</th>
                          <th>Mẫu / biến thể</th>
                          <th title="Chất lượng đồ: như mới, trầy xước, hư hỏng…">Tình trạng</th>
                          <th title="Bộ đang ở khâu nào: sẵn sàng, đang cho thuê, vệ sinh, sửa…">
                            Vận hành
                          </th>
                          <th title="Có cho thuê được trong kỳ đang chọn hay không">Khả dụng</th>
                          <th>Lịch xử lý</th>
                          <th>Ngày nhập</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageUnits.map((u) => (
                          <tr
                            key={u.barcode}
                            className={`row-clickable ${selected?.barcode === u.barcode ? 'selected' : ''}`}
                            onClick={() => selectUnit(u)}
                          >
                            <td>
                              <button
                                type="button"
                                className="row-open"
                                title={u.barcode}
                                aria-label={`Chi tiết bộ ${u.barcode}`}
                              >
                                {u.barcode}
                              </button>
                            </td>
                            <td>
                              {u.model}
                              <small>{u.variant}</small>
                            </td>
                            <td>{conditionLabels[u.condition] ?? u.condition}</td>
                            <td>
                              <StatusLabel
                                text={
                                  u.activeRentalOrderCode ? 'Đang thuê' : unitStatusLabels[u.status]
                                }
                                tone={
                                  u.activeRentalOrderCode
                                    ? 'info'
                                    : u.status === 'READY'
                                      ? 'success'
                                      : u.status === 'REPAIR'
                                        ? 'danger'
                                        : 'warning'
                                }
                              />
                            </td>
                            <td>
                              {u.activeRentalOrderCode
                                ? `Đang thuê · ${u.activeRentalOrderCode}`
                                : u.available
                                  ? 'Có sẵn'
                                  : 'Không khả dụng'}
                            </td>
                            <td>{unitScheduleSummary(u, blocksResource.data ?? [])}</td>
                            <td>{u.acquiredAt ? formatVietnamDateTime(u.acquiredAt) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    label="Trang danh sách bộ"
                    page={currentPage}
                    total={visible.length}
                    onChange={setPage}
                  />
                  {!visible.length && (
                    <p className="muted">
                      {search.trim()
                        ? 'Không tìm thấy barcode hoặc mẫu trong chi nhánh này.'
                        : 'Không có bộ phù hợp bộ lọc.'}
                    </p>
                  )}
                </Panel>
                <details className="inventory-secondary-section">
                  <summary>
                    Lịch xử lý · {blocksResource.data?.length ?? 0}
                    {blocksResource.error ? ' · Lỗi tải' : ''}
                  </summary>
                  <Panel
                    title="Lịch xử lý tại chi nhánh"
                    action={
                      <Button
                        type="button"
                        variant="quiet"
                        loading={blocksResource.loading}
                        onClick={blocksResource.retry}
                      >
                        Tải lại
                      </Button>
                    }
                  >
                    <InlineIssue
                      text={scheduleIssue}
                      conflict={scenario === 'conflict' || scenario === 'version'}
                    />
                    {scheduleNotice && (
                      <Feedback tone="success" title="Đã cập nhật lịch xử lý">
                        {scheduleNotice}
                      </Feedback>
                    )}
                    {blocksResource.error && (
                      <Feedback tone="danger" title="Không tải được lịch xử lý">
                        {String(blocksResource.error)}{' '}
                        <button
                          type="button"
                          className="text-button"
                          onClick={blocksResource.retry}
                        >
                          Thử lại
                        </button>
                      </Feedback>
                    )}
                    {blocksResource.loading && !blocksResource.data ? (
                      <Skeleton label="Đang tải lịch…" />
                    ) : blocksResource.data?.length ? (
                      <div
                        className="responsive-table inventory-block-table"
                        role="region"
                        aria-label="Bảng lịch xử lý"
                        aria-busy={blocksResource.loading}
                        tabIndex={0}
                      >
                        <table>
                          <thead>
                            <tr>
                              <th>Barcode</th>
                              <th>Công việc</th>
                              <th>Thời gian</th>
                              <th>Trạng thái</th>
                              <th>Thao tác</th>
                            </tr>
                          </thead>
                          <tbody>
                            {blocksResource.data.map((block) => (
                              <tr key={block.id}>
                                <td data-label="Barcode">{block.unitCode || 'Bộ trang phục'}</td>
                                <td data-label="Công việc">
                                  <div>
                                    {labelCase(blockTypeLabels[block.type])}
                                    {block.reason && <small>{block.reason}</small>}
                                  </div>
                                </td>
                                <td data-label="Thời gian">
                                  <div>
                                    {formatVietnamDateTime(block.from)}
                                    <small>đến {formatVietnamDateTime(block.until)}</small>
                                  </div>
                                </td>
                                <td data-label="Trạng thái">
                                  <StatusLabel
                                    text={blockStatusLabels[block.status]}
                                    tone={
                                      block.status === 'COMPLETED'
                                        ? 'success'
                                        : block.status === 'CANCELLED'
                                          ? 'neutral'
                                          : block.status === 'IN_PROGRESS'
                                            ? 'warning'
                                            : 'info'
                                    }
                                  />
                                  {blockOverdueLabel(block) && (
                                    <StatusLabel text={blockOverdueLabel(block)!} tone="danger" />
                                  )}
                                </td>
                                <td>
                                  {canManage && block.status === 'PLANNED' && (
                                    <div className="row-actions">
                                      <Button
                                        type="button"
                                        variant="quiet"
                                        disabled={busy || blocksResource.loading}
                                        onClick={() => void updateBlock(block, 'start')}
                                      >
                                        Bắt đầu
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="quiet"
                                        disabled={busy || blocksResource.loading}
                                        onClick={() => {
                                          const unit = units.find(
                                            (candidate) => candidate.apiId === block.unitId,
                                          );
                                          if (unit) selectUnit(unit);
                                          setBlockIssue('');
                                          setBlockNotice('');
                                          setEditingBlock(block);
                                          setBlockType(block.type);
                                          setFrom(toLocalDateTimeInput(block.from));
                                          setUntil(toLocalDateTimeInput(block.until));
                                          setReason(block.reason);
                                          setEffort(String(block.estimatedEffortMinutes ?? 60));
                                          setBlockCost(
                                            block.costVnd === undefined
                                              ? ''
                                              : String(block.costVnd),
                                          );
                                          setCapacityWindowId(block.capacityWindowId ?? '');
                                        }}
                                      >
                                        Chỉnh lịch
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="quiet"
                                        className="button-quiet-danger"
                                        disabled={busy || blocksResource.loading}
                                        onClick={() => {
                                          setScheduleIssue('');
                                          setScheduleNotice('');
                                          setCancelTarget(block);
                                          setCancelReason('');
                                        }}
                                      >
                                        Hủy lịch
                                      </Button>
                                    </div>
                                  )}
                                  {canManage && block.status === 'IN_PROGRESS' && (
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      loading={busy}
                                      disabled={blocksResource.loading}
                                      onClick={() => void updateBlock(block, 'complete')}
                                    >
                                      Hoàn tất
                                    </Button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : !blocksResource.error ? (
                      <p className="muted">Chi nhánh chưa có lịch xử lý.</p>
                    ) : null}
                  </Panel>
                </details>
              </div>
            </div>
            {selected && (
              <DetailDialog
                title={`Chi tiết bộ ${selected.barcode}`}
                closeLabel={`Đóng chi tiết bộ ${selected.barcode}`}
                onClose={closeUnitDetail}
              >
                <div
                  className="inventory-unit-detail"
                  role="region"
                  aria-label={`Chi tiết bộ ${selected.barcode}`}
                  key={selected.barcode}
                >
                  <>
                    <UnitDetailPanel unit={selected} />
                    {blockNotice && (
                      <Feedback tone="success" title="Đã lưu lịch xử lý">
                        {blockNotice}
                      </Feedback>
                    )}
                    {canManage && (
                      <Panel title="Cập nhật tình trạng bộ">
                        {realApiMode && selected.apiId ? (
                          selected.status === 'INBOUND' ? (
                            <div className="stack-form">
                              <p className="muted">
                                Kiểm tra tình trạng trước khi đưa bộ vào sử dụng.
                              </p>
                              <SelectField
                                label="Tình trạng kiểm tra"
                                value={inspectionGrade}
                                onChange={(event) =>
                                  setInspectionGrade(event.target.value as typeof inspectionGrade)
                                }
                              >
                                <option value="NEW">Mới</option>
                                <option value="GOOD">Tốt</option>
                                <option value="FAIR">Cần theo dõi</option>
                                <option value="POOR">Kém</option>
                                <option value="DAMAGED">Hư hỏng</option>
                              </SelectField>
                              <TextAreaField
                                label="Ghi chú kiểm tra"
                                value={operationNotes}
                                onChange={(event) => setOperationNotes(event.target.value)}
                              />
                              <div className="feature-actions">
                                <Button
                                  loading={busy}
                                  onClick={() =>
                                    void updateUnit(
                                      () =>
                                        inspectInventoryUnit(selected.apiId!, {
                                          conditionGrade: inspectionGrade,
                                          nextStatus: 'READY',
                                          notes: operationNotes.trim() || undefined,
                                        }),
                                      'Đã kiểm tra và đưa bộ vào trạng thái sẵn sàng.',
                                    )
                                  }
                                >
                                  Đạt · sẵn sàng
                                </Button>
                                <Button
                                  variant="secondary"
                                  loading={busy}
                                  onClick={() =>
                                    void updateUnit(
                                      () =>
                                        inspectInventoryUnit(selected.apiId!, {
                                          conditionGrade: inspectionGrade,
                                          nextStatus: 'REPAIR',
                                          notes: operationNotes.trim() || undefined,
                                        }),
                                      'Đã ghi nhận kiểm tra; bộ cần sửa chữa.',
                                    )
                                  }
                                >
                                  Cần sửa
                                </Button>
                              </div>
                            </div>
                          ) : selected.status === 'READY' ||
                            selected.status === 'CLEANING' ||
                            selected.status === 'REPAIR' ? (
                            <div className="stack-form">
                              <SelectField
                                label="Chuyển trạng thái"
                                value={effectiveUnitTarget}
                                onChange={(event) =>
                                  setUnitTargetStatus(event.target.value as typeof unitTargetStatus)
                                }
                              >
                                <option value="">Chọn trạng thái mới</option>
                                {(selected.status === 'READY'
                                  ? ['CLEANING', 'REPAIR']
                                  : selected.status === 'CLEANING'
                                    ? ['READY', 'REPAIR']
                                    : ['READY']
                                ).map((status) => (
                                  <option key={status} value={status}>
                                    {unitStatusLabels[status as Unit['status']]}
                                  </option>
                                ))}
                              </SelectField>
                              <TextAreaField
                                label="Ghi chú"
                                value={operationNotes}
                                onChange={(event) => setOperationNotes(event.target.value)}
                              />
                              <Button
                                loading={busy}
                                disabled={busy || !effectiveUnitTarget}
                                onClick={() =>
                                  effectiveUnitTarget &&
                                  void updateUnit(
                                    () =>
                                      changeInventoryUnitStatus(selected.apiId!, {
                                        targetStatus: effectiveUnitTarget,
                                        notes: operationNotes.trim() || undefined,
                                      }),
                                    `Đã chuyển bộ sang ${unitStatusLabels[effectiveUnitTarget]}.`,
                                  )
                                }
                              >
                                Cập nhật trạng thái
                              </Button>
                            </div>
                          ) : (
                            <p className="muted">
                              Bộ đang điều chuyển hoặc đã ngừng sử dụng nên không thể đổi trạng thái
                              tại đây.
                            </p>
                          )
                        ) : (
                          <p className="muted">
                            Thao tác vòng đời bộ cần kết nối API và quyền quản lý kho.
                          </p>
                        )}
                        {realApiMode &&
                          selected.apiId &&
                          selected.status !== 'RETIRED' &&
                          selected.status !== 'IN_TRANSFER' && (
                            <Button
                              type="button"
                              variant="quiet"
                              disabled={busy}
                              onClick={() => {
                                setRetirementNotes('');
                                setRetirementOpen(true);
                              }}
                            >
                              Ngừng sử dụng bộ
                            </Button>
                          )}
                        {issue && (
                          <Feedback tone="danger" title="Thao tác chưa hoàn tất">
                            {issue}
                          </Feedback>
                        )}
                        {notice && (
                          <Feedback tone="success" title="Đã cập nhật">
                            {notice}
                          </Feedback>
                        )}
                      </Panel>
                    )}
                    {canManage && !showBlockForm && !editingBlock && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditingBlock(undefined);
                          setBlockIssue('');
                          setBlockNotice('');
                          setShowBlockForm(true);
                        }}
                      >
                        Tạo lịch xử lý cho bộ
                      </Button>
                    )}
                    {canManage && (showBlockForm || !!editingBlock) && (
                      <Panel
                        title={editingBlock ? 'Chỉnh lịch xử lý' : 'Tạo lịch xử lý cho bộ'}
                        action={
                          <Button
                            type="button"
                            variant="quiet"
                            onClick={() => {
                              setEditingBlock(undefined);
                              setShowBlockForm(false);
                              setBlockIssue('');
                            }}
                          >
                            Đóng
                          </Button>
                        }
                      >
                        <p className="field-hint">
                          Lịch xử lý làm bộ không khả dụng trong khoảng đã chọn.
                        </p>
                        <SelectField
                          label="Loại lịch xử lý"
                          value={blockType}
                          onChange={(e) => setBlockType(e.target.value as UnitBlock['type'])}
                        >
                          <option value="CLEANING">Vệ sinh</option>
                          <option value="REPAIR">Sửa chữa</option>
                          <option value="INSPECTION">Kiểm tra</option>
                          <option value="ALTERATION">Chỉnh sửa</option>
                          <option value="INTERNAL_USE">Sử dụng nội bộ</option>
                          <option value="MANUAL">Chặn lịch thủ công</option>
                          <option value="OTHER">Khác</option>
                        </SelectField>
                        <div className="feature-filters">
                          <DateTimeField label="Từ" value={from} onChange={setFrom} />
                          <DateTimeField label="Đến" value={until} onChange={setUntil} />
                        </div>
                        <div className="feature-filters">
                          <Field
                            label="Thời lượng dự kiến (phút)"
                            type="number"
                            min="1"
                            max="10080"
                            value={effort}
                            onChange={(event) => setEffort(event.target.value)}
                          />
                          <Field
                            label="Chi phí dự kiến (đ)"
                            type="number"
                            min="0"
                            step="1000"
                            value={blockCost}
                            onChange={(event) => setBlockCost(event.target.value)}
                          />
                        </div>
                        {realApiMode && (capacityResource.data?.length ?? 0) > 0 && (
                          <SelectField
                            label="Ca xử lý (nếu có)"
                            value={capacityWindowId}
                            onChange={(event) => setCapacityWindowId(event.target.value)}
                          >
                            <option value="">Không gắn ca</option>
                            {capacityResource.data?.map((window) => (
                              <option key={window.id} value={window.id}>
                                {formatVietnamDateTime(window.startsAt)} · {window.availableMinutes}{' '}
                                phút
                              </option>
                            ))}
                          </SelectField>
                        )}
                        <TextAreaField
                          label="Lý do"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                        <Button
                          loading={busy}
                          disabled={!canManage || (realApiMode && !selected.apiId)}
                          onClick={() => void addBlock()}
                        >
                          {editingBlock
                            ? 'Lưu lịch xử lý'
                            : realApiMode
                              ? 'Tạo lịch xử lý'
                              : 'Tạo block fixture'}
                        </Button>
                        <InlineIssue
                          text={blockIssue}
                          conflict={scenario === 'conflict' || scenario === 'version'}
                        />
                      </Panel>
                    )}
                  </>
                </div>
              </DetailDialog>
            )}
            <details className="inventory-secondary-section inventory-capacity-section">
              <summary>
                Năng lực xử lý · {branch}
                {capacityResource.error ? ' · Lỗi tải' : ''}
              </summary>
              <Panel title={`Năng lực xử lý · ${branch}`}>
                <InlineIssue
                  text={capacityIssue}
                  conflict={scenario === 'conflict' || scenario === 'version'}
                />
                {capacityNotice && (
                  <Feedback tone="success" title="Đã lưu ca xử lý">
                    {capacityNotice}
                  </Feedback>
                )}
                {capacityResource.error && (
                  <Feedback tone="danger" title="Không tải được ca xử lý">
                    {String(capacityResource.error)}{' '}
                    <button type="button" className="text-button" onClick={capacityResource.retry}>
                      Thử lại
                    </button>
                  </Feedback>
                )}
                {capacityResource.loading ? (
                  <Skeleton label="Đang tải ca xử lý…" />
                ) : (
                  <div className="feature-card-list">
                    {(capacityResource.data ?? []).map((window: CapacityWindowRecord) => (
                      <div className="feature-list-row" key={window.id}>
                        <strong>
                          {formatVietnamDateTime(window.startsAt)} –{' '}
                          {formatVietnamDateTime(window.endsAt)}
                        </strong>
                        <span>{window.availableMinutes} phút làm việc</span>
                        {window.notes && <small>{window.notes}</small>}
                        {canManage && (
                          <div className="catalog-media-card__actions">
                            <Button
                              type="button"
                              variant="quiet"
                              disabled={busy}
                              onClick={() => {
                                setEditingWindow(window);
                                setWindowStart(toLocalDateTimeInput(window.startsAt));
                                setWindowEnd(toLocalDateTimeInput(window.endsAt));
                                setWindowMinutes(String(window.availableMinutes));
                                setWindowNotes(window.notes ?? '');
                              }}
                            >
                              Điều chỉnh
                            </Button>
                            <Button
                              type="button"
                              variant="quiet"
                              disabled={busy}
                              onClick={() => setDeleteWindowTarget(window)}
                            >
                              Xóa ca
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                    {!capacityResource.data?.length && (
                      <p className="muted">Chưa khai báo ca xử lý nào.</p>
                    )}
                  </div>
                )}
                {canManage && realApiMode && (
                  <form className="stack-form" onSubmit={(event) => void addCapacityWindow(event)}>
                    <h3>{editingWindow ? 'Điều chỉnh ca xử lý' : 'Thêm ca xử lý'}</h3>
                    <div className="feature-filters">
                      <DateTimeField
                        label="Bắt đầu"
                        value={windowStart}
                        onChange={setWindowStart}
                      />
                      <DateTimeField label="Kết thúc" value={windowEnd} onChange={setWindowEnd} />
                      <Field
                        label="Phút có thể xử lý"
                        type="number"
                        min="1"
                        max="100800"
                        value={windowMinutes}
                        onChange={(event) => setWindowMinutes(event.target.value)}
                      />
                    </div>
                    <Field
                      label="Ghi chú"
                      value={windowNotes}
                      onChange={(event) => setWindowNotes(event.target.value)}
                    />
                    <div className="feature-actions">
                      <Button type="submit" loading={busy}>
                        {editingWindow ? 'Cập nhật ca' : 'Lưu ca xử lý'}
                      </Button>
                      {editingWindow && (
                        <Button
                          type="button"
                          variant="quiet"
                          disabled={busy}
                          onClick={() => setEditingWindow(undefined)}
                        >
                          Hủy chỉnh sửa
                        </Button>
                      )}
                    </div>
                  </form>
                )}
              </Panel>
            </details>
            {retirementOpen && selected && (
              <ConfirmDialog
                title="Ngừng sử dụng bộ này?"
                confirmText="Ngừng sử dụng"
                danger
                loading={busy}
                confirmDisabled={!retirementNotes.trim()}
                onClose={() => setRetirementOpen(false)}
                onConfirm={() =>
                  void updateUnit(async () => {
                    const updated = await retireInventoryUnit(
                      selected.apiId!,
                      retirementNotes.trim(),
                    );
                    setRetirementOpen(false);
                    return updated;
                  }, 'Bộ đã được ngừng sử dụng.')
                }
              >
                <p>
                  Bộ sẽ không còn được đưa vào lịch thuê. Chỉ thực hiện khi đã xác nhận không có
                  đơn, điều chuyển hoặc lịch xử lý đang mở.
                </p>
                <TextAreaField
                  label="Lý do bắt buộc"
                  required
                  value={retirementNotes}
                  onChange={(event) => setRetirementNotes(event.target.value)}
                />
              </ConfirmDialog>
            )}
            {deleteWindowTarget && (
              <ConfirmDialog
                title="Xóa ca xử lý?"
                confirmText="Xóa ca"
                danger
                loading={busy}
                onClose={() => setDeleteWindowTarget(undefined)}
                onConfirm={() => void confirmDeleteCapacityWindow()}
              >
                <p>
                  Thao tác này gỡ ca này khỏi lịch chi nhánh. Lịch xử lý đang gắn với ca vẫn được
                  giữ lại nhưng sẽ không còn liên kết.
                </p>
                <p>
                  <strong>
                    {formatVietnamDateTime(deleteWindowTarget.startsAt)} –{' '}
                    {formatVietnamDateTime(deleteWindowTarget.endsAt)}
                  </strong>
                </p>
              </ConfirmDialog>
            )}
            {cancelTarget && (
              <ConfirmDialog
                title="Hủy lịch xử lý?"
                confirmText="Hủy lịch"
                danger
                loading={busy}
                confirmDisabled={!cancelReason.trim()}
                onClose={() => setCancelTarget(undefined)}
                onConfirm={() => void confirmCancelBlock()}
              >
                <p>Lịch sẽ chuyển sang trạng thái đã hủy và vẫn còn trong lịch sử bộ.</p>
                <TextAreaField
                  label="Lý do hủy"
                  required
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                />
              </ConfirmDialog>
            )}
          </div>
        );
      }}
    </StateGate>
  );
}

export function TransfersPage({
  scenario,
  branch,
  branchId,
  canManageBranch,
}: {
  scenario: DemoScenario;
  branch: string;
  branchId?: string;
  canManageBranch: (branchId?: string) => boolean;
}) {
  const canCreate = canManageBranch(branchId);
  const loadTransfers = useCallback(
    (currentScenario: DemoScenario) => studioAdapter.transfers(currentScenario, branch),
    [branch],
  );
  const realApiMode = apiEnabled && hasAccessToken();
  const {
    options: branchOptions,
    ready: branchesReady,
    error: branchesError,
    retry: retryBranches,
  } = useBranchOptions();
  const { loading, error, data, retry } = useFixtureResource(scenario, loadTransfers, branch);
  const [selected, setSelected] = useState('DC-001');
  const [transferFilter, setTransferFilter] = useState<'open' | 'all' | TransferStatus>('open');
  const [from, setFrom] = useState(branch);
  const [to, setTo] = useState(
    realApiMode ? '' : branch === 'Chi nhánh Quận 1' ? 'Chi nhánh Thủ Đức' : 'Chi nhánh Quận 1',
  );
  const [unitCodeEntry, setUnitCodeEntry] = useState(() => ({
    apiMode: realApiMode,
    value: realApiMode ? '' : 'BC-012',
  }));
  const unitCode =
    unitCodeEntry.apiMode === realApiMode ? unitCodeEntry.value : realApiMode ? '' : 'BC-012';
  const setUnitCode = (value: string) => setUnitCodeEntry({ apiMode: realApiMode, value });
  const [note, setNote] = useState('');
  const [transferErrors, setTransferErrors] = useState<{ barcode?: string; note?: string }>({});
  const [checks, setChecks] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCreateTransfer, setShowCreateTransfer] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const sourceBranch = realApiMode ? branch : from;
  const destinationOptions = branchOptions.filter((name) => name !== sourceBranch);
  const destinationBranch = realApiMode
    ? destinationOptions.includes(to)
      ? to
      : (destinationOptions[0] ?? '')
    : to;
  const save = async (value: Transfer) => {
    setBusy(true);
    setIssue('');
    setNotice('');
    try {
      const result = await studioAdapter.saveTransfer(value, scenario);
      setSelected(result.code);
      setDetailOpen(true);
      setNote('');
      setShowCreateTransfer(false);
      setNotice(`Đã tạo ${result.code}; chờ duyệt trước khi xuất bộ.`);
      retry();
    } catch (e) {
      setIssue(e instanceof Error ? e.message : 'Không lưu được phiếu.');
    } finally {
      setBusy(false);
    }
  };
  const advance = async (transfer: Transfer, next: TransferStatus) => {
    setBusy(true);
    setIssue('');
    setNotice('');
    try {
      const result = await studioAdapter.advanceTransfer(
        transfer.code,
        next,
        Object.entries(checks).map(([barcode, grade]) => ({ barcode, in: grade })),
        reason,
        scenario,
        transfer,
      );
      setNotice(
        next === 'RECEIVED'
          ? `Đã nhận ${result.units.filter((item) => item.received).length}/${result.units.length} bộ. ${result.status === 'RECEIVED' ? 'Phiếu đã nhận đủ.' : 'Các bộ còn lại vẫn đang vận chuyển.'}`
          : `Phiếu ${transfer.code} đã chuyển sang ${transferStatus[next]}.`,
      );
      setChecks({});
      retry();
    } catch (e) {
      setIssue(e instanceof Error ? e.message : 'Không đổi được trạng thái.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <StateGate
      loading={loading}
      error={error}
      data={data}
      retry={retry}
      emptyTitle="Chưa có phiếu điều chuyển"
      allowEmpty
    >
      {(transfers) => {
        const current = transfers.find((t) => t.code === selected) ?? transfers[0];
        const canManageSource = current && canManageBranch(current.fromBranchId);
        const canManageDestination = current && canManageBranch(current.toBranchId);
        const canApproveOrReject = canManageDestination && current.status === 'REQUESTED';
        const canShip = canManageSource && current.status === 'APPROVED';
        const canReceive = canManageDestination && current.status === 'IN_TRANSIT';
        const canCancel =
          canManageSource && (current.status === 'REQUESTED' || current.status === 'APPROVED');
        return (
          <div className="page">
            <PageHeading
              eyebrow="KHO / ĐIỀU CHUYỂN"
              title="Điều chuyển chi nhánh"
              action={
                canCreate ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (showCreateTransfer) {
                        setShowCreateTransfer(false);
                        return;
                      }
                      setDetailOpen(false);
                      setIssue('');
                      setShowCreateTransfer(true);
                    }}
                  >
                    {showCreateTransfer ? 'Đóng biểu mẫu' : '+ Tạo phiếu'}
                  </Button>
                ) : undefined
              }
            />
            <div className="admin-table-workspace transfer-admin-workspace">
              {canCreate && showCreateTransfer && (
                <DetailDialog
                  title="Tạo phiếu điều chuyển"
                  onClose={() => setShowCreateTransfer(false)}
                >
                  <Panel title="Tạo yêu cầu">
                    <div className="feature-filters">
                      {realApiMode ? (
                        <div className="field">
                          <span>Chi nhánh xuất</span>
                          <strong>{sourceBranch}</strong>
                        </div>
                      ) : (
                        <BranchSelector
                          label="Chi nhánh xuất"
                          value={from}
                          options={branchOptions}
                          onChange={(value) => {
                            setFrom(value);
                            setTo(branchOptions.find((name) => name !== value) ?? '');
                          }}
                        />
                      )}
                      <BranchSelector
                        label="Chi nhánh nhận"
                        value={destinationBranch}
                        options={destinationOptions}
                        disabled={
                          realApiMode &&
                          (!branchesReady || branchesError || destinationOptions.length === 0)
                        }
                        onChange={setTo}
                      />
                    </div>
                    <TextAreaField
                      label="Barcode bộ sẵn sàng"
                      rows={3}
                      hint="Quét hoặc nhập mỗi barcode một dòng."
                      value={unitCode}
                      error={transferErrors.barcode}
                      onChange={(e) => {
                        setUnitCode(e.target.value.toUpperCase());
                        setIssue('');
                        setTransferErrors((current) => ({ ...current, barcode: undefined }));
                      }}
                    />
                    <TextAreaField
                      label="Lý do điều chuyển"
                      value={note}
                      error={transferErrors.note}
                      onChange={(e) => {
                        setNote(e.target.value);
                        setTransferErrors((current) => ({ ...current, note: undefined }));
                      }}
                    />
                    {realApiMode && branchesError && (
                      <Feedback tone="danger" title="Chưa tải được danh sách chi nhánh">
                        Không thể chọn nơi nhận.{' '}
                        <button type="button" className="text-button" onClick={retryBranches}>
                          Thử lại
                        </button>
                      </Feedback>
                    )}
                    <Button
                      disabled={
                        busy ||
                        (realApiMode && (!branchesReady || branchesError || !destinationBranch))
                      }
                      onClick={() => {
                        const barcodes = unitCode
                          .split('\n')
                          .map((code) => code.trim())
                          .filter(Boolean);
                        const barcodeError = !barcodes.length
                          ? 'Nhập barcode bộ cần điều chuyển.'
                          : new Set(barcodes).size !== barcodes.length
                            ? 'Mỗi barcode chỉ được xuất hiện một lần.'
                            : barcodes.length > 100
                              ? 'Mỗi phiếu điều chuyển tối đa 100 bộ.'
                              : undefined;
                        const noteError = note.trim() ? undefined : 'Nhập lý do điều chuyển.';
                        setTransferErrors({ barcode: barcodeError, note: noteError });
                        if (barcodeError || noteError) return;
                        if (sourceBranch === destinationBranch || !destinationBranch) {
                          setIssue('Chọn hai chi nhánh khác nhau.');
                          return;
                        }
                        void save({
                          code: `DC-DEMO-${transfers.length + 1}`,
                          from: sourceBranch,
                          to: destinationBranch,
                          status: 'REQUESTED',
                          units: barcodes.map((barcode) => ({ barcode })),
                          note,
                          version: 1,
                          history: newTransferHistory(),
                        });
                      }}
                    >
                      Tạo phiếu yêu cầu
                    </Button>
                    <InlineIssue
                      text={issue}
                      conflict={scenario === 'conflict' || scenario === 'version'}
                    />
                  </Panel>
                </DetailDialog>
              )}
              <Panel title="Phiếu điều chuyển">
                <label className="admin-model-search">
                  Lọc theo trạng thái
                  <select
                    value={transferFilter}
                    onChange={(event) =>
                      setTransferFilter(event.target.value as typeof transferFilter)
                    }
                  >
                    <option value="open">Đang cần xử lý</option>
                    <option value="all">Tất cả</option>
                    {Object.entries(transferStatus).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {transfers.length === 0 ? (
                  <EmptyState title="Chưa có phiếu điều chuyển">
                    Tạo phiếu đầu tiên để theo dõi quá trình chuyển bộ.
                  </EmptyState>
                ) : (
                  <div
                    className="responsive-table catalog-admin-table transfer-admin-table"
                    role="region"
                    aria-label="Bảng phiếu điều chuyển"
                    tabIndex={0}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Mã phiếu</th>
                          <th scope="col">Chi nhánh xuất</th>
                          <th scope="col">Chi nhánh nhận</th>
                          <th scope="col">Bộ</th>
                          <th scope="col">Lý do</th>
                          <th scope="col">Trạng thái</th>
                          <th scope="col">Chi tiết</th>
                        </tr>
                      </thead>
                      <tbody>
                        {transfers
                          .filter((transfer) =>
                            transferFilter === 'all'
                              ? true
                              : transferFilter === 'open'
                                ? Boolean(transferNextStep[transfer.status])
                                : transfer.status === transferFilter,
                          )
                          .map((transfer) => (
                            <tr
                              key={transfer.code}
                              className={
                                detailOpen && current?.code === transfer.code ? 'selected' : ''
                              }
                            >
                              <td data-label="Mã phiếu">
                                <strong>{transfer.code}</strong>
                              </td>
                              <td data-label="Chi nhánh xuất">{transfer.from}</td>
                              <td data-label="Chi nhánh nhận">{transfer.to}</td>
                              <td data-label="Bộ">
                                {transfer.units.length} bộ ·{' '}
                                {transfer.units.map((unit) => unit.barcode).join(', ')}
                              </td>
                              <td data-label="Lý do">{transfer.note || '—'}</td>
                              <td data-label="Trạng thái">
                                <StatusLabel
                                  text={transferStatus[transfer.status]}
                                  tone={
                                    transfer.status === 'RECEIVED'
                                      ? 'success'
                                      : transfer.status === 'REJECTED' ||
                                          transfer.status === 'CANCELLED'
                                        ? 'danger'
                                        : 'warning'
                                  }
                                />
                                {transferNextStep[transfer.status] && (
                                  <small className="transfer-next-step">
                                    {transferNextStep[transfer.status]}
                                  </small>
                                )}
                              </td>
                              <td data-label="Chi tiết">
                                <Button
                                  type="button"
                                  variant="quiet"
                                  disabled={busy}
                                  aria-pressed={detailOpen && current?.code === transfer.code}
                                  aria-label={`Chi tiết phiếu ${transfer.code}`}
                                  onClick={() => {
                                    if (detailOpen && selected === transfer.code) return;
                                    setSelected(transfer.code);
                                    setChecks({});
                                    setReason('');
                                    setIssue('');
                                    setNotice('');
                                    setDetailOpen(true);
                                  }}
                                >
                                  Chi tiết
                                </Button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
              {detailOpen && current && (
                <DetailDialog
                  title={`Phiếu điều chuyển ${current.code}`}
                  onClose={() => setDetailOpen(false)}
                >
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Chi tiết phiếu điều chuyển"
                    key={current.code}
                  >
                    <div className="transfer-detail">
                      <StatusLabel
                        text={transferStatus[current.status]}
                        tone={
                          current.status === 'RECEIVED'
                            ? 'success'
                            : current.status === 'REJECTED' || current.status === 'CANCELLED'
                              ? 'danger'
                              : 'warning'
                        }
                      />
                      <KeyFacts
                        rows={[
                          { label: 'Từ', value: current.from },
                          { label: 'Đến', value: current.to },
                          {
                            label: 'Đã nhận',
                            value: `${current.units.filter((item) => item.received).length}/${current.units.length} bộ`,
                          },
                          { label: 'Ghi chú', value: current.note },
                          { label: 'Phiên bản', value: current.version },
                        ]}
                      />
                      <h3>Kiểm từng bộ</h3>
                      {current.units.map((u) => (
                        <div className="transfer-check-row" key={u.barcode}>
                          <strong>{u.barcode}</strong>
                          <span>
                            Tình trạng xuất:{' '}
                            {u.out ? (conditionLabels[u.out] ?? u.out) : 'Chưa xuất'} · Nhận:{' '}
                            {u.received ?? 'Chưa nhận'}
                          </span>
                          {canReceive && !u.received ? (
                            <SelectField
                              label={`Tình trạng nhận ${u.barcode}`}
                              value={checks[u.barcode] ?? ''}
                              onChange={(e) =>
                                setChecks({ ...checks, [u.barcode]: e.target.value })
                              }
                            >
                              <option value="">Chưa kiểm</option>
                              <option value="GOOD">Tốt</option>
                              <option value="FAIR">Cần theo dõi</option>
                              <option value="DAMAGED">Hư hỏng</option>
                            </SelectField>
                          ) : (
                            <small>
                              Tình trạng nhận: {u.in ? (conditionLabels[u.in] ?? u.in) : '—'}
                            </small>
                          )}
                        </div>
                      ))}
                      {(canApproveOrReject || canShip || canReceive) && (
                        <div className="feature-actions">
                          {canApproveOrReject && (
                            <Button
                              disabled={busy}
                              onClick={() => void advance(current, 'APPROVED')}
                            >
                              Duyệt điều chuyển
                            </Button>
                          )}
                          {canShip && (
                            <Button
                              disabled={busy}
                              onClick={() => void advance(current, 'IN_TRANSIT')}
                            >
                              Kiểm và xuất bộ
                            </Button>
                          )}
                          {canReceive && (
                            <Button
                              disabled={
                                busy || !current.units.some((u) => !u.received && checks[u.barcode])
                              }
                              onClick={() => void advance(current, 'RECEIVED')}
                            >
                              Xác nhận nhận{' '}
                              {current.units.filter((u) => !u.received && checks[u.barcode]).length}{' '}
                              bộ
                            </Button>
                          )}
                          {canReceive &&
                            !current.units.some((u) => !u.received && checks[u.barcode]) && (
                              <small className="field-hint">
                                Chọn tình trạng nhận cho ít nhất một bộ ở trên để xác nhận.
                              </small>
                            )}
                        </div>
                      )}
                      {(canApproveOrReject || canCancel) && (
                        <div className="destructive-area">
                          <TextAreaField
                            label={
                              canApproveOrReject && canCancel
                                ? 'Lý do từ chối hoặc hủy'
                                : canApproveOrReject
                                  ? 'Lý do từ chối'
                                  : 'Lý do hủy'
                            }
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                          />
                          <div className="feature-actions">
                            {canApproveOrReject && (
                              <Button
                                variant="danger"
                                disabled={!reason.trim() || busy}
                                onClick={() => void advance(current, 'REJECTED')}
                              >
                                Từ chối
                              </Button>
                            )}
                            {canCancel && (
                              <Button
                                variant="quiet"
                                disabled={!reason.trim() || busy}
                                onClick={() => void advance(current, 'CANCELLED')}
                              >
                                {current.status === 'APPROVED' ? 'Hủy trước khi xuất' : 'Hủy phiếu'}
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                      <h3>Lịch sử</h3>
                      <Timeline items={current.history} />
                    </div>
                    <InlineIssue
                      text={issue}
                      conflict={scenario === 'conflict' || scenario === 'version'}
                    />
                    {notice && (
                      <Feedback tone="success" title="Đã cập nhật phiếu">
                        {notice}
                      </Feedback>
                    )}
                    {scenario === 'unitBlocked' && (
                      <Feedback tone="warning" title="Bộ đang có lịch xử lý">
                        Bộ đang vệ sinh hoặc sửa chữa không được xuất.
                      </Feedback>
                    )}
                  </div>
                </DetailDialog>
              )}
            </div>
          </div>
        );
      }}
    </StateGate>
  );
}
