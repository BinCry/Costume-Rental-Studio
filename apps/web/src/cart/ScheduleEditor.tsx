import { useEffect, useRef, useState } from 'react';
import { BranchAddressNote } from '../components/BranchAddressNote';
import { NearestBranchButton } from '../components/NearestBranchButton';
import { Button, DateTimeField, SelectField } from '../components/ui';
import { minimumRentalDateTime, minimumRentalReturnDateTime } from '../utils/date-format';
import { rentalPeriodIssues } from '../utils/rental-period';
import type { CartSchedule } from './cartModel';

export function ScheduleEditor({
  initial,
  branches,
  addresses,
  onSave,
  onCancel,
}: {
  initial: CartSchedule;
  branches: string[];
  addresses: Record<string, string>;
  onSave: (schedule: CartSchedule) => void;
  onCancel: () => void;
}) {
  const [schedule, setSchedule] = useState(initial);
  const [now] = useState(() => Date.now());
  const branch = branches.includes(schedule.branch) ? schedule.branch : (branches[0] ?? '');
  const { pickupIssue, returnIssue } = rentalPeriodIssues(schedule.pickup, schedule.returnAt);
  const ready =
    branch && schedule.pickup && schedule.returnAt && !pickupIssue && !returnIssue ? true : false;
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // It can be opened from the bar at the bottom of a long cart.
    form.current?.scrollIntoView({ block: 'center' });
    form.current?.querySelector('select')?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      ref={form}
      className="cart-schedule-form"
      aria-label="Lịch thuê của giỏ"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSave({ ...schedule, branch });
      }}
    >
      <div className="branch-picker-field">
        <SelectField
          label="Chi nhánh nhận và trả"
          value={branch}
          disabled={!branches.length}
          onChange={(event) => setSchedule({ ...schedule, branch: event.target.value })}
        >
          {!branches.length && <option value="">Đang tải chi nhánh…</option>}
          {branches.map((entry) => (
            <option key={entry}>{entry}</option>
          ))}
        </SelectField>
        <BranchAddressNote branchName={branch} address={addresses[branch]} />
        <NearestBranchButton
          value={branch}
          onSelect={(next) => setSchedule((current) => ({ ...current, branch: next }))}
        />
      </div>
      <DateTimeField
        label="Nhận đồ"
        value={schedule.pickup}
        min={minimumRentalDateTime(now)}
        error={pickupIssue}
        onChange={(pickup) => setSchedule((current) => ({ ...current, pickup }))}
      />
      <DateTimeField
        label="Trả đồ"
        value={schedule.returnAt}
        min={minimumRentalReturnDateTime(schedule.pickup, now)}
        error={returnIssue}
        onChange={(returnAt) => setSchedule((current) => ({ ...current, returnAt }))}
      />
      <div className="cart-schedule-form-actions">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Hủy
        </Button>
        <Button type="submit" disabled={!ready}>
          Lưu lịch
        </Button>
      </div>
    </form>
  );
}
