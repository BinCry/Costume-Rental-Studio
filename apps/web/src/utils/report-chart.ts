export function compactMoney(value: number) {
  if (value >= 1_000_000)
    return `${(value / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tr`;
  if (value >= 1_000)
    return `${(value / 1_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}k`;
  return value.toLocaleString('vi-VN');
}

/** Labels every bar that fits; when crowded, keeps an even stride ending at the latest bar. */
export function chartLabelIndexes(count: number, step: number, minGap: number) {
  const stride = Math.max(1, Math.ceil(minGap / step));
  const indexes = new Set<number>();
  for (let index = count > 0 ? (count - 1) % stride : 0; index < count; index += stride)
    indexes.add(index);
  return indexes;
}

export type ReportGroup = 'day' | 'week' | 'month';

function shiftDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Bucket key as the API writes it: the day, the week's Monday, or the month. */
function bucketOf(day: string, group: ReportGroup) {
  if (group === 'month') return day.slice(0, 7);
  if (group === 'day') return day;
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay() || 7;
  return shiftDays(day, 1 - weekday);
}

/** Adds the periods without revenue so the time axis is even and gaps stay visible. */
export function fillRevenuePeriods(
  points: { period: string; rentalVnd: number }[],
  group: ReportGroup,
  from: string,
  to: string,
) {
  if (!points.length || !(from <= to)) return points;
  const filled = new Map<string, number>();
  for (let day = from; day <= to; day = shiftDays(day, 1)) filled.set(bucketOf(day, group), 0);
  for (const point of points) filled.set(point.period, point.rentalVnd);
  return [...filled]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([period, rentalVnd]) => ({ period, rentalVnd }));
}

/** Axis text is short; the full text also names the week and its year. */
export function reportPeriodLabel(period: string, group: ReportGroup, full = false) {
  if (group === 'month')
    return `${full ? 'Tháng ' : ''}${period.slice(5, 7)}/${period.slice(0, 4)}`;
  const dayMonth = (value: string) => `${value.slice(8, 10)}/${value.slice(5, 7)}`;
  if (group === 'day') return `${dayMonth(period)}/${period.slice(0, 4)}`;
  const end = shiftDays(period, 6);
  const range = `${dayMonth(period)} – ${dayMonth(end)}`;
  return full ? `Tuần ${range}/${end.slice(0, 4)}` : range;
}
