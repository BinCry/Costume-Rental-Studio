import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiEnabled, checkPublicAvailabilityBatch, hasAccessToken } from '../api/client';
import type { Navigate } from '../app/routes';
import { defaultRentalDate, money } from '../components/support';
import { Button, EmptyState, Feedback, Skeleton } from '../components/ui';
import { useBranchOptions } from '../components/useBranchOptions';
import { useFixtureResource } from '../components/useFixtureResource';
import { fixtureAdapter } from '../fixtures/adapter';
import type { BookingDraft, DemoScenario, QuoteSnapshot } from '../fixtures/types';
import { clearBookingDraft, storeBookingDraft } from '../pages/bookingResume';
import { formatLocalDateTime } from '../utils/date-format';
import { rentalPeriodIssues } from '../utils/rental-period';
import { cartUnitLimit, cartUnits, type CartLine, type CartState } from './cartModel';
import type { CartSaveResult, CartSnapshot } from './cartStore';
import { costumeOptions } from './costumeOptions';
import { CostumeThumb } from './CostumeThumb';
import { QuantityStepper } from './QuantityStepper';
import { ScheduleEditor } from './ScheduleEditor';
import { cartStore } from './useCart';
import './cart.css';

type CartEdit = Pick<CartState, 'lines' | 'schedule'>;
const saveDelay = 400;
const estimateDelay = 300;
const loadCatalog = (scenario: DemoScenario) => fixtureAdapter.listCatalog(scenario);

// Unticked items stay unticked when the customer comes back from checkout.
let lastUnselected: ReadonlySet<string> = new Set();
function rememberUnselected(next: ReadonlySet<string>) {
  lastUnselected = next;
}

/** Shows edits at once and saves them together shortly after the last one. */
function useCartEdits(stored: CartState) {
  const [edited, setEdited] = useState<CartEdit>();
  const pending = useRef<CartEdit & { loadId: number }>(undefined);
  const timer = useRef<number>(undefined);
  const running = useRef<Promise<CartSaveResult>>(undefined);
  const save = useCallback(async (): Promise<CartSaveResult> => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    pending.current = undefined;
    // An edit made before the cart was loaded again belongs to another cart.
    if (next?.loadId !== cartStore.getSnapshot().loadId) return running.current ?? 'saved';
    const saving = cartStore.save(next);
    running.current = saving;
    const result = await saving;
    if (running.current === saving) running.current = undefined;
    // Keep showing edits made while this one was being saved.
    if (!pending.current || result === 'changed') {
      window.clearTimeout(timer.current);
      pending.current = undefined;
      setEdited(undefined);
    }
    return result;
  }, []);
  useEffect(() => {
    const flush = () => void save();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [save]);
  return {
    cart: edited ?? stored,
    edit: (next: CartEdit) => {
      window.clearTimeout(timer.current);
      pending.current = { ...next, loadId: cartStore.getSnapshot().loadId };
      setEdited(next);
      // An earlier checkout no longer matches the cart.
      clearBookingDraft();
      timer.current = window.setTimeout(() => void save(), saveDelay);
    },
    save,
  };
}

/** Free units per variant for the chosen schedule; undefined when it is not known. */
function useFreeUnits(variantIds: string[], schedule: CartState['schedule']) {
  const key = schedule && variantIds.length ? JSON.stringify([schedule, variantIds]) : '';
  const [result, setResult] = useState<{ key: string; units: Map<string, number> }>();
  useEffect(() => {
    if (!key) return;
    let active = true;
    const [period, ids] = JSON.parse(key) as [NonNullable<CartState['schedule']>, string[]];
    checkPublicAvailabilityBatch(ids, period.branch, period.pickup, period.returnAt)
      .then((rows) => {
        if (active)
          setResult({
            key,
            units: new Map(rows.map((row) => [row.variantId, row.availableUnits])),
          });
      })
      .catch(() => {
        // The order itself checks stock again, so an unknown count does not block the cart.
      });
    return () => {
      active = false;
    };
  }, [key]);
  return result?.key === key ? result.units : undefined;
}

/** Prices come from the same estimate as the order, so billing rules are never guessed here. */
function useEstimate(draft: BookingDraft | undefined, scenario: DemoScenario) {
  const key = draft ? JSON.stringify(draft) : '';
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; quote?: QuoteSnapshot }>();
  useEffect(() => {
    if (!key) return;
    let active = true;
    const timer = window.setTimeout(() => {
      fixtureAdapter
        .getQuote(JSON.parse(key) as BookingDraft, scenario, { publicEstimate: true })
        .then((quote) => active && setResult({ key, attempt, quote }))
        .catch(() => active && setResult({ key, attempt }));
    }, estimateDelay);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key, attempt, scenario]);
  const current = result?.key === key && result.attempt === attempt ? result : undefined;
  return {
    quote: current?.quote,
    loading: !!key && !current,
    failed: !!current && !current.quote,
    retry: () => setAttempt((value) => value + 1),
  };
}

export function CartPage({
  cart: snapshot,
  scenario,
  go,
  renderChat,
}: {
  cart: CartSnapshot;
  scenario: DemoScenario;
  go: Navigate;
  renderChat?: (branch?: string) => ReactNode;
}) {
  const apiMode = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  const { cart, edit, save } = useCartEdits(snapshot.state);
  const { lines } = cart;
  const { options: branches, addresses, ready: branchesReady } = useBranchOptions();
  const { data: catalog, loading, error, retry } = useFixtureResource(scenario, loadCatalog);
  // Everything that can be rented starts selected, including items added later.
  const [unselected, setUnselected] = useState(() => lastUnselected);
  const select = (next: ReadonlySet<string>) => {
    rememberUnselected(next);
    setUnselected(next);
  };
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [checkoutIssue, setCheckoutIssue] = useState('');
  const [leaving, setLeaving] = useState(false);

  const { schedule } = cart;
  const issues = rentalPeriodIssues(schedule?.pickup ?? '', schedule?.returnAt ?? '');
  const scheduleIssue = !schedule
    ? 'Chọn chi nhánh và ngày khi bạn muốn thuê.'
    : issues.pickupIssue || issues.returnIssue
      ? 'Lịch cũ không còn dùng được. Chọn lịch mới khi bạn muốn thuê.'
      : branchesReady && branches.length > 0 && !branches.includes(schedule.branch)
        ? 'Chi nhánh này không còn nhận đặt thuê. Chọn chi nhánh khác.'
        : undefined;

  const known = lines.map((line) => {
    const costume = catalog?.find((entry) => entry.id === line.costumeId);
    const options = costumeOptions(costume);
    return {
      line,
      costume,
      options,
      option: options.find((entry) => entry.variantId === line.variantId),
    };
  });
  const freeUnits = useFreeUnits(
    apiMode ? known.filter(({ option }) => option).map(({ line }) => line.variantId) : [],
    scheduleIssue ? undefined : schedule,
  );
  const rows = known.map((row) => {
    const free = freeUnits?.get(row.line.variantId);
    const retired = !row.line.active || (!!catalog && !row.option);
    const problem = retired
      ? row.options.length
        ? 'Size/màu này đã ngừng cho thuê. Chọn size/màu khác.'
        : 'Mẫu này đã ngừng cho thuê.'
      : free === 0
        ? 'Hết đồ theo lịch này. Đổi size/màu hoặc đổi lịch.'
        : free !== undefined && free < row.line.quantity
          ? `Chỉ còn ${free} bộ theo lịch này. Giảm số bộ để đặt.`
          : undefined;
    return {
      ...row,
      free,
      problem,
      selectable: !problem && !!row.option,
      selected: !problem && !!row.option && !unselected.has(row.line.variantId),
    };
  });
  const selectable = rows.filter((row) => row.selectable);
  const chosen = rows.filter((row) => row.selected).map((row) => row.line);
  const chosenUnits = cartUnits(chosen);
  const allChosen = selectable.length > 0 && chosen.length === selectable.length;

  const checkoutDraft: BookingDraft | undefined =
    schedule && !scheduleIssue && chosen.length
      ? {
          costumeId: chosen[0].costumeId,
          variant: chosen[0].variant,
          quantity: chosenUnits,
          items: chosen.map(({ costumeId, variant, quantity }) => ({
            costumeId,
            variant,
            quantity,
          })),
          ...schedule,
          name: '',
          phone: '',
          note: '',
          fromCart: true,
        }
      : undefined;
  const estimate = useEstimate(checkoutDraft, scenario);
  const priced = (line: CartLine) =>
    estimate.quote?.lines?.find(
      (entry) =>
        entry.variantId === line.variantId ||
        entry.variantId === `${line.costumeId}:${line.variant}`,
    );

  const editLines = (next: CartLine[]) => {
    setCheckoutIssue('');
    edit({ schedule, lines: next });
  };
  const changeLine = (index: number, change: Partial<CartLine>) =>
    editLines(lines.map((line, row) => (row === index ? { ...line, ...change } : line)));
  const checkout = async () => {
    if (!checkoutDraft) return;
    setLeaving(true);
    // Another device changed the cart: stay here and show what it contains now.
    if ((await save()) === 'changed') {
      setLeaving(false);
      return;
    }
    try {
      storeBookingDraft(checkoutDraft);
    } catch {
      setLeaving(false);
      setCheckoutIssue('Trình duyệt đang chặn lưu trữ nên chưa mở được trang đặt thuê.');
      return;
    }
    go('booking', { resume: '1' });
  };

  if (snapshot.status === 'loading')
    return (
      <div className="page cart-page">
        <h1>Giỏ thuê</h1>
        <Skeleton label="Đang tải giỏ thuê" size="row" />
      </div>
    );
  if (snapshot.status === 'error' && !snapshot.unmerged)
    return (
      <div className="page cart-page">
        <h1>Giỏ thuê</h1>
        <Feedback
          tone="danger"
          title="Chưa tải được giỏ thuê"
          action={
            <Button variant="secondary" onClick={() => void cartStore.retry()}>
              Thử lại
            </Button>
          }
        >
          Bạn vẫn có thể đặt từng mẫu bằng nút Thuê ngay ở trang chi tiết.
        </Feedback>
        {renderChat?.()}
      </div>
    );
  if (!lines.length)
    return (
      <div className="page cart-page">
        <h1>Giỏ thuê</h1>
        <EmptyState
          title="Giỏ thuê đang trống"
          action={<Button onClick={() => go('catalog')}>Xem bộ sưu tập</Button>}
        >
          Mở một mẫu trang phục rồi chọn Thêm vào giỏ.
        </EmptyState>
        {renderChat?.()}
      </div>
    );

  return (
    <div className="page cart-page">
      <h1>
        Giỏ thuê <small>({cartUnits(lines)} bộ)</small>
      </h1>

      <section className="cart-card cart-schedule" aria-labelledby="cart-schedule-heading">
        <div className="cart-schedule-top">
          <div>
            <h2 id="cart-schedule-heading">Lịch thuê</h2>
            {schedule && !scheduleIssue && (
              <p>
                <strong>{schedule.branch}</strong>
                <span>
                  {formatLocalDateTime(schedule.pickup)} → {formatLocalDateTime(schedule.returnAt)}
                </span>
              </p>
            )}
          </div>
          {!editingSchedule && (
            <button type="button" className="text-button" onClick={() => setEditingSchedule(true)}>
              {scheduleIssue ? 'Chọn lịch' : 'Đổi lịch'}
            </button>
          )}
        </div>
        {scheduleIssue && <p className="muted">{scheduleIssue}</p>}
        {editingSchedule && (
          <ScheduleEditor
            initial={
              schedule && !issues.pickupIssue && !issues.returnIssue
                ? schedule
                : {
                    branch: schedule?.branch ?? branches[0] ?? '',
                    pickup: defaultRentalDate(1),
                    returnAt: defaultRentalDate(3),
                  }
            }
            branches={branches}
            addresses={addresses}
            onSave={(next) => {
              setEditingSchedule(false);
              edit({ lines, schedule: next });
            }}
            onCancel={() => setEditingSchedule(false)}
          />
        )}
      </section>

      {error && (
        <Feedback
          tone="danger"
          title="Chưa tải được ảnh và giá trang phục"
          action={
            <Button variant="secondary" onClick={retry}>
              Thử lại
            </Button>
          }
        >
          {error}
        </Feedback>
      )}

      <section className="cart-card" aria-label="Trang phục trong giỏ">
        <div className="cart-row cart-head" aria-hidden="true">
          <span />
          <span>Trang phục</span>
          <span>Giá thuê / ngày</span>
          <span>Số bộ</span>
          <span>Tiền thuê</span>
          <span />
        </div>
        <ul className="cart-lines">
          {rows.map(({ line, costume, options, option, free, problem, ...row }, index) => {
            const name = costume?.name ?? line.name;
            const quoted = row.selected ? priced(line) : undefined;
            const openDetail = () =>
              go('detail', {
                id: line.costumeId,
                ...(option && apiMode ? { variantCode: line.variant } : {}),
                ...(scheduleIssue ? {} : schedule),
              });
            const usedElsewhere = new Set(
              lines.filter((_, other) => other !== index).map((entry) => entry.variantId),
            );
            return (
              <li
                key={`${line.costumeId}:${lines.slice(0, index).filter((entry) => entry.costumeId === line.costumeId).length}`}
              >
                <div className="cart-row" role="group" aria-label={`${name} · ${line.label}`}>
                  <label className="cart-check">
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${name} · ${line.label}`}
                      checked={row.selected}
                      disabled={!row.selectable}
                      onChange={() => {
                        const next = new Set(unselected);
                        if (row.selected) next.add(line.variantId);
                        else next.delete(line.variantId);
                        select(next);
                      }}
                    />
                  </label>
                  <div className="cart-item">
                    <CostumeThumb costume={costume} />
                    <div>
                      {costume ? (
                        <button type="button" className="cart-item-name" onClick={openDetail}>
                          {name}
                        </button>
                      ) : (
                        <strong className="cart-item-name">{name}</strong>
                      )}
                      {options.length ? (
                        <select
                          aria-label={`Size / màu của ${name}`}
                          value={option?.value ?? ''}
                          onChange={(event) => {
                            const next = options.find(
                              (entry) => entry.value === event.target.value,
                            );
                            if (!next) return;
                            changeLine(index, {
                              variantId: next.variantId,
                              variant: next.value,
                              label: next.label,
                              active: true,
                            });
                          }}
                        >
                          {!option && (
                            <option value="" disabled>
                              {line.label} (ngừng cho thuê)
                            </option>
                          )}
                          {options.map((entry) => (
                            <option
                              key={entry.value}
                              value={entry.value}
                              disabled={usedElsewhere.has(entry.variantId)}
                            >
                              {entry.label}
                              {usedElsewhere.has(entry.variantId) ? ' (đã có trong giỏ)' : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="muted">{line.label}</span>
                      )}
                      {problem ? (
                        <p className="field-error" role="status">
                          {problem}
                        </p>
                      ) : (
                        free !== undefined && (
                          <p className="cart-free">Còn {free} bộ theo lịch này</p>
                        )
                      )}
                    </div>
                  </div>
                  <span className="cart-price">
                    {option ? money(option.price) : '—'}
                    <small>/ngày</small>
                  </span>
                  <QuantityStepper
                    name={`${name} · ${line.label}`}
                    value={line.quantity}
                    max={cartUnitLimit - cartUnits(lines) + line.quantity}
                    onChange={(quantity) => changeLine(index, { quantity })}
                  />
                  <strong className="cart-subtotal">{quoted ? money(quoted.rental) : '—'}</strong>
                  <button
                    type="button"
                    className="text-button cart-remove"
                    aria-label={`Xóa ${name} · ${line.label} khỏi giỏ`}
                    onClick={() => editLines(lines.filter((_, other) => other !== index))}
                  >
                    Xóa
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="cart-note">Giỏ chưa giữ đồ. Studio kiểm tra lại số bộ khi bạn gửi yêu cầu.</p>

      <section className="cart-bar" aria-label="Tổng món đã chọn">
        <label className="cart-check cart-check-all">
          <input
            type="checkbox"
            checked={allChosen}
            disabled={!selectable.length}
            onChange={() =>
              select(allChosen ? new Set(lines.map((line) => line.variantId)) : new Set<string>())
            }
          />
          Chọn tất cả
        </label>
        <button
          type="button"
          className="text-button cart-remove-chosen"
          disabled={!chosen.length}
          onClick={() => editLines(lines.filter((line) => !chosen.includes(line)))}
        >
          Xóa mục đã chọn
        </button>
        <div className="cart-total" aria-live="polite">
          {estimate.quote ? (
            <>
              <span>
                Tiền thuê <strong>{money(estimate.quote.rental)}</strong>
              </span>
              <small>
                {estimate.quote.daysLabel.split(' · ')[0]} · Cọc {money(estimate.quote.deposit)}
              </small>
            </>
          ) : estimate.failed ? (
            <button type="button" className="text-button" onClick={estimate.retry}>
              Chưa tính được tiền. Thử lại
            </button>
          ) : (
            <span className="muted">
              {!chosen.length && !loading
                ? 'Chưa chọn món nào'
                : scheduleIssue
                  ? 'Chọn lịch để xem tiền thuê'
                  : 'Đang tính tiền…'}
            </span>
          )}
        </div>
        {scheduleIssue ? (
          <Button disabled={editingSchedule} onClick={() => setEditingSchedule(true)}>
            Chọn lịch thuê
          </Button>
        ) : (
          <Button disabled={!checkoutDraft} loading={leaving} onClick={() => void checkout()}>
            Đặt thuê ({chosenUnits})
          </Button>
        )}
        {checkoutIssue && (
          <p className="field-error cart-bar-issue" role="alert">
            {checkoutIssue}
          </p>
        )}
      </section>
      {renderChat?.(schedule?.branch)}
    </div>
  );
}
