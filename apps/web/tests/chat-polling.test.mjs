const { expect, it } = globalThis;

it('steps the poll delay by outcome', async () => {
  const { nextPollStep, chatPollSteps } = await import('../src/chat/useChatPolling.ts');
  expect(chatPollSteps).toEqual([1000, 2000, 5000, 10000]);
  expect(nextPollStep(2, 'changed')).toBe(0);
  expect(nextPollStep(0, 'unchanged')).toBe(1);
  expect(nextPollStep(1, 'unchanged')).toBe(2);
  expect(nextPollStep(3, 'unchanged')).toBe(3);
  expect(nextPollStep(0, 'failed')).toBe(3);
});
