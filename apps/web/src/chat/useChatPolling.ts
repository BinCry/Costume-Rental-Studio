import { useEffect } from 'react';

/** Kết quả một lần hỏi: có gì mới, không đổi, hay lỗi. */
export type PollOutcome = 'changed' | 'unchanged' | 'failed';

/**
 * Nhịp hỏi (ms): nhanh khi đang nhắn qua lại, giãn dần khi im lặng. Bậc chậm nhất giữ bằng nhịp
 * cố định 3 giây trước đây để tin đầu tiên sau lúc im lặng không đến chậm hơn.
 */
export const chatPollSteps = [1000, 2000, 3000] as const;

const slowestStep = chatPollSteps.length - 1;

/** Bậc nhịp kế tiếp: có tin mới thì về nhanh nhất, im lặng thì giãn một bậc, lỗi thì chậm nhất. */
export function nextPollStep(step: number, outcome: PollOutcome): number {
  if (outcome === 'changed') return 0;
  if (outcome === 'failed') return slowestStep;
  return Math.min(step + 1, slowestStep);
}

/**
 * Nhớ dữ liệu lần hỏi trước để biết có gì mới. Khóa (bộ lọc, trang…) là một phần của ảnh chụp,
 * nên đổi bộ lọc luôn tính là đổi; gọi `reset` khi màn hình vừa xóa dữ liệu đang hiện.
 */
export function createPollSnapshot() {
  let last = '';
  return {
    update(key: string, data: unknown) {
      const next = `${key}\n${JSON.stringify(data)}`;
      if (next === last) return false;
      last = next;
      return true;
    },
    reset() {
      last = '';
    },
  };
}

export function useChatPolling(
  load: ((signal: AbortSignal) => Promise<PollOutcome>) | undefined,
  revision = 0,
) {
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let running = false;
    let step = 0;
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || running) return;
      window.clearTimeout(timer);
      running = true;
      let outcome: PollOutcome;
      try {
        outcome = await load(controller.signal);
      } catch {
        outcome = 'failed';
      } finally {
        running = false;
      }
      if (controller.signal.aborted) return;
      step = nextPollStep(step, outcome);
      timer = window.setTimeout(() => void refresh(), chatPollSteps[step]);
    };
    // Quay lại tab hoặc có mạng lại: hỏi ngay và về nhịp nhanh nhất.
    const wake = () => {
      step = 0;
      void refresh();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [load, revision]);
}
