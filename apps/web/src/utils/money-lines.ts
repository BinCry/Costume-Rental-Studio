import { money } from '../components/support';
import type { MoneyLine } from '../fixtures/types';

/**
 * Trạng thái một khoản phải thu, luôn nêu rõ số còn thiếu. Tiền cọc của đơn đặt online gồm
 * hai phần: cọc giữ chỗ trả trước và cọc còn lại trả khi nhận đồ.
 */
export function collectionLine(
  label: string,
  due: number,
  paid: number,
  { pending = false, advance = 0, closed = false } = {},
): MoneyLine {
  const remaining = Math.max(0, due - paid);
  const state = (missing: number, received: number): Pick<MoneyLine, 'status' | 'tone'> => {
    if (missing <= 0) return { status: 'Đã thu đủ', tone: 'success' };
    if (closed)
      return received > 0
        ? { status: `Đã thu ${money(received)}`, tone: 'info' }
        : { status: 'Chưa thu', tone: 'neutral' };
    if (pending) return { status: 'Chờ thanh toán online', tone: 'warning' };
    if (received > 0) return { status: `Còn thu ${money(missing)}`, tone: 'warning' };
    return { status: 'Chưa thu', tone: 'neutral' };
  };
  const line = {
    label,
    amount: due,
    ...(due > 0 || pending
      ? state(due > 0 ? remaining : 1, paid)
      : { status: 'Không có', tone: 'neutral' as const }),
  };
  // Đơn đóng trước khi nhận đồ thì không phải thu phần cọc nào nữa.
  if (advance <= 0 || advance >= due || (closed && paid < advance)) return line;
  const advancePaid = paid >= advance;
  const parts: MoneyLine[] = [
    {
      label: 'Cọc giữ chỗ',
      amount: advance,
      ...state(Math.max(0, advance - paid), Math.min(paid, advance)),
    },
  ];
  if (!closed || remaining === 0)
    parts.push({
      label: 'Cọc còn lại',
      amount: due - advance,
      ...(advancePaid
        ? state(remaining, paid - advance)
        : { status: 'Chưa thu', tone: 'neutral' as const }),
    });
  return { ...line, parts };
}

/** Staff see what the studio collects; customers see what they have paid. */
export function customerMoneyStatus(status: string) {
  return status.replace('thu', 'trả');
}
