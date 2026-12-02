import { startsChatTimeGroup } from '../src/chat/chatTime.ts';

const { describe, expect, it } = globalThis;

describe('chat time markers', () => {
  it('labels the first visible message', () => {
    expect(startsChatTimeGroup('2026-12-02T03:00:00.000Z')).toBe(true);
  });

  it('starts a new group after 30 minutes of inactivity', () => {
    const previous = '2026-12-02T03:00:00.000Z';
    expect(startsChatTimeGroup('2026-12-02T03:29:59.000Z', previous)).toBe(false);
    expect(startsChatTimeGroup('2026-12-02T03:30:00.000Z', previous)).toBe(true);
  });

  it('uses the Vietnam calendar date for short exchanges around midnight', () => {
    expect(startsChatTimeGroup('2026-12-02T17:01:00.000Z', '2026-12-02T16:59:00.000Z')).toBe(true);
    expect(startsChatTimeGroup('2026-12-03T00:01:00.000Z', '2026-12-02T23:59:00.000Z')).toBe(false);
  });
});
