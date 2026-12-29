import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IndianRupee, KeyRound, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { GST_STATES, PAYMENT_METHODS, type CompanyOwner, type MasterRecord } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { StatusBadge } from '../../components/common/status-badge';
import { InvoiceButton } from '../../components/common/subscription-invoice';
import { subscriptionText } from '../../components/common/subscription';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { formatDateTime, formatDay, formatMoney } from '../../lib/format';
import { cn } from '../../lib/utils';
import { masterService } from '../../services/master.service';
import { CompanyStatus } from './companies-page';
import {
  AddOwnerDialog,
  CancelRecordDialog,
  ChangeSubscriptionDialog,
  EditCompanyDialog,
  OwnerPasswordDialog,
  PaymentDialog,
  StopAccessDialog,
} from './master-forms';

type Open =
  | { dialog: 'payment' | 'change' | 'edit' | 'stop' | 'restore' | 'owner' }
  | { dialog: 'password' | 'block'; owner: CompanyOwner }
  | { dialog: 'cancel'; record: MasterRecord };

export function CompanyPage() {
  const { companyId = '' } = useParams();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const query = useQuery({
    queryKey: ['master', 'companies', companyId],
    queryFn: () => masterService.company(companyId),
  });
  const act = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      toast.success('Saved');
      close();
      return queryClient.invalidateQueries({ queryKey: ['master'] });
    },
    onError: (err) => toast.error(err.message),
  });

  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  if (!query.data) return <LoadingSkeleton rows={6} />;
  const c = query.data;
  const setOwner = (owner: CompanyOwner, status: CompanyOwner['status']) =>
    act.mutate(() => masterService.setOwnerStatus(c.id, owner.id, status));

  const ownerColumns: Column<CompanyOwner>[] = [
    {
      key: 'name',
      sort: (o) => o.fullName,
      header: 'Owner',
      cell: (o) => (
        <>
          <span className="font-medium">{o.fullName}</span>
          <span className="block text-xs text-muted-foreground">{[o.email, o.phone].filter(Boolean).join(' · ')}</span>
        </>
      ),
    },
    { key: 'status', sort: (o) => o.status, header: 'Sign-in', cell: (o) => <StatusBadge status={o.status} /> },
    {
      key: 'last',
      sort: (o) => o.lastLoginAt,
      header: 'Last sign-in',
      hideBelow: 'md',
      cell: (o) => formatDateTime(o.lastLoginAt),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right whitespace-nowrap',
      cell: (o) => (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => setOpen({ dialog: 'password', owner: o })}>
            <KeyRound aria-hidden="true" /> New password
          </Button>
          {o.status === 'active' ? (
            <Button variant="ghost" size="sm" onClick={() => setOpen({ dialog: 'block', owner: o })}>
              Block
            </Button>
          ) : (
            <Button variant="ghost" size="sm" disabled={act.isPending} onClick={() => setOwner(o, 'active')}>
              Allow
            </Button>
          )}
        </div>
      ),
    },
  ];

  const recordColumns: Column<MasterRecord>[] = [
    {
      key: 'date',
      sort: (r) => r.paidOn ?? r.createdAt,
      header: 'Date',
      className: 'whitespace-nowrap',
      cell: (r) => (r.paidOn ? formatDay(r.paidOn) : formatDateTime(r.createdAt)),
    },
    {
      key: 'what',
      sort: (r) => r.kind,
      header: 'Entry',
      cell: (r) => (
        <>
          <span className={cn('font-medium', r.cancelledAt && 'line-through')}>
            {r.kind === 'payment' ? 'Payment' : 'Changed without payment'}
          </span>{' '}
          {r.cancelledAt ? <Badge tone="danger">Cancelled</Badge> : null}
          <span className="block text-xs text-muted-foreground">
            {[
              r.method && PAYMENT_METHODS[r.method],
              r.reference,
              r.note,
              r.cancelReason && `Cancelled: ${r.cancelReason}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </>
      ),
    },
    { key: 'plan', sort: (r) => r.planName, header: 'Plan', cell: (r) => r.planName ?? '—' },
    {
      key: 'until',
      sort: (r) => r.periodTo,
      header: 'Valid until',
      className: 'whitespace-nowrap',
      cell: (r) => formatDay(r.periodTo),
    },
    {
      key: 'amount',
      sort: (r) => r.amount,
      header: 'Amount (₹)',
      className: 'text-right tabular-nums',
      cell: (r) => (r.amount === null ? '—' : formatMoney(r.amount)),
    },
    {
      key: 'invoice',
      sort: (r) => r.invoice?.invoiceNo,
      header: 'Invoice',
      cell: (r) =>
        r.invoice ? (
          <InvoiceButton record={r} />
        ) : r.amount && !r.cancelledAt ? (
          <Button
            variant="outline"
            size="sm"
            disabled={act.isPending}
            onClick={() => act.mutate(() => masterService.createInvoice(c.id, r.id))}
          >
            Create invoice
          </Button>
        ) : (
          '—'
        ),
    },
    { key: 'by', sort: (r) => r.createdBy, header: 'Entered by', hideBelow: 'lg', cell: (r) => r.createdBy ?? '—' },
    {
      key: 'cancel',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (r) =>
        r.canCancel ? (
          <Button variant="ghost" size="sm" onClick={() => setOpen({ dialog: 'cancel', record: r })}>
            Cancel entry
          </Button>
        ) : null,
    },
  ];

  const details: Array<[string, string | null]> = [
    ['GSTIN', c.gstin],
    ['State', `${c.stateCode} · ${GST_STATES[c.stateCode]}`],
    ['Phone', c.phone],
    ['Email', c.email],
    ['Website', c.website],
    ['Address', c.address],
    ['Internal notes', c.notes],
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={c.name}
        actions={
          <>
            <Button variant="outline" onClick={() => setOpen({ dialog: 'edit' })}>
              <Pencil aria-hidden="true" /> Edit details
            </Button>
            {c.status === 'active' ? (
              <Button variant="outline" onClick={() => setOpen({ dialog: 'stop' })}>
                Stop access
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setOpen({ dialog: 'restore' })}>
                Restore access
              </Button>
            )}
            <Button variant="outline" onClick={() => setOpen({ dialog: 'change' })}>
              Change plan or date
            </Button>
            <Button onClick={() => setOpen({ dialog: 'payment' })}>
              <IndianRupee aria-hidden="true" /> Record payment
            </Button>
          </>
        }
      />
      {c.suspendedReason ? (
        <p
          role="status"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
        >
          Access stopped: {c.suspendedReason}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {c.planName ?? 'No plan set'} <CompanyStatus company={c} />
            </CardTitle>
            <CardDescription>{subscriptionText(c.subscription)}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Valid until</dt>
              <dd className="font-medium">{formatDay(c.subscription.endsOn)}</dd>
              <dt className="text-muted-foreground">Grace days</dt>
              <dd className="font-medium">{c.graceDays}</dd>
              <dt className="text-muted-foreground">Active users</dt>
              <dd className="font-medium">
                {c.activeUsers}
                {c.maxUsers === null ? '' : ` of ${c.maxUsers}`}
              </dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Company details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-line font-medium">{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <CardTitle>Owners</CardTitle>
            <CardDescription>Super Admins of this company. They manage its other users themselves.</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => setOpen({ dialog: 'owner' })}>
            <Plus aria-hidden="true" /> Add owner
          </Button>
        </div>
        <DataTable
          caption="Owners"
          columns={ownerColumns}
          rows={c.owners}
          rowKey={(o) => o.id}
          emptyState={<EmptyState title="No owner yet" description="Add one so the company can sign in." />}
        />
      </Card>
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Payments and changes</CardTitle>
        </CardHeader>
        <DataTable
          caption="Payments and changes"
          columns={recordColumns}
          rows={c.records}
          rowKey={(r) => r.id}
          emptyState={<EmptyState title="Nothing recorded yet" />}
        />
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {c.activity.length ? (
            <ul className="space-y-2 text-sm">
              {c.activity.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-x-4">
                  <span>{a.action}</span>
                  <span className="text-xs text-muted-foreground">
                    {[a.by, formatDateTime(a.createdAt)].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          )}
        </CardContent>
      </Card>

      {open?.dialog === 'payment' ? <PaymentDialog company={c} onClose={close} /> : null}
      {open?.dialog === 'change' ? <ChangeSubscriptionDialog company={c} onClose={close} /> : null}
      {open?.dialog === 'edit' ? <EditCompanyDialog company={c} onClose={close} /> : null}
      {open?.dialog === 'stop' ? <StopAccessDialog company={c} onClose={close} /> : null}
      {open?.dialog === 'owner' ? <AddOwnerDialog company={c} onClose={close} /> : null}
      {open?.dialog === 'cancel' ? <CancelRecordDialog company={c} record={open.record} onClose={close} /> : null}
      {open?.dialog === 'password' ? <OwnerPasswordDialog company={c} owner={open.owner} onClose={close} /> : null}
      <ConfirmDialog
        open={open?.dialog === 'restore'}
        onOpenChange={close}
        title="Restore access?"
        description={`Everyone in ${c.name} can sign in again.`}
        confirmLabel="Restore access"
        loading={act.isPending}
        onConfirm={() => act.mutate(() => masterService.setAccess(c.id, { status: 'active', reason: null }))}
      />
      {open?.dialog === 'block' ? (
        <ConfirmDialog
          open
          onOpenChange={close}
          title={`Block ${open.owner.fullName}?`}
          description="This owner is signed out and cannot sign in until you allow it again. Other users of the company are not affected."
          confirmLabel="Block"
          tone="destructive"
          loading={act.isPending}
          onConfirm={() => setOwner(open.owner, 'inactive')}
        />
      ) : null}
    </div>
  );
}
