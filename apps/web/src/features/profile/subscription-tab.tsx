import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { PAYMENT_METHODS, type Plan, type SubscriptionRecord } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { InvoiceButton } from '../../components/common/subscription-invoice';
import {
  SubscriptionBadge,
  planFeatures,
  planPrice,
  subscriptionText,
  userLimit,
} from '../../components/common/subscription';
import { Badge } from '../../components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { formatDay, formatMoney } from '../../lib/format';
import { cn } from '../../lib/utils';
import { settingsService } from '../../services/settings.service';

const PAYMENT_COLUMNS: Column<SubscriptionRecord>[] = [
  {
    key: 'paid',
    sort: (r) => r.paidOn,
    header: 'Paid on',
    className: 'whitespace-nowrap',
    cell: (r) => formatDay(r.paidOn),
  },
  { key: 'plan', sort: (r) => r.planName, header: 'Plan', className: 'font-medium', cell: (r) => r.planName },
  {
    key: 'period',
    sort: (r) => r.periodFrom,
    header: 'Period',
    className: 'whitespace-nowrap',
    cell: (r) => `${formatDay(r.periodFrom)} to ${formatDay(r.periodTo)}`,
  },
  {
    key: 'method',
    sort: (r) => r.method,
    header: 'Paid by',
    cell: (r) => (r.method ? PAYMENT_METHODS[r.method] : '—'),
  },
  { key: 'reference', sort: (r) => r.reference, header: 'Reference', hideBelow: 'md', cell: (r) => r.reference ?? '—' },
  {
    key: 'invoice',
    sort: (r) => r.invoice?.invoiceNo,
    header: 'Invoice',
    cell: (r) => (r.invoice ? <InvoiceButton record={r} /> : '—'),
  },
  {
    key: 'amount',
    sort: (r) => r.amount,
    header: 'Amount (₹)',
    className: 'text-right tabular-nums',
    cell: (r) => formatMoney(r.amount ?? 0),
  },
];

function PlanCard({ plan, current }: { plan: Plan; current: boolean }) {
  return (
    <Card className={cn('flex flex-col p-4', current && 'border-primary ring-1 ring-primary')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{plan.name}</h3>
        {current ? <Badge tone="primary">Your plan</Badge> : null}
      </div>
      {plan.price !== null ? (
        <p className="mt-1 text-xl font-semibold tabular-nums text-primary">{planPrice(plan)}</p>
      ) : null}
      {plan.description ? <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p> : null}
      <ul className="mt-3 space-y-1.5 text-sm">
        {[userLimit(plan.maxUsers), ...planFeatures(plan)].map((f) => (
          <li key={f} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /> {f}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What this company pays for the ERP and until when. Payments are entered by the ERP provider, not here. */
export function SubscriptionTab() {
  const query = useQuery({ queryKey: ['settings', 'subscription'], queryFn: settingsService.subscription });
  const data = query.data;
  // A plan that is no longer sold is still shown to the company that has it.
  const plans = data ? [...data.plans, ...(data.plan && !data.plan.isActive ? [data.plan] : [])] : [];
  return (
    <div className="space-y-4">
      {query.isError ? (
        <ErrorState message={query.error.message} onRetry={() => query.refetch()} />
      ) : !data ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {data.plan?.name ?? 'No plan set'} <SubscriptionBadge status={data.subscription.status} />
                </CardTitle>
                <CardDescription>{subscriptionText(data.subscription)}</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  {data.plan && data.plan.price !== null ? (
                    <>
                      <dt className="text-muted-foreground">Price</dt>
                      <dd className="font-medium">{planPrice(data.plan)}</dd>
                    </>
                  ) : null}
                  <dt className="text-muted-foreground">Valid until</dt>
                  <dd className="font-medium">{formatDay(data.subscription.endsOn)}</dd>
                  <dt className="text-muted-foreground">Last payment</dt>
                  <dd className="font-medium">{formatDay(data.payments[0]?.paidOn)}</dd>
                  <dt className="text-muted-foreground">Active users</dt>
                  <dd className="font-medium">
                    {data.users.active}
                    {data.users.max === null ? '' : ` of ${data.users.max}`}
                  </dd>
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>How to renew or change your plan</CardTitle>
                <CardDescription>
                  Pay your ERP provider directly. The new date appears here once they record the payment.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.contact.instructions ? <p className="whitespace-pre-line">{data.contact.instructions}</p> : null}
                {[data.contact.name, data.contact.phone, data.contact.email].some(Boolean) ? (
                  <p className="font-medium">
                    {[data.contact.name, data.contact.phone, data.contact.email].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </div>
          {plans.length ? (
            <section aria-label="Plans" className="space-y-2">
              <h2 className="text-base font-semibold">Plans</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {plans.map((p) => (
                  <PlanCard key={p.id} plan={p} current={p.id === data.plan?.id} />
                ))}
              </div>
            </section>
          ) : null}
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            <DataTable
              caption="Subscription payments"
              columns={PAYMENT_COLUMNS}
              rows={data.payments}
              rowKey={(r) => r.id}
              emptyState={<EmptyState title="No payments recorded yet" />}
            />
          </Card>
        </>
      )}
    </div>
  );
}
