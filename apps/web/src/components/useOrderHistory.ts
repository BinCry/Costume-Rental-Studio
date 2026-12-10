import { useEffect, useState } from 'react';
import { apiEnabled, hasAccessToken, listOrderHistory } from '../api/client';

/** Tải lịch sử đơn từ API thật; ở chế độ mẫu dùng lịch sử có sẵn. */
export function useOrderHistory(orderCode: string | undefined, fallback: string[]) {
  const [loaded, setLoaded] = useState<{ orderCode: string; items: string[] }>();
  const realApiMode = apiEnabled && hasAccessToken();
  useEffect(() => {
    if (!orderCode || !realApiMode) return;
    let active = true;
    void listOrderHistory(orderCode)
      .then((items) => {
        if (active) setLoaded({ orderCode, items });
      })
      .catch(() => {
        if (active) setLoaded({ orderCode, items: [] });
      });
    return () => {
      active = false;
    };
  }, [orderCode, realApiMode]);
  if (!realApiMode) return fallback;
  return loaded && loaded.orderCode === orderCode && loaded.items.length ? loaded.items : fallback;
}
