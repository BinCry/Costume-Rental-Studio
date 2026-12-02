import { useEffect } from 'react';

export function useChatPolling(
  load: ((signal: AbortSignal) => Promise<void>) | undefined,
  delay: number,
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
        if (!controller.signal.aborted) timer = window.setTimeout(() => void refresh(), delay);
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
  }, [load, delay, revision]);
}
