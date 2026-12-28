const { describe, expect, it } = globalThis;

const { customerOrderBadge, customerOrderNextStep } =
  await import('../src/pages/customerOrderHints.ts');

const now = new Date('2026-12-18T05:00:00.000Z').getTime();
const active = {
  status: 'ACTIVE',
  pickup: '29/11/2026 00:00',
  pickupAt: '2026-11-28T17:00:00.000Z',
  due: '01/12/2026 00:00',
  dueAt: '2026-11-30T17:00:00.000Z',
};

describe('customer view of paying for a confirmed order', () => {
  const confirmed = {
    status: 'CONFIRMED',
    pickup: '20/12/2026 10:00',
    pickupAt: '2026-12-20T03:00:00.000Z',
    rental: 700_000,
    deposit: 1_000_000,
    rentalStatus: 'Chưa thu',
    depositStatus: 'Chưa thu',
  };

  it('says how to pay once the studio confirms a request', () => {
    for (const status of ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'])
      expect(customerOrderNextStep({ ...confirmed, status }, now)).toMatch(
        /Trả online ở mục Thanh toán hoặc trả tại quầy khi nhận đồ lúc 20\/12\/2026 10:00/,
      );
  });

  it('does not ask again for an advance deposit that was already paid', () => {
    const hint = customerOrderNextStep(
      { ...confirmed, advanceDepositVnd: 250_000, depositStatus: 'Còn thu 750.000 đ' },
      now,
    );
    expect(hint).toContain('Studio đã nhận cọc giữ chỗ');
    expect(hint).not.toContain('250.000');
  });

  it('stops mentioning payment when everything is paid', () => {
    const hint = customerOrderNextStep(
      { ...confirmed, rentalStatus: 'Đã thu đủ', depositStatus: 'Đã thu đủ' },
      now,
    );
    expect(hint).toBe('Đã thanh toán đủ. Đến nhận đồ lúc 20/12/2026 10:00, mang theo mã đơn.');
  });
});

describe('customer view of a rental that is past its return time', () => {
  it('warns that the order is overdue and by how many days', () => {
    expect(customerOrderNextStep(active, now)).toBe(
      'Đơn đã quá hạn trả 18 ngày (hạn 01/12/2026 00:00). Hãy trả đồ sớm nhất có thể; phụ phí trả trễ tính theo chính sách của đơn.',
    );
    expect(customerOrderBadge(active, now)).toBe('Quá hạn trả');
  });

  it('keeps the usual reminder before the return time', () => {
    const before = new Date('2026-11-30T10:00:00.000Z').getTime();
    expect(customerOrderNextStep(active, before)).toBe('Trả đồ trước hạn ghi trên đơn.');
    expect(customerOrderBadge(active, before)).toBeUndefined();
  });
});
