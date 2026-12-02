import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiEnabled, branchDirectoryChanged, hasAccessToken, listBranches } from '../api/client';
import { branches as fixtureBranches } from '../fixtures/adapter';
import { customerBranches } from '../fixtures/studio';

type PublicBranches = Awaited<ReturnType<typeof listBranches>>;
const emptyBranches: PublicBranches = [];

export function useBranchDirectory() {
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision((value) => value + 1), []);
  const [result, setResult] = useState<{
    revision: number;
    items: PublicBranches;
    error: boolean;
  }>();

  useEffect(() => {
    if (!apiEnabled) return;
    const refreshFromOtherTab = (event: StorageEvent) => {
      if (event.key === branchDirectoryChanged) retry();
    };
    window.addEventListener(branchDirectoryChanged, retry);
    window.addEventListener('storage', refreshFromOtherTab);
    return () => {
      window.removeEventListener(branchDirectoryChanged, retry);
      window.removeEventListener('storage', refreshFromOtherTab);
    };
  }, [retry]);

  useEffect(() => {
    if (!apiEnabled) return;
    let active = true;
    void listBranches()
      .then((items) => {
        if (active) setResult({ revision, items, error: false });
      })
      .catch(() => {
        if (active) setResult({ revision, items: emptyBranches, error: true });
      });
    return () => {
      active = false;
    };
  }, [revision]);

  const items = result?.items ?? emptyBranches;
  const directory = useMemo(
    () => ({
      items,
      options: items.map((item) => item.name),
      addresses: Object.fromEntries(items.map((item) => [item.name, item.address?.trim() ?? ''])),
      ids: Object.fromEntries(items.map((item) => [item.name, item.id])),
    }),
    [items],
  );
  const currentResult = result?.revision === revision ? result : undefined;
  return {
    ...directory,
    ready: !apiEnabled || !!currentResult || result?.error === false,
    error: currentResult?.error ?? false,
    retry,
  };
}

export const BranchDirectoryContext = createContext<ReturnType<typeof useBranchDirectory> | null>(
  null,
);

/** Use the same active branches in the footer, working branch, and rental forms. */
export function useBranchOptions() {
  const directory = useContext(BranchDirectoryContext);
  if (!directory) throw new Error('Branch directory is missing');
  const useApi = apiEnabled && (hasAccessToken() || !import.meta.env.DEV);
  return {
    options: useApi ? directory.options : fixtureBranches,
    addresses: useApi
      ? directory.addresses
      : Object.fromEntries(customerBranches.map((branch) => [branch.name, branch.address])),
    ready: !useApi || directory.ready,
    error: useApi && directory.error,
    retry: directory.retry,
  };
}
