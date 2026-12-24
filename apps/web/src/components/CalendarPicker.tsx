import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './ui';

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const viewportGap = 8;

const pad = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const readDate = (day: string) => new Date(`${day}T00:00:00Z`);
const displayDate = (day: string) => day.split('-').reverse().join('/');

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function shiftDays(day: string, amount: number) {
  const date = readDate(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return isoDate(date);
}

function shiftMonths(day: string, amount: number) {
  const date = readDate(day);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return isoDate(target);
}

/** The month always takes six weeks so the panel keeps its height between months. */
function monthDays(day: string) {
  const first = `${day.slice(0, 8)}01`;
  const offset = (readDate(first).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => shiftDays(first, index - offset));
}

/** Shared calendar for DateField (yyyy-mm-dd) and DateTimeField (yyyy-mm-ddTHH:mm). */
export function CalendarPicker({
  label,
  value,
  onSelect,
  withTime = false,
  min,
  max,
  disabled = false,
}: {
  label: string;
  value: string;
  onSelect: (value: string) => void;
  withTime?: boolean;
  min?: string;
  max?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusGrid = useRef(false);
  const [open, setOpen] = useState(false);
  const [activeDay, setActiveDay] = useState(localToday);
  const selectedDay = value.slice(0, 10);
  const time = value.slice(11, 16);
  const minDay = min?.slice(0, 10);
  const maxDay = max?.slice(0, 10);
  const outOfRange = (day: string) => (!!minDay && day < minDay) || (!!maxDay && day > maxDay);
  const clampDay = (day: string) =>
    minDay && day < minDay ? minDay : maxDay && day > maxDay ? maxDay : day;

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const panel = panelRef.current;
      const anchor = triggerRef.current?.parentElement?.getBoundingClientRect();
      if (!panel || !anchor) return;
      const { offsetWidth: width, offsetHeight: height } = panel;
      const below = anchor.bottom + 4;
      const top =
        below + height + viewportGap <= window.innerHeight ? below : anchor.top - height - 4;
      const left = Math.min(
        anchor.left,
        document.documentElement.clientWidth - width - viewportGap,
      );
      panel.style.top = `${Math.max(viewportGap, Math.min(top, window.innerHeight - height - viewportGap))}px`;
      panel.style.left = `${Math.max(viewportGap, left)}px`;
    };
    place();
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !focusGrid.current) return;
    focusGrid.current = false;
    panelRef.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${activeDay}"]`)
      ?.focus({ preventScroll: true });
  }, [activeDay, open]);

  const close = () => {
    panelRef.current?.hidePopover();
    triggerRef.current?.focus({ preventScroll: true });
  };
  const moveTo = (day: string, focus: boolean) => {
    focusGrid.current = focus;
    setActiveDay(clampDay(day));
  };
  const chooseDay = (day: string) => {
    setActiveDay(day);
    if (!withTime) {
      onSelect(day);
      close();
      return;
    }
    const next = `${day}T${time || '09:00'}`;
    onSelect(min && next < min && day === minDay ? min.slice(0, 16) : next);
  };
  const onGridKeyDown = (event: KeyboardEvent) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => shiftDays(activeDay, -1),
      ArrowRight: () => shiftDays(activeDay, 1),
      ArrowUp: () => shiftDays(activeDay, -7),
      ArrowDown: () => shiftDays(activeDay, 7),
      PageUp: () => shiftMonths(activeDay, -1),
      PageDown: () => shiftMonths(activeDay, 1),
    };
    const next = step[event.key];
    if (!next) return;
    event.preventDefault();
    moveTo(next(), true);
  };

  const month = activeDay.slice(0, 7);
  const today = localToday();
  const minutes = [...new Set(['00', '15', '30', '45', ...(time ? [time.slice(3)] : [])])].sort();

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="date-field-calendar date-time-picker-button"
        aria-label={`${withTime ? 'Chọn ngày giờ' : 'Chọn ngày'} cho ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        popoverTarget={id}
        disabled={disabled}
      >
        <Icon name="calendar" size={18} />
      </button>
      <div
        ref={panelRef}
        id={id}
        popover="auto"
        className="calendar-popover"
        role="dialog"
        aria-label={`Lịch: ${label}`}
        onToggle={(event) => {
          const opening = event.newState === 'open';
          setOpen(opening);
          if (opening) moveTo(selectedDay || today, true);
        }}
      >
        {open && (
          <>
            <div className="calendar-head">
              <button
                type="button"
                className="icon-button calendar-prev"
                aria-label="Tháng trước"
                disabled={!!minDay && month <= minDay.slice(0, 7)}
                onClick={() => moveTo(shiftMonths(activeDay, -1), false)}
              >
                <Icon name="chevron" size={18} />
              </button>
              <strong aria-live="polite">
                Tháng {Number(month.slice(5))}, {month.slice(0, 4)}
              </strong>
              <button
                type="button"
                className="icon-button calendar-next"
                aria-label="Tháng sau"
                disabled={!!maxDay && month >= maxDay.slice(0, 7)}
                onClick={() => moveTo(shiftMonths(activeDay, 1), false)}
              >
                <Icon name="chevron" size={18} />
              </button>
            </div>
            <div className="calendar-grid" onKeyDown={onGridKeyDown}>
              {weekdays.map((weekday) => (
                <span key={weekday} aria-hidden="true">
                  {weekday}
                </span>
              ))}
              {monthDays(activeDay).map((day) => (
                <button
                  key={day}
                  type="button"
                  data-day={day}
                  data-outside={day.startsWith(month) ? undefined : ''}
                  aria-label={displayDate(day)}
                  aria-pressed={day === selectedDay}
                  aria-current={day === today ? 'date' : undefined}
                  tabIndex={day === activeDay ? 0 : -1}
                  disabled={outOfRange(day)}
                  onClick={() => chooseDay(day)}
                >
                  {Number(day.slice(8))}
                </button>
              ))}
            </div>
            {withTime && (
              <div className="calendar-time">
                <Icon name="clock" size={18} />
                <select
                  aria-label="Giờ"
                  value={time.slice(0, 2)}
                  disabled={!selectedDay}
                  onChange={(event) =>
                    onSelect(`${selectedDay}T${event.target.value}:${time.slice(3)}`)
                  }
                >
                  {!time && <option value="">--</option>}
                  {Array.from({ length: 24 }, (_, hour) => pad(hour)).map((hour) => (
                    <option key={hour}>{hour}</option>
                  ))}
                </select>
                <span aria-hidden="true">:</span>
                <select
                  aria-label="Phút"
                  value={time.slice(3)}
                  disabled={!selectedDay}
                  onChange={(event) =>
                    onSelect(`${selectedDay}T${time.slice(0, 2)}:${event.target.value}`)
                  }
                >
                  {!time && <option value="">--</option>}
                  {minutes.map((minute) => (
                    <option key={minute}>{minute}</option>
                  ))}
                </select>
                <button type="button" className="button button-primary" onClick={close}>
                  Xong
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
