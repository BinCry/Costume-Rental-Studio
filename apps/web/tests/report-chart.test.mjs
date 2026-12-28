import { describe, expect, it } from 'vitest';
import {
  chartLabelIndexes,
  compactMoney,
  fillRevenuePeriods,
  reportPeriodLabel,
} from '../src/utils/report-chart.ts';

describe('nhãn trục biểu đồ doanh thu', () => {
  it('ghi nhãn cho mọi cột khi đủ chỗ', () => {
    expect([...chartLabelIndexes(4, 182, 88)]).toEqual([0, 1, 2, 3]);
    expect([...chartLabelIndexes(1, 728, 88)]).toEqual([0]);
  });

  it('khi chật thì bỏ bớt nhãn cách đều, không chồng nhau và luôn giữ cột mới nhất', () => {
    const step = 728 / 90;
    const indexes = [...chartLabelIndexes(90, step, 88)];
    expect(indexes.at(-1)).toBe(89);
    expect(indexes.length).toBeGreaterThan(3);
    const gaps = indexes.slice(1).map((value, i) => value - indexes[i]);
    expect(new Set(gaps).size).toBe(1);
    expect(gaps[0] * step).toBeGreaterThanOrEqual(88);
  });

  it('không có cột thì không có nhãn', () => {
    expect(chartLabelIndexes(0, 0, 88).size).toBe(0);
  });
});

describe('mốc trục tiền', () => {
  it('giữ đúng giá trị mốc giữa', () => {
    expect(compactMoney(1_250_000)).toBe('1,25 tr');
    expect(compactMoney(2_500_000)).toBe('2,5 tr');
    expect(compactMoney(375_000)).toBe('375k');
    expect(compactMoney(12_500)).toBe('12,5k');
    expect(compactMoney(0)).toBe('0');
  });
});

describe('mốc thời gian', () => {
  it('ghi tuần bằng khoảng ngày, không phải một ngày', () => {
    expect(reportPeriodLabel('2026-10-05', 'week')).toBe('05/10 – 11/10');
    expect(reportPeriodLabel('2026-12-28', 'week', true)).toBe('Tuần 28/12 – 03/01/2027');
    expect(reportPeriodLabel('2026-10-05', 'day')).toBe('05/10/2026');
    expect(reportPeriodLabel('2026-10', 'month', true)).toBe('Tháng 10/2026');
  });

  it('giữ chỗ cho tuần không có doanh thu', () => {
    const weeks = fillRevenuePeriods(
      [
        { period: '2026-10-05', rentalVnd: 1_100_000 },
        { period: '2026-10-26', rentalVnd: 700_000 },
      ],
      'week',
      '2026-10-07',
      '2026-11-02',
    );
    expect(weeks).toEqual([
      { period: '2026-10-05', rentalVnd: 1_100_000 },
      { period: '2026-10-12', rentalVnd: 0 },
      { period: '2026-10-19', rentalVnd: 0 },
      { period: '2026-10-26', rentalVnd: 700_000 },
      { period: '2026-11-02', rentalVnd: 0 },
    ]);
  });

  it('bù ngày và tháng, để trống khi cả kỳ không có doanh thu', () => {
    const point = [{ period: '2026-11', rentalVnd: 5 }];
    expect(
      fillRevenuePeriods(point, 'month', '2026-10-31', '2027-01-01').map(({ period }) => period),
    ).toEqual(['2026-10', '2026-11', '2026-12', '2027-01']);
    expect(
      fillRevenuePeriods(
        [{ period: '2026-10-02', rentalVnd: 5 }],
        'day',
        '2026-10-01',
        '2026-10-03',
      ),
    ).toHaveLength(3);
    expect(fillRevenuePeriods([], 'day', '2026-10-01', '2026-10-03')).toEqual([]);
  });
});
