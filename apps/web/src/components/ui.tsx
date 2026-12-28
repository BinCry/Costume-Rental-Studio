import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import type { MoneyLine, Tone } from '../fixtures/types';
import { formatLocalDateTime } from '../utils/date-format';
import { CalendarPicker } from './CalendarPicker';
import { money } from './support';

export function Icon({
  name,
  size = 20,
}: {
  name:
    | 'search'
    | 'arrow'
    | 'chevron'
    | 'filter'
    | 'calendar'
    | 'pin'
    | 'check'
    | 'close'
    | 'refresh'
    | 'spark'
    | 'scan'
    | 'bag'
    | 'clock'
    | 'message'
    | 'menu'
    | 'copy'
    | 'logout'
    | 'grid'
    | 'clipboard'
    | 'plus'
    | 'box'
    | 'swap'
    | 'user'
    | 'users'
    | 'chart'
    | 'star'
    | 'tag'
    | 'shield'
    | 'store'
    | 'document'
    | 'percent'
    | 'sidebar';
  size?: number;
}) {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };
  const paths: Record<typeof name, ReactNode> = {
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </>
    ),
    chevron: <path d="m7 10 5 5 5-5" />,
    filter: (
      <>
        <path d="M4 7h16M7 12h10m-7 5h4" />
        <circle cx="8" cy="7" r="2" fill="white" />
        <circle cx="15" cy="12" r="2" fill="white" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4M17 3v4M3 10h18" />
      </>
    ),
    pin: (
      <>
        <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="M6 6l12 12M18 6 6 18" />,
    refresh: (
      <>
        <path d="M20 7v5h-5M4 17v-5h5" />
        <path d="M5.5 9a7 7 0 0 1 12-2L20 12M4 12l2.5 5a7 7 0 0 0 12-2" />
      </>
    ),
    spark: <path d="m12 2 1.8 7.2L21 11l-7.2 1.8L12 20l-1.8-7.2L3 11l7.2-1.8L12 2Z" />,
    scan: (
      <>
        <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4M7 12h10" />
      </>
    ),
    bag: (
      <>
        <path d="M4 8h16l-1 13H5L4 8Z" />
        <path d="M9 9V6a3 3 0 0 1 6 0v3" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    message: <path d="M7 18H4l1.6-4A7 7 0 1 1 12 20c-1.9 0-3.7-.8-5-2Z" />,
    copy: (
      <>
        <rect x="9" y="9" width="11" height="11" rx="2" />
        <path d="M5 15H4V5a1 1 0 0 1 1-1h10v1" />
      </>
    ),
    logout: (
      <>
        <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5" />
        <path d="M15 8l4 4-4 4M19 12H9" />
      </>
    ),
    grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
    clipboard: (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 2.5h6v3H9zM9 11h6M9 15h4" />
      </>
    ),
    plus: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),
    box: <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3ZM4 7.5l8 4.5 8-4.5M12 12v9" />,
    swap: <path d="M4 8h15l-4-4M20 16H5l4 4" />,
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
      </>
    ),
    chart: <path d="M4 20h16M7 16v-5M12 16V5M17 16V9" />,
    star: (
      <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8L12 3Z" />
    ),
    tag: (
      <>
        <path d="M4 4h8l8 8-8 8-8-8V4Z" />
        <circle cx="8.5" cy="8.5" r="1" />
      </>
    ),
    shield: <path d="M12 3 5 6v5c0 5 3 8.5 7 10 4-1.5 7-5 7-10V6l-7-3ZM9 12l2 2 4-4" />,
    store: <path d="M4 10v10h16V10M3 10l2-6h14l2 6H3ZM10 20v-5h4v5" />,
    document: <path d="M6 3h8l4 4v14H6V3ZM14 3v4h4M9 12h6M9 16h6" />,
    percent: (
      <>
        <path d="M19 5 5 19" />
        <circle cx="7" cy="7" r="2.5" />
        <circle cx="17" cy="17" r="2.5" />
      </>
    ),
    sidebar: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M9 4v16" />
      </>
    ),
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  };
  return <svg {...shared}>{paths[name]}</svg>;
}

export function Button({
  variant = 'primary',
  loading = false,
  children,
  className = '',
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  loading?: boolean;
}) {
  return (
    <button
      className={`button button-${variant} ${className}`}
      disabled={loading ? true : disabled}
      {...props}
    >
      {loading && <span className="button-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  hint,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...props}
      />
      {hint && !error && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

function formatDateForDisplay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

function parseDisplayDate(value: string) {
  if (!value.trim()) return { valid: true, value: '' };
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return { valid: false, value: '' };

  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  if (year < 1 || month < 1 || month > 12) return { valid: false, value: '' };
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return { valid: false, value: '' };
  return { valid: true, value: `${yearText}-${monthText}-${dayText}` };
}

export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  disabled = false,
  required = false,
  hint,
  onValidityChange,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  hint?: string;
  onValidityChange?: (valid: boolean) => void;
  className?: string;
}) {
  const id = useId();
  const [draftState, setDraftState] = useState(() => ({
    sourceValue: value,
    draft: formatDateForDisplay(value),
    touched: false,
  }));
  const draft = draftState.sourceValue === value ? draftState.draft : formatDateForDisplay(value);
  const touched = draftState.sourceValue === value && draftState.touched;

  const parsed = parseDisplayDate(draft);
  const outsideRange =
    parsed.valid &&
    !!parsed.value &&
    ((!!min && parsed.value < min) || (!!max && parsed.value > max));
  const invalid = (touched && (!parsed.valid || outsideRange)) || (required && touched && !draft);
  const error = invalid
    ? outsideRange
      ? 'Ngày nằm ngoài khoảng cho phép.'
      : `Nhập ngày theo định dạng dd/mm/yyyy${required ? ' và không được để trống' : ''}.`
    : undefined;

  const acceptDate = (nextValue: string) => {
    setDraftState({
      sourceValue: nextValue,
      draft: formatDateForDisplay(nextValue),
      touched: false,
    });
    onChange(nextValue);
    onValidityChange?.(!required || !!nextValue);
  };

  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <div className="date-field-control">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/yyyy"
          maxLength={10}
          value={draft}
          disabled={disabled}
          required={required}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(event) => {
            const nextDraft = event.target.value;
            const next = parseDisplayDate(nextDraft);
            const withinRange =
              !next.value || ((!min || next.value >= min) && (!max || next.value <= max));
            const nextValue = next.valid && withinRange ? next.value : value;
            setDraftState({ sourceValue: nextValue, draft: nextDraft, touched: false });
            onValidityChange?.(next.valid && withinRange);
            if (next.valid && withinRange) {
              onChange(next.value);
            }
          }}
          onBlur={() => {
            setDraftState({ sourceValue: value, draft, touched: true });
            onValidityChange?.(parsed.valid && !outsideRange && (!required || !!draft));
          }}
        />
        <CalendarPicker
          label={label}
          value={value}
          min={min}
          max={max}
          disabled={disabled}
          onSelect={acceptDate}
        />
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function DateTimeField({
  label,
  value,
  onChange,
  error,
  hint,
  min,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  min?: string;
  required?: boolean;
}) {
  const id = useId();
  const [draftState, setDraftState] = useState({ source: value, text: formatLocalDateTime(value) });
  const [touched, setTouched] = useState(false);
  const draft = draftState.source === value ? draftState.text : formatLocalDateTime(value);
  const message =
    touched && draft.trim() && !parseDateTimeInput(draft)
      ? 'Nhập ngày giờ hợp lệ theo định dạng dd/mm/yyyy HH:mm.'
      : error;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="date-field-control">
        <input
          id={id}
          type="text"
          autoComplete="off"
          placeholder="dd/mm/yyyy HH:mm"
          required={required}
          maxLength={16}
          value={draft}
          aria-invalid={!!message}
          aria-describedby={message ? id + '-error' : hint ? id + '-hint' : undefined}
          onBlur={() => setTouched(true)}
          onChange={(event) => {
            const text = event.target.value;
            const next = parseDateTimeInput(text);
            setDraftState({ source: next, text });
            setTouched(false);
            if (next !== value) onChange(next);
          }}
        />
        <CalendarPicker
          withTime
          label={label}
          value={value}
          min={min}
          onSelect={(next) => {
            setDraftState({ source: next, text: formatLocalDateTime(next) });
            setTouched(false);
            onChange(next);
          }}
        />
      </div>
      {hint && !message && (
        <p className="field-hint" id={id + '-hint'}>
          {hint}
        </p>
      )}
      {message && (
        <p className="field-error" id={id + '-error'}>
          {message}
        </p>
      )}
    </div>
  );
}

function parseDateTimeInput(text: string) {
  const match = /^([0-9]{2}[/][0-9]{2}[/][0-9]{4}) +([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(
    text.trim(),
  );
  if (!match) return '';
  const date = parseDisplayDate(match[1]);
  return date.valid ? date.value + 'T' + match[2] + ':' + match[3] : '';
}

export function SelectField({
  label,
  error,
  selectedText,
  children,
  className = '',
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  error?: string;
  selectedText?: string;
}) {
  const id = useId();
  const select = (
    <select
      id={id}
      aria-invalid={!!error}
      aria-describedby={error ? `${id}-error` : undefined}
      {...props}
    >
      {children}
    </select>
  );
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {selectedText === undefined ? (
        select
      ) : (
        <div className="wrapped-select">
          <span aria-hidden="true">{selectedText}</span>
          <Icon name="chevron" size={16} />
          {select}
        </div>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextAreaField({
  label,
  error,
  hint,
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...props}
      />
      {hint && !error && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function StatusLabel({ text, tone, icon }: { text: string; tone: Tone; icon?: ReactNode }) {
  return (
    <span className={`status status-${tone}`}>
      {icon}
      {text}
    </span>
  );
}

export function MoneyBreakdown({
  lines,
  title = 'Các khoản tiền',
  footer,
}: {
  lines: MoneyLine[];
  title?: string;
  footer?: ReactNode;
}) {
  return (
    <section className="money-breakdown" aria-label={title}>
      <h3>{title}</h3>
      <div className="money-rows">
        {lines.map((line) => (
          <Fragment key={line.label}>
            {[line, ...(line.parts ?? [])].map((row, index) => (
              <div
                className={index > 0 ? 'money-row money-row--part' : 'money-row'}
                key={`${row.label}-${index}`}
              >
                <span>{row.label}</span>
                <strong>{money(row.amount)}</strong>
                <StatusLabel text={row.status} tone={row.tone} />
              </div>
            ))}
          </Fragment>
        ))}
      </div>
      {footer}
    </section>
  );
}

export function Feedback({
  tone = 'info',
  title,
  children,
  action,
  className = '',
}: {
  tone?: Tone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`feedback feedback-${tone} ${className}`}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <div>
        <strong>{title}</strong>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon">
        <Icon name="spark" size={26} />
      </span>
      <h2>{title}</h2>
      {children && <div className="empty-description">{children}</div>}
      {action && <div className="empty-actions">{action}</div>}
    </div>
  );
}

export function SkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="catalog-grid" aria-label="Đang tải danh sách trang phục">
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-card" key={index}>
          <div className="skeleton-media shimmer" />
          <div className="skeleton-line shimmer" />
          <div className="skeleton-line short shimmer" />
        </div>
      ))}
    </div>
  );
}

export const tablePageSize = 10;
export function Pagination({
  label,
  page,
  total,
  pageSize = tablePageSize,
  onChange,
}: {
  label: string;
  page: number;
  total: number;
  pageSize?: number;
  onChange: (page: number) => void;
}) {
  const pageCount = Math.ceil(total / pageSize);
  if (pageCount <= 1) return null;
  return (
    <nav className="order-pagination" aria-label={label}>
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} / {total}
      </span>
      <div>
        <Button variant="secondary" disabled={page === 1} onClick={() => onChange(page - 1)}>
          Trước
        </Button>
        <Button
          variant="secondary"
          disabled={page === pageCount}
          onClick={() => onChange(page + 1)}
        >
          Tiếp
        </Button>
      </div>
    </nav>
  );
}

export function Skeleton({
  label,
  lines = 3,
  size = 'text',
}: {
  label: string;
  lines?: number;
  size?: 'text' | 'row';
}) {
  return (
    <div className={`skeleton-block skeleton-block--${size}`} role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="shimmer" aria-hidden="true" />
      ))}
    </div>
  );
}

const dialogStack: HTMLDivElement[] = [];
let overflowBeforeDialog = '';

function DialogFrame({
  title,
  closeLabel,
  onClose,
  children,
  actions,
  className = '',
  detail = false,
  closeDisabled = false,
  titleExtra,
}: {
  titleExtra?: ReactNode;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  detail?: boolean;
  closeDisabled?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    const content = contentRef.current;
    if (!dialog || !content) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialogStack.length === 0) {
      overflowBeforeDialog = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogStack.push(dialog);
    (content.scrollHeight > content.clientHeight + 1 ? content : dialog).focus({
      preventScroll: true,
    });

    return () => {
      const wasTop = dialogStack.at(-1) === dialog;
      dialogStack.splice(dialogStack.indexOf(dialog), 1);
      const remainingDialog = dialogStack.at(-1);
      if (!remainingDialog) document.body.style.overflow = overflowBeforeDialog;
      if (!wasTop) return;
      if (opener?.isConnected && (!remainingDialog || remainingDialog.contains(opener))) {
        opener.focus({ preventScroll: true });
      } else {
        remainingDialog?.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || dialogStack.at(-1) !== dialog || event.defaultPrevented) return;
      // An open dropdown or calendar handles its own Escape and Tab keys.
      if (event.target instanceof Element && event.target.closest('option, [popover]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!closeDisabled) onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button, input, textarea, select, a[href], summary, [tabindex], [contenteditable="true"]',
        ),
      ).filter(
        (element) =>
          (element.tabIndex >= 0 ||
            (element.matches('summary:not([tabindex])') &&
              element.parentElement?.firstElementChild === element)) &&
          !element.matches(':disabled') &&
          !element.closest('[inert], [aria-hidden="true"]') &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible',
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      const active = document.activeElement;
      if (
        !active ||
        !focusable.some((item) => item === active) ||
        (event.shiftKey ? active === first : active === last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeDisabled, onClose]);

  return (
    <div
      className={detail ? 'dialog-backdrop detail-dialog-backdrop' : 'dialog-backdrop'}
      role="presentation"
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !closeDisabled &&
          dialogStack.at(-1) === dialogRef.current
        ) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={['dialog', detail && 'detail-dialog', className].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="dialog-top">
          <div className="dialog-title">
            <h2 id={titleId}>{title}</h2>
            {titleExtra}
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={closeLabel}
          >
            <Icon name="close" />
          </button>
        </div>
        <div
          ref={contentRef}
          className={detail ? 'dialog-body detail-dialog-body' : 'dialog-body'}
          tabIndex={detail ? 0 : -1}
          role={detail ? 'region' : undefined}
          aria-label={detail ? 'Nội dung chi tiết' : undefined}
        >
          {children}
        </div>
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function DetailDialog({
  title,
  children,
  onClose,
  closeLabel = 'Đóng cửa sổ chi tiết',
  className = '',
  titleExtra,
}: {
  titleExtra?: ReactNode;
  title: string;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  className?: string;
}) {
  return (
    <DialogFrame
      detail
      title={title}
      titleExtra={titleExtra}
      closeLabel={closeLabel}
      onClose={onClose}
      className={className}
    >
      {children}
    </DialogFrame>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmText,
  onConfirm,
  onClose,
  loading = false,
  danger = false,
  confirmDisabled = false,
}: {
  title: string;
  children: ReactNode;
  confirmText: string;
  onConfirm: () => void;
  onClose: () => void;
  loading?: boolean;
  danger?: boolean;
  confirmDisabled?: boolean;
}) {
  return (
    <DialogFrame
      title={title}
      onClose={onClose}
      closeLabel="Đóng hộp thoại"
      closeDisabled={loading}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Quay lại
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      {children}
    </DialogFrame>
  );
}
