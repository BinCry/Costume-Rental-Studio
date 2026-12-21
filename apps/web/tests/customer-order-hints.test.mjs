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
