const { expect, it } = globalThis;

it('steps the poll delay by outcome', async () => {
  const { nextPollStep, chatPollSteps } = await import('../src/chat/useChatPolling.ts');
  // Bậc chậm nhất không vượt nhịp cố định 3 giây cũ: im lặng lâu cũng không chậm hơn trước.
  expect(chatPollSteps).toEqual([1000, 2000, 3000]);
  expect(nextPollStep(2, 'changed')).toBe(0);
  expect(nextPollStep(0, 'unchanged')).toBe(1);
  expect(nextPollStep(1, 'unchanged')).toBe(2);
  expect(nextPollStep(2, 'unchanged')).toBe(2);
  expect(nextPollStep(0, 'failed')).toBe(2);
});

it('treats a reset or a different query as a change even when the data is identical', async () => {
  const { createPollSnapshot } = await import('../src/chat/useChatPolling.ts');
  const snapshot = createPollSnapshot();
  const empty = { items: [], pagination: { page: 1, totalPages: 1 } };
  expect(snapshot.update('q1|false|1', empty)).toBe(true);
  expect(snapshot.update('q1|false|1', empty)).toBe(false);
  expect(snapshot.update('q1|true|1', empty)).toBe(true);
  snapshot.reset();
  expect(snapshot.update('q1|true|1', empty)).toBe(true);
});
