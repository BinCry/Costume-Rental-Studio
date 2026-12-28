import { useState, type ReactNode } from 'react';
import { apiEnabled, hasAccessToken } from '../api/client';
import { Button, EmptyState, Feedback, Field, SelectField, StatusLabel, Skeleton } from './ui';
import { money } from './support';
import type { DemoScenario, Tone } from '../fixtures/types';
import type { Permission, Unit } from '../fixtures/studio';
import { studioAdapter } from '../fixtures/studio';
import {
  blockOverdueLabel,
  blockStatusLabels,
  blockTypeLabels,
  labelCase,
  conditionLabels,
  unitStatusLabels,
} from './statusLabels';
import { formatVietnamDateTime } from '../utils/date-format';
import { unitAvailabilityText } from '../utils/unit-schedule';

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="feature-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="feature-heading-action">{action}</div>}
    </div>
  );
}
export function Panel({
  title,
  children,
  action,
  className = '',
  id,
  scrollRegionLabel,
}: {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  id?: string;
  scrollRegionLabel?: string;
}) {
  return (
    <section
      id={id}
      className={`feature-panel ${className}`}
      role={scrollRegionLabel ? 'region' : undefined}
      aria-label={scrollRegionLabel}
      tabIndex={scrollRegionLabel ? 0 : undefined}
    >
      {title && (
        <div className="feature-panel-head">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function KeyFacts({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="key-facts">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Timeline({ items }: { items: string[] }) {
  return items.length ? (
    <ol className="feature-timeline">
      {items.map((item, index) => (
        <li key={`${index}-${item}`}>{item}</li>
      ))}
    </ol>
  ) : (
    <p className="muted">Chưa có hoạt động nào.</p>
  );
}
export function StateGate<T>({
  loading,
  error,
  data,
  retry,
  children,
  emptyTitle = 'Chưa có dữ liệu',
  allowEmpty = false,
}: {
  loading: boolean;
  error?: string;
  data?: T[];
  retry: () => void;
  children: (data: T[]) => ReactNode;
  emptyTitle?: string;
  allowEmpty?: boolean;
}) {
  const apiMode = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  if (loading)
    return (
      <div className="page">
        <Skeleton label="Đang tải dữ liệu…" size="row" />
      </div>
    );
  if (error)
    return (
      <div className="page">
        <Feedback
          tone="danger"
          title="Không tải được dữ liệu"
          action={
            <Button variant="secondary" onClick={retry}>
              Thử lại
            </Button>
          }
        >
          {error}
        </Feedback>
      </div>
    );
  if (!data?.length && !allowEmpty)
    return (
      <div className="page">
        <EmptyState title={emptyTitle}>
          {apiMode
            ? 'Không có dữ liệu phù hợp. Thử điều chỉnh bộ lọc hoặc tải lại danh sách.'
            : 'Thử điều chỉnh bộ lọc hoặc chọn tình huống khác trong công cụ kiểm tra.'}
        </EmptyState>
      </div>
    );
  return <>{children(data ?? [])}</>;
}
export function InlineIssue({ text, conflict = false }: { text: string; conflict?: boolean }) {
  return text ? (
    <Feedback
      tone={conflict ? 'warning' : 'danger'}
      title={conflict ? 'Dữ liệu đã thay đổi' : 'Chưa thể hoàn tất'}
    >
      {text}
    </Feedback>
  ) : null;
}
export function FilterBar({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`feature-filters ${className}`}>{children}</div>;
}
export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  hideLabel = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Shows the label as the placeholder and keeps it for screen readers only. */
  hideLabel?: boolean;
}) {
  return (
    <Field
      label={label}
      className={hideLabel ? 'field--label-hidden' : ''}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder ?? (hideLabel ? label : undefined)}
    />
  );
}
export function BranchSelector({
  value,
  onChange,
  all = false,
  label = 'Chi nhánh',
  options,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  all?: boolean;
  label?: string;
  options?: string[];
  disabled?: boolean;
}) {
  const branchOptions = options ?? ['Chi nhánh Quận 1', 'Chi nhánh Thủ Đức'];
  return (
    <SelectField
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
    >
      {options !== undefined && branchOptions.length === 0 && (
        <option value="">{disabled ? 'Đang tải chi nhánh…' : 'Chưa có chi nhánh khả dụng'}</option>
      )}
      {all && <option value="">Tất cả chi nhánh</option>}
      {branchOptions.map((branch) => (
        <option key={branch}>{branch}</option>
      ))}
    </SelectField>
  );
}
export { DateTimeField } from './ui';
export function MoneySummary({
  rental,
  discount = 0,
  promotionCode,
  deposit,
  extra = 0,
  extraLabel = 'Phụ phí',
  extraStatus,
  extraNote,
  note,
  title = 'Chi tiết tiền',
  showTotal = false,
}: {
  /** Rental after the discount. */
  rental: number;
  discount?: number;
  promotionCode?: string;
  deposit: number;
  extra?: number;
  extraLabel?: string;
  extraStatus?: string;
  extraNote?: string;
  note?: string;
  title?: string;
  /** Only while the whole amount is still to be collected at pickup. */
  showTotal?: boolean;
}) {
  return (
    <Panel title={title}>
      <KeyFacts
        rows={[
          { label: 'Tiền thuê', value: money(rental + discount) },
          ...(discount > 0
            ? [
                {
                  label: promotionCode ? `Ưu đãi ${promotionCode}` : 'Ưu đãi',
                  value: `−${money(discount)}`,
                },
              ]
            : []),
          ...(deposit > 0
            ? [
                {
                  label: showTotal ? 'Tiền cọc (hoàn sau khi trả đồ)' : 'Tiền cọc',
                  value: money(deposit),
                },
              ]
            : []),
          ...(extra > 0
            ? [
                {
                  label: extraLabel,
                  value: extraStatus ? `${money(extra)} · ${extraStatus}` : money(extra),
                },
              ]
            : []),
          ...(showTotal ? [{ label: 'Tổng cộng', value: money(rental + deposit + extra) }] : []),
        ]}
      />
      {extra > 0 && extraNote && <p className="money-note">{extraNote}</p>}
      {note && <p className="money-note">{note}</p>}
    </Panel>
  );
}
export function StatusText({ text, tone = 'neutral' }: { text: string; tone?: Tone }) {
  return <StatusLabel text={text} tone={tone} />;
}
export function BarcodeLookup({
  branch,
  scenario,
  onFound,
  onError,
  autoFocus = false,
}: {
  branch: string;
  scenario: DemoScenario;
  onFound: (unit: Unit) => void;
  onError?: () => void;
  autoFocus?: boolean;
}) {
  const [code, setCode] = useState('');
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const lookup = async () => {
    setBusy(true);
    setIssue('');
    try {
      onFound(await studioAdapter.barcode(code, branch, scenario));
    } catch (error) {
      onError?.();
      setIssue(error instanceof Error ? error.message : 'Không tìm thấy mã.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <form
        className="barcode-form"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup();
        }}
      >
        <Field
          label="Quét hoặc nhập barcode"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="Quét mã trên nhãn hoặc nhập barcode"
          autoComplete="off"
          autoFocus={autoFocus}
        />
        <Button loading={busy} type="submit">
          Tra mã
        </Button>
      </form>
      <InlineIssue
        text={issue}
        conflict={scenario === 'unitBlocked' || scenario === 'barcodeOtherBranch'}
      />
    </div>
  );
}
export function UnitDetailPanel({ unit, action }: { unit: Unit; action?: ReactNode }) {
  return (
    <Panel title={`${unit.barcode} · ${unit.model}`} action={action}>
      <KeyFacts
        rows={[
          { label: 'Biến thể', value: unit.variant },
          { label: 'Chi nhánh', value: unit.branch },
          { label: 'Vận hành', value: unitStatusLabels[unit.status] },
          {
            label: 'Cho thuê',
            value: unit.activeRentalOrderCode
              ? `Đang ở khách · ${unit.activeRentalOrderCode}`
              : unit.reservation
                ? unitAvailabilityText(unit)
                : unit.available
                  ? 'Có thể gán cho đơn (kiểm lịch khi gán)'
                  : 'Chưa cho thuê được',
          },
          { label: 'Tình trạng', value: conditionLabels[unit.condition] ?? unit.condition },
        ]}
      />
      <h3>Lịch xử lý đang có</h3>
      {unit.blocks.length ? (
        unit.blocks.map((block, index) => (
          <div className="feature-list-row" key={index}>
            <strong>
              {labelCase(blockTypeLabels[block.type])} · {blockStatusLabels[block.status]}
              {blockOverdueLabel(block) && (
                <>
                  {' '}
                  <StatusLabel text={blockOverdueLabel(block)!} tone="warning" />
                </>
              )}
            </strong>
            <span>
              {formatVietnamDateTime(block.from)} → {formatVietnamDateTime(block.until)}
            </span>
            <small>{block.reason}</small>
          </div>
        ))
      ) : (
        <p className="muted">Chưa có lịch xử lý nào.</p>
      )}
      <h3>Lịch sử bộ</h3>
      <Timeline items={unit.history} />
    </Panel>
  );
}
export function PermissionGroup({
  title,
  permissions,
  selected,
  onToggle,
  onSelectAll,
  onClear,
  filtered = false,
  disabled = false,
}: {
  title: string;
  permissions: Permission[];
  selected: string[];
  onToggle: (code: string) => void;
  onSelectAll?: () => void;
  onClear?: () => void;
  filtered?: boolean;
  disabled?: boolean;
}) {
  if (!permissions.length) return null;

  return (
    <Panel
      title={title}
      action={
        permissions.length && onSelectAll && onClear ? (
          <div className="permission-group-actions">
            <button
              type="button"
              disabled={
                disabled || permissions.every((permission) => selected.includes(permission.code))
              }
              onClick={onSelectAll}
            >
              {filtered ? 'Chọn các quyền hiện ra' : 'Chọn cả nhóm'}
            </button>
            <button
              type="button"
              disabled={
                disabled || permissions.every((permission) => !selected.includes(permission.code))
              }
              onClick={onClear}
            >
              {filtered ? 'Bỏ các quyền hiện ra' : 'Bỏ cả nhóm'}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="permission-list">
        {permissions.map((permission) => (
          <label className="permission-row" key={permission.code}>
            <input
              type="checkbox"
              checked={selected.includes(permission.code)}
              disabled={disabled}
              onChange={() => onToggle(permission.code)}
            />
            <span>
              <strong>{permission.label}</strong>
              <small>{permission.description}</small>
            </span>
          </label>
        ))}
      </div>
    </Panel>
  );
}
