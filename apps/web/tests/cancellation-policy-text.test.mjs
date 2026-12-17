const { describe, expect, it } = globalThis;

const { cancellationPolicyText } = await import('../src/pages/rentalPolicyText.ts');

describe('cancellation policy shown before sending a rental request', () => {
  it('states the free window and the late fee from the quote', () => {
    expect(
      cancellationPolicyText({ freeCancelBeforeHours: 24, lateCancelFeePercent: 30 }, true),
    ).toBe(
      'Hủy trước giờ nhận ít nhất 24 giờ thì không mất phí. Hủy muộn hơn sau khi Studio đã xác nhận đơn, phí hủy là 30% tiền thuê, trừ vào số tiền bạn đã thanh toán.',
    );
  });

  it('says cancelling is free when the policy has no fee', () => {
    expect(
      cancellationPolicyText({ freeCancelBeforeHours: 24, lateCancelFeePercent: 0 }, true),
    ).toBe('Hủy đơn trước giờ nhận đồ không mất phí.');
  });

  it('uses the pickup time itself as the cutoff when there is no free window', () => {
    expect(
      cancellationPolicyText({ freeCancelBeforeHours: 0, lateCancelFeePercent: 20 }, true),
    ).toBe(
      'Hủy trước giờ nhận đồ thì không mất phí. Hủy muộn hơn sau khi Studio đã xác nhận đơn, phí hủy là 20% tiền thuê, trừ vào số tiền bạn đã thanh toán.',
    );
  });

  it('asks the customer to confirm with the studio when the quote has no cancellation data', () => {
    expect(cancellationPolicyText(undefined, true)).toBe(
      'Báo giá chưa có thông tin phí hủy. Hãy xác nhận với studio trước khi gửi yêu cầu.',
    );
  });
});
