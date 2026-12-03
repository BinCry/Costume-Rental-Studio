import { useEffect } from 'react';

const chatPollIntervalMs = 3_000;

export function useChatPolling(
  load: ((signal: AbortSignal) => Promise<void>) | undefined,
  revision = 0,
) {
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let running = false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || running) return;
      window.clearTimeout(timer);
      running = true;
      try {
        await load(controller.signal);
      } finally {
        running = false;
        if (!controller.signal.aborted) {
          timer = window.setTimeout(() => void refresh(), chatPollIntervalMs);
        }
      }
    };
    const onVisible = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [load, revision]);
}
