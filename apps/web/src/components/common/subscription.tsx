import { SUBSCRIPTION_STATUSES, type Plan, type SubscriptionState, type SubscriptionStatus } from '@akshar/shared';
import { formatDay, formatMoney } from '../../lib/format';
import { Badge, type BadgeProps } from '../ui/badge';

const TONES: Record<SubscriptionStatus, BadgeProps['tone']> = {
  open: 'neutral',
  active: 'success',
  ending: 'warning',
  grace: 'danger',
  expired: 'danger',
};

export function SubscriptionBadge({ status }: { status: SubscriptionStatus }) {
  return <Badge tone={TONES[status]}>{SUBSCRIPTION_STATUSES[status]}</Badge>;
}

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

/** One sentence on where a subscription stands, e.g. "Valid until 25-12-2027 (364 days left)". */
export function subscriptionText(s: SubscriptionState): string {
  const end = formatDay(s.endsOn);
  switch (s.status) {
    case 'open':
      return 'No end date has been set';
    case 'active':
    case 'ending':
      return s.daysLeft === 0 ? 'Ends today' : `Valid until ${end} (${days(s.daysLeft!)} left)`;
    case 'grace':
      return `Ended on ${end}. The ERP keeps working until ${formatDay(s.accessUntil)}`;
    case 'expired':
      return `Ended on ${end}`;
  }
}

export const planPeriod = (months: number) =>
  months === 1 ? 'month' : months === 12 ? 'year' : months % 12 === 0 ? `${months / 12} years` : `${months} months`;

/** Null when the plan has no price to show. */
export const planPrice = (plan: Plan) =>
  plan.price === null ? null : `₹ ${formatMoney(plan.price)} / ${planPeriod(plan.months)}`;

export const userLimit = (max: number | null) =>
  max === null ? 'Unlimited users' : `Up to ${days(max).replace('day', 'user')}`;

export const planFeatures = (plan: Plan) => (plan.features ?? '').split('\n').filter((f) => f.trim());
