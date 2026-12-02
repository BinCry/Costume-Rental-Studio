import { formatVietnamDate } from '../utils/date-format';

const timeMarkerGap = 30 * 60 * 1000;

export function startsChatTimeGroup(sentAt: string, previousSentAt?: string) {
  return (
    !previousSentAt ||
    Date.parse(sentAt) - Date.parse(previousSentAt) >= timeMarkerGap ||
    formatVietnamDate(sentAt) !== formatVietnamDate(previousSentAt)
  );
}
