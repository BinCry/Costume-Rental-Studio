import { expect, it } from 'vitest';
import { collectionLine } from '../src/utils/money-lines.ts';

const texts = (line) => line.parts?.map((part) => [part.label, part.amount, part.status]);

it('names the booking deposit and the balance still to collect', () => {
  const line = collectionLine('Tiền cọc', 1_000_000, 250_000, { advance: 250_000 });
  expect(line.status).toMatch(/^Còn thu 750\.000\sđ$/);
  expect(texts(line)).toEqual([
    ['Cọc giữ chỗ', 250_000, 'Đã thu đủ'],
    ['Cọc còn lại', 750_000, 'Chưa thu'],
  ]);
});

it('marks both deposit parts once everything is collected', () => {
  const line = collectionLine('Tiền cọc', 1_000_000, 1_000_000, { advance: 250_000 });
  expect(line.status).toBe('Đã thu đủ');
  expect(texts(line)).toEqual([
    ['Cọc giữ chỗ', 250_000, 'Đã thu đủ'],
    ['Cọc còn lại', 750_000, 'Đã thu đủ'],
  ]);
});

it('shows which part is waiting for an online payment', () => {
  const line = collectionLine('Tiền cọc', 1_000_000, 250_000, { advance: 250_000, pending: true });
  expect(texts(line)[1]).toEqual(['Cọc còn lại', 750_000, 'Chờ thanh toán online']);
});

it('asks for the booking deposit first', () => {
  const line = collectionLine('Tiền cọc', 1_000_000, 0, { advance: 250_000, pending: true });
  expect(texts(line)).toEqual([
    ['Cọc giữ chỗ', 250_000, 'Chờ thanh toán online'],
    ['Cọc còn lại', 750_000, 'Chưa thu'],
  ]);
});

it('does not ask for the balance of a cancelled order', () => {
  const line = collectionLine('Tiền cọc', 1_000_000, 250_000, { advance: 250_000, closed: true });
  expect(line.status).toMatch(/^Đã thu 250\.000\sđ$/);
  expect(texts(line)).toEqual([['Cọc giữ chỗ', 250_000, 'Đã thu đủ']]);
});

it('states the missing amount for any partly collected line', () => {
  expect(collectionLine('Tiền thuê', 700_000, 300_000).status).toMatch(/^Còn thu 400\.000\sđ$/);
  expect(collectionLine('Tiền thuê', 700_000, 0).status).toBe('Chưa thu');
  expect(collectionLine('Tiền cọc', 0, 0).status).toBe('Không có');
});

it('tells customers what they have paid, not what the studio collected', async () => {
  const { customerMoneyStatus } = await import('../src/utils/money-lines.ts');
  expect(
    ['Chưa thu', 'Đã thu đủ', 'Còn thu 400.000 đ', 'Không có'].map(customerMoneyStatus),
  ).toEqual(['Chưa trả', 'Đã trả đủ', 'Còn trả 400.000 đ', 'Không có']);
});
