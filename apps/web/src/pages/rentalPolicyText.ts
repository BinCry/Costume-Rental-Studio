interface CancellationTerms {
  freeCancelBeforeHours?: number;
  lateCancelFeePercent?: number;
}

/** Customer-facing summary of the cancellation rule the server applies to this quote. */
export function cancellationPolicyText(terms: CancellationTerms | undefined, apiMode: boolean) {
  const hours = terms?.freeCancelBeforeHours;
  const fee = terms?.lateCancelFeePercent;
  if (hours === undefined || fee === undefined) {
    return apiMode
      ? 'Báo giá chưa có thông tin phí hủy. Hãy xác nhận với studio trước khi gửi yêu cầu.'
      : 'Bản minh họa không mô phỏng phí hủy; studio cần xác nhận chính sách trước khi áp dụng.';
  }
  if (fee <= 0) return 'Hủy đơn trước giờ nhận đồ không mất phí.';
  const freeWindow =
    hours > 0
      ? `Hủy trước giờ nhận ít nhất ${hours} giờ thì không mất phí.`
      : 'Hủy trước giờ nhận đồ thì không mất phí.';
  return `${freeWindow} Hủy muộn hơn sau khi Studio đã xác nhận đơn, phí hủy là ${fee}% tiền thuê, trừ vào số tiền bạn đã thanh toán.`;
}
