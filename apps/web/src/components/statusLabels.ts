import type { Unit, UnitBlock } from '../fixtures/studio';

export const unitStatusLabels: Record<Unit['status'], string> = {
  INBOUND: 'Chờ nhập',
  READY: 'Sẵn sàng',
  CLEANING: 'Đang vệ sinh',
  REPAIR: 'Đang sửa',
  IN_TRANSFER: 'Đang điều chuyển',
  RETIRED: 'Ngừng sử dụng',
};
export const blockTypeLabels: Record<UnitBlock['type'], string> = {
  CLEANING: 'vệ sinh',
  REPAIR: 'sửa chữa',
  INSPECTION: 'kiểm tra',
  ALTERATION: 'chỉnh sửa',
  INTERNAL_USE: 'sử dụng nội bộ',
  MANUAL: 'chặn lịch thủ công',
  OTHER: 'khác',
};
export const conditionLabels: Record<string, string> = {
  GOOD: 'Tốt',
  FAIR: 'Trầy xước nhẹ',
  DAMAGED: 'Hư hỏng nặng',
  POOR: 'Hư hỏng nhẹ, sửa được',
  UNINSPECTED: 'Chưa kiểm tra',
  NEW: 'Như mới',
};
export const blockStatusLabels: Record<UnitBlock['status'], string> = {
  PLANNED: 'Đã lên lịch',
  IN_PROGRESS: 'Đang thực hiện',
  COMPLETED: 'Đã hoàn tất',
  CANCELLED: 'Đã hủy',
};

const colorNames: Record<string, string> = {
  BLACK: 'Đen',
  WHITE: 'Trắng',
  RED: 'Đỏ',
  BLUE: 'Xanh lam',
  NAVY: 'Xanh navy',
  GREEN: 'Xanh lá',
  YELLOW: 'Vàng',
  GOLD: 'Vàng ánh kim',
  SILVER: 'Bạc',
  PINK: 'Hồng',
  PURPLE: 'Tím',
  ORANGE: 'Cam',
  BROWN: 'Nâu',
  BEIGE: 'Be',
  CREAM: 'Kem',
  GREY: 'Xám',
  GRAY: 'Xám',
  IVORY: 'Trắng ngà',
};
/** Capitalises the first letter, for labels shown on their own (table cells, chips). */
export function labelCase(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase('vi') + text.slice(1) : text;
}
/**
 * Mã màu lưu trong hệ thống (RED, BLACK) → tên màu tiếng Việt để hiển thị.
 * Tên nhập toàn chữ hoa (HỒNG NHẠT) → Hồng nhạt. Mã có số giữ nguyên.
 */
export function colorLabel(code: string | null | undefined): string {
  if (!code) return '';
  const name = code.trim();
  const known = colorNames[name.toUpperCase()];
  if (known) return known;
  const allCaps = !/\d/.test(name) && name === name.toLocaleUpperCase('vi');
  return allCaps ? labelCase(name.toLocaleLowerCase('vi')) : code;
}

/** Lịch xử lý đã qua giờ kết thúc mà chưa ai bấm bắt đầu/hoàn tất: cần nhắc kho. */
export function blockOverdueLabel(
  block: { status: string; until: string },
  now = Date.now(),
): string | undefined {
  const until = Date.parse(block.until);
  if (!Number.isFinite(until) || until >= now) return undefined;
  if (block.status === 'PLANNED') return 'Quá giờ, chưa bắt đầu';
  if (block.status === 'IN_PROGRESS') return 'Quá giờ kết thúc, chưa hoàn tất';
  return undefined;
}
