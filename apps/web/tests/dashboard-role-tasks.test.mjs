const { describe, expect, it } = globalThis;

const { tasksForRole } = await import('../src/pages/dashboardTasks.ts');

const tasks = [
  { id: 'a', kind: 'pending' },
  { id: 'b', kind: 'handover' },
  { id: 'c', kind: 'return' },
  { id: 'd', kind: 'overdue' },
];

describe('work board tasks by role', () => {
  it('keeps approval requests for staff who can confirm orders', () => {
    expect(tasksForRole(tasks, { canConfirm: true }).map((task) => task.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('hides approval requests from staff who cannot confirm orders', () => {
    expect(tasksForRole(tasks, { canConfirm: false }).map((task) => task.id)).toEqual([
      'b',
      'c',
      'd',
    ]);
  });
});
