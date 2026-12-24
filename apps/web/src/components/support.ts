import type { OrderStatus, Tone } from '../fixtures/types';

// The no-break space keeps "đ" on the same line as the amount.
export const money = (value: number) => `${new Intl.NumberFormat('vi-VN').format(value)}\u00a0đ`;

const letterSizes = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL'];

/** Letter sizes from small to large, then numeric sizes, then anything else by name. */
export function compareSizes(left: string, right: string) {
  const rank = (size: string) => {
    const letter = letterSizes.indexOf(size.trim().toUpperCase());
    if (letter >= 0) return letter;
    return /^\d/.test(size.trim()) ? letterSizes.length : letterSizes.length + 1;
  };
  return rank(left) - rank(right) || left.localeCompare(right, 'vi', { numeric: true });
}

export function returnConditionLabel(conditionIn: string | null | undefined) {
  const labels: Record<string, string> = {
    NEW: 'Như mới',
    GOOD: 'Tốt',
    FAIR: 'Trầy xước nhẹ',
    POOR: 'Hư hỏng nhẹ, sửa được',
    DAMAGED: 'Hư hỏng nặng',
  };
  return conditionIn ? (labels[conditionIn] ?? 'Chưa ghi nhận') : 'Chưa ghi nhận';
}

export function defaultRentalDate(daysFromToday: number) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  date.setHours(10, 0, 0, 0);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Counter rentals start now: round up to the next 5 minutes, at least 1 minute ahead. */
/** Mã khách cũ dạng `CUS-<uuid>` quá dài để đọc: hiển thị 8 ký tự đầu, giữ nguyên mã mới `KH-…`. */
export function displayCustomerCode(code: string) {
  const legacy = /^CUS-([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(code);
  return legacy ? `CUS-${legacy[1].toUpperCase()}` : code;
}

export function counterRentalPeriod(rentalDays = 2, now = new Date()) {
  // API yêu cầu giờ nhận ở tương lai và chặn giao trước giờ nhận: lấy phút kế tiếp để khách
  // tại quầy chỉ phải chờ tối đa khoảng một phút, thay vì làm tròn lên bội số 5 phút.
  const pickup = new Date(now.getTime() + 60_000);
  pickup.setSeconds(0, 0);
  const due = new Date(pickup);
  due.setDate(due.getDate() + rentalDays);
  const pad = (value: number) => String(value).padStart(2, '0');
  const local = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return { pickup: local(pickup), returnAt: local(due) };
}

export const orderStatus: Record<OrderStatus, { text: string; tone: Tone }> = {
  DRAFT: { text: 'Bản nháp', tone: 'neutral' },
  PENDING_CONFIRMATION: { text: 'Chờ studio xác nhận', tone: 'warning' },
  PENDING_DEPOSIT: { text: 'Chờ đặt cọc', tone: 'warning' },
  CONFIRMED: { text: 'Đã xác nhận', tone: 'success' },
  PREPARING: { text: 'Đang chuẩn bị', tone: 'info' },
  READY_FOR_PICKUP: { text: 'Sẵn sàng nhận', tone: 'info' },
  ACTIVE: { text: 'Đang thuê', tone: 'info' },
  RETURN_INSPECTION: { text: 'Studio đang kiểm tra đồ', tone: 'warning' },
  COMPLETED: { text: 'Hoàn tất', tone: 'success' },
  REJECTED: { text: 'Studio từ chối', tone: 'danger' },
  CANCELLED: { text: 'Đã hủy', tone: 'neutral' },
  NO_SHOW: { text: 'Không đến nhận', tone: 'warning' },
};

/** Nhãn trạng thái đơn cho nhân viên: cùng trạng thái nhưng gọi theo việc của studio. */
export const staffOrderStatus: Record<OrderStatus, { text: string; tone: Tone }> = {
  ...orderStatus,
  PENDING_CONFIRMATION: { text: 'Chờ xác nhận', tone: 'warning' },
  READY_FOR_PICKUP: { text: 'Sẵn sàng giao', tone: 'info' },
  RETURN_INSPECTION: { text: 'Đang kiểm tra đồ trả', tone: 'warning' },
  REJECTED: { text: 'Đã từ chối', tone: 'danger' },
};

/** "Tuxedo Midnight × 2, Áo dài Sen Việt" instead of repeating a model name. */
export function groupCostumeNames(names: string[]) {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} × ${count}` : name)).join(', ');
}

export function overdueDays(dueAt: number, now = Date.now()) {
  return Math.max(1, Math.ceil((now - dueAt) / 86_400_000));
}
