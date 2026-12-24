export const toDateTimeLocal = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function rentalPeriodIssues(pickup: string, returnAt: string) {
  const start = Date.parse(pickup);
  const end = Date.parse(returnAt);
  const pickupIssue = !pickup
    ? undefined
    : !Number.isFinite(start)
      ? 'Thời điểm nhận không hợp lệ.'
      : start <= Date.now()
        ? 'Giờ nhận đã qua. Chọn giờ sau hiện tại.'
        : undefined;
  const returnIssue = !returnAt
    ? undefined
    : !Number.isFinite(end)
      ? 'Thời điểm trả không hợp lệ.'
      : end <= Date.now()
        ? 'Giờ trả đã qua. Chọn giờ sau hiện tại.'
        : pickup && end <= start
          ? 'Thời điểm trả phải sau thời điểm nhận.'
          : undefined;
  return { pickupIssue, returnIssue };
}
