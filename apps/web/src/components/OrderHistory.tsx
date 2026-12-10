import type { ReactNode } from 'react';
import { useOrderHistory } from './useOrderHistory';

export function OrderHistory({
  orderCode,
  fallback,
  children,
}: {
  orderCode: string;
  fallback: string[];
  children: (items: string[]) => ReactNode;
}) {
  return <>{children(useOrderHistory(orderCode, fallback))}</>;
}
