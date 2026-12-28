import type { CustomerOrder } from '../fixtures/studio';

type HintOrder = Pick<
  CustomerOrder,
  | 'status'
  | 'pickup'
  | 'pickupAt'
  | 'due'
  | 'dueAt'
  | 'rental'
  | 'deposit'
  | 'rentalStatus'
  | 'depositStatus'
  | 'advanceDepositVnd'
  | 'refundStatus'
>;

const dayMs = 24 * 60 * 60 * 1000;

/** Whole days (rounded up) the rental is past its planned return time, or 0. */
function overdueDays(order: HintOrder, now: number) {
  if (order.status !== 'ACTIVE' || !order.dueAt) return 0;
  const late = now - new Date(order.dueAt).getTime();
  return late > 0 ? Math.ceil(late / dayMs) : 0;
}

/** Đơn chưa giao mà đã qua giờ nhận: không thể nhận đồ theo lịch cũ nữa. */
export function isPickupMissed(order: Pick<HintOrder, 'status' | 'pickupAt'>, now = Date.now()) {
  return (
    !!order.pickupAt &&
    ['PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(order.status) &&
    new Date(order.pickupAt).getTime() < now
  );
}

export function customerOrderBadge(order: HintOrder, now = Date.now()) {
  if (overdueDays(order, now) > 0) return 'Quá hạn trả';
  if (order.status === 'PENDING_DEPOSIT') return 'Cần đặt cọc';
  if (order.status === 'COMPLETED') return 'Có thể đánh giá';
  return undefined;
}

/** Pickup reminder that also says what is still to pay and where. */
function pickupStep(order: HintOrder) {
  const rentalPaid = order.rental <= 0 || order.rentalStatus === 'Đã thu đủ';
  const depositPaid = order.deposit <= 0 || order.depositStatus === 'Đã thu đủ';
  if (rentalPaid && depositPaid)
    return `Đã thanh toán đủ. Đến nhận đồ lúc ${order.pickup}, mang theo mã đơn.`;
  const received =
    order.advanceDepositVnd && order.depositStatus.startsWith('Còn thu')
      ? 'Studio đã nhận cọc giữ chỗ và giữ đồ cho bạn. Phần còn lại bạn trả sau.'
      : 'Studio đã giữ đồ cho bạn.';
  return `${received} Trả online ở mục Thanh toán hoặc trả tại quầy khi nhận đồ lúc ${order.pickup}. Nhớ mang theo mã đơn.`;
}

export function customerOrderNextStep(order: HintOrder, now = Date.now()) {
  if (isPickupMissed(order, now))
    return order.status === 'PENDING_CONFIRMATION'
      ? `Đã qua giờ nhận ${order.pickup} mà Studio chưa xác nhận. Nhắn Studio để dời lịch hoặc hủy yêu cầu.`
      : `Bạn đã lỡ giờ nhận ${order.pickup}. Nhắn Studio để giữ đơn hoặc hủy đơn.`;
  switch (order.status) {
    case 'DRAFT':
      return 'Hoàn tất yêu cầu thuê để Studio kiểm tra lịch.';
    case 'PENDING_CONFIRMATION':
      return 'Chờ Studio xác nhận; chưa cần thanh toán.';
    case 'CONFIRMED':
    case 'PREPARING':
      return pickupStep(order);
    case 'READY_FOR_PICKUP':
      return `Đồ đã sẵn sàng. ${pickupStep(order)}`;
    case 'ACTIVE': {
      const late = overdueDays(order, now);
      return late > 0
        ? `Đơn đã quá hạn trả ${late} ngày (hạn ${order.due}). Hãy trả đồ sớm nhất có thể; phụ phí trả trễ tính theo chính sách của đơn.`
        : 'Trả đồ trước hạn ghi trên đơn.';
    }
    case 'RETURN_INSPECTION':
      return 'Chờ Studio kiểm tra đồ và quyết toán cọc.';
    case 'COMPLETED':
    case 'CANCELLED':
      if (order.refundStatus === 'Đang xử lý') return 'Theo dõi khoản hoàn tiền.';
      if (order.refundStatus === 'Cần kiểm tra') return 'Nhắn Studio để hỏi về khoản hoàn.';
      return undefined;
    case 'REJECTED':
      if (order.refundStatus === 'Đang xử lý') return 'Xem lý do và theo dõi khoản hoàn tiền.';
      if (order.refundStatus === 'Cần kiểm tra')
        return 'Xem lý do và liên hệ Studio về khoản hoàn.';
      return 'Xem lý do bên dưới và chọn mẫu khác nếu cần.';
    case 'NO_SHOW':
      return 'Đơn đã đóng vì không đến nhận. Nhắn Studio nếu bạn có thắc mắc về phí.';
  }
}
