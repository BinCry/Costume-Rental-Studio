import type { QueueTask } from '../fixtures/types';

/** Approval requests belong only on the board of staff who are allowed to confirm orders. */
export function tasksForRole<T extends Pick<QueueTask, 'kind'>>(
  tasks: T[],
  { canConfirm }: { canConfirm: boolean },
) {
  return canConfirm ? tasks : tasks.filter((task) => task.kind !== 'pending');
}
