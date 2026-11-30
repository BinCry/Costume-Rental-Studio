import type { Policy } from '../fixtures/studio';

export type PolicyEffectiveState = 'upcoming' | 'current' | 'history';

function utcStartOfDate(value: string) {
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) ? timestamp : Number.NaN;
}

export function policyEffectiveState(
  policy: Pick<Policy, 'from' | 'to'>,
  now = Date.now(),
): PolicyEffectiveState {
  const startsAt = utcStartOfDate(policy.from);
  if (!Number.isFinite(startsAt)) return 'history';
  if (startsAt > now) return 'upcoming';
  if (policy.to) {
    const endsAt = utcStartOfDate(policy.to);
    if (Number.isFinite(endsAt) && endsAt <= now) return 'history';
  }
  return 'current';
}
