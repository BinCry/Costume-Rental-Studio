import { policyEffectiveState } from '../src/utils/policy-status.ts';

const { describe, expect, it } = globalThis;

describe('policyEffectiveState', () => {
  const now = Date.parse('2026-11-30T12:00:00.000Z');

  it('keeps the existing policy current until its scheduled end', () => {
    expect(policyEffectiveState({ from: '2026-10-14', to: '2099-12-31' }, now)).toBe('current');
  });

  it('marks a policy with a future start as upcoming', () => {
    expect(policyEffectiveState({ from: '2099-12-31' }, now)).toBe('upcoming');
  });

  it('marks a policy as history after its effective end', () => {
    expect(policyEffectiveState({ from: '2025-01-01', to: '2026-10-14' }, now)).toBe('history');
  });
});
