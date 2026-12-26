import { CalendarX2, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/use-auth';
import { formatDay } from '../../lib/format';
import { subscriptionText } from '../common/subscription';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

const BILLING = '/profile?tab=billing';
/** The API keeps these open after a subscription has ended. */
const OPEN_PATHS = ['/profile', '/settings'];

export function useSubscriptionEnded(pathname: string): boolean {
  const { admin } = useAuth();
  return admin?.company?.subscription.status === 'expired' && !OPEN_PATHS.includes(pathname);
}

/** Reminds those who look after billing. Everyone else can do nothing about it, so they are not bothered. */
export function SubscriptionNotice() {
  const { admin, can } = useAuth();
  const subscription = admin?.company?.subscription;
  if (!subscription || !can('subscription.view') || !['ending', 'grace'].includes(subscription.status)) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200 lg:px-5"
    >
      <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
      <span>ERP subscription: {subscriptionText(subscription)}.</span>
      <Link to={BILLING} className="font-semibold underline underline-offset-2">
        View plan and renew
      </Link>
    </div>
  );
}

export function SubscriptionEnded() {
  const { admin, can } = useAuth();
  return (
    <Card className="mx-auto mt-10 flex max-w-lg flex-col items-center gap-3 p-8 text-center">
      <CalendarX2 className="size-10 text-destructive" aria-hidden="true" />
      <h1 className="text-xl font-semibold">The ERP subscription has ended</h1>
      <p className="text-sm text-muted-foreground">
        It ended on {formatDay(admin?.company.subscription.endsOn)}. All your data is safe and will be available again
        as soon as the subscription is renewed.
      </p>
      {can('subscription.view') ? (
        <Button asChild>
          <Link to={BILLING}>View plan and renew</Link>
        </Button>
      ) : (
        <p className="text-sm font-medium">Please ask your ERP administrator to renew it.</p>
      )}
    </Card>
  );
}
