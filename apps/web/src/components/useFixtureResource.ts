import { useCallback, useEffect, useState } from 'react';
import type { DemoScenario } from '../fixtures/types';

export function useFixtureResource<T>(
  scenario: DemoScenario,
  loader: (scenario: DemoScenario) => Promise<T>,
  contextKey = '',
  { keepDataOnRetry = false }: { keepDataOnRetry?: boolean } = {},
) {
  const [attempt, setAttempt] = useState(0);
  const [sessionRevision, setSessionRevision] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const scopeKey = JSON.stringify([scenario, contextKey, sessionRevision]);
  const key = `${scopeKey}:${attempt}`;
  const [state, setState] = useState<{ key: string; scopeKey: string; data?: T; error?: string }>({
    key: '',
    scopeKey: '',
  });
  useEffect(() => {
    if (scenario === 'loading') return;
    let active = true;
    loader(scenario)
      .then((data) => {
        if (active) setState({ key, scopeKey, data });
      })
      .catch((error: unknown) => {
        if (active)
          setState({
            key,
            scopeKey,
            error: error instanceof Error ? error.message : 'Không tải được dữ liệu.',
          });
      });
    return () => {
      active = false;
    };
  }, [scenario, loader, key, scopeKey]);
  useEffect(() => {
    const refreshAfterSessionChange = () => setSessionRevision((value) => value + 1);
    window.addEventListener('api-session-changed', refreshAfterSessionChange);
    return () => window.removeEventListener('api-session-changed', refreshAfterSessionChange);
  }, []);
  return {
    loading: scenario === 'loading' || state.key !== key,
    data:
      state.key === key || (keepDataOnRetry && state.scopeKey === scopeKey)
        ? state.data
        : undefined,
    error: state.key === key ? state.error : undefined,
    retry,
  };
}
