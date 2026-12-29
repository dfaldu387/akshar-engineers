import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { planSchema, type Plan, type PlanInput } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { planFeatures, planPrice, userLimit } from '../../components/common/subscription';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { masterService } from '../../services/master.service';
import { usePlans } from './master-forms';

const BLANK = { name: '', description: '', price: '', months: 12, maxUsers: '', features: '', isActive: true };

function PlanDialog({ plan, onClose }: { plan: Plan | null; onClose: () => void }) {
  return (
    <RecordDialog<PlanInput>
      schema={planSchema}
      defaults={plan ?? BLANK}
      title={plan ? `Edit ${plan.name}` : 'New plan'}
      description={
        plan ? 'A new price applies to the next payments. Payments already recorded do not change.' : undefined
      }
      submitLabel={plan ? 'Save changes' : 'Add plan'}
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.savePlan(plan?.id ?? null, input);
        toast.success(`${input.name} saved`);
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid
            form={form}
            fields={[
              { name: 'name', label: 'Plan name', required: true, wide: true },
              { name: 'price', label: 'Price (₹)', type: 'number', step: '0.01', hint: 'Blank = not shown' },
              { name: 'months', label: 'For how many months', type: 'number', required: true },
              { name: 'maxUsers', label: 'User limit', type: 'number', hint: 'Blank = unlimited' },
              { name: 'description', label: 'Short description', type: 'textarea' },
              { name: 'features', label: 'What is included (one per line)', type: 'textarea' },
            ]}
          />
          <label className="flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" {...form.register('isActive')} />
            Offer this plan to companies
          </label>
        </div>
      )}
    </RecordDialog>
  );
}

export function PlansPage() {
  const plans = usePlans();
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const columns: Column<Plan>[] = [
    {
      key: 'name',
      sort: (p) => p.name,
      header: 'Plan',
      cell: (p) => (
        <>
          <span className="font-semibold">{p.name}</span> {p.isActive ? null : <Badge>Not offered</Badge>}
          {p.description ? <span className="block text-xs text-muted-foreground">{p.description}</span> : null}
        </>
      ),
    },
    {
      key: 'price',
      sort: (p) => p.price,
      header: 'Price',
      className: 'whitespace-nowrap tabular-nums',
      cell: (p) => planPrice(p) ?? 'Not shown',
    },
    { key: 'users', sort: (p) => p.maxUsers ?? Infinity, header: 'Users', cell: (p) => userLimit(p.maxUsers) },
    { key: 'features', header: 'Included', hideBelow: 'md', cell: (p) => planFeatures(p).join(', ') || '—' },
    {
      key: 'edit',
      header: <span className="sr-only">Actions</span>,
      className: 'w-10 text-right',
      cell: (p) => (
        <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
          <Pencil aria-hidden="true" />
        </Button>
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Plans"
        description="Shown to every company under Profile → Subscription & Billing."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" /> New plan
          </Button>
        }
      />
      <Card className="overflow-hidden">
        {plans.isError ? (
          <ErrorState message={plans.error.message} onRetry={() => plans.refetch()} />
        ) : (
          <DataTable
            caption="Plans"
            columns={columns}
            rows={plans.data ?? []}
            rowKey={(p) => p.id}
            isLoading={plans.isPending}
            emptyState={<EmptyState title="No plans yet" description="Add the plans you sell, with your prices." />}
          />
        )}
      </Card>
      {editing ? <PlanDialog plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
