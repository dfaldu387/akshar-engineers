import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ban, Building2, CalendarClock, CircleCheck, Plus } from 'lucide-react';
import type { CompanyListItem } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { SearchInput } from '../../components/common/search-input';
import { StatCard } from '../../components/common/stat-card';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { SubscriptionBadge } from '../../components/common/subscription';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { formatDate, formatDay } from '../../lib/format';
import { masterService } from '../../services/master.service';
import { CreateCompanyDialog } from './master-forms';

export function CompanyStatus({ company }: { company: CompanyListItem }) {
  return company.status === 'suspended' ? (
    <Badge tone="danger">Access stopped</Badge>
  ) : (
    <SubscriptionBadge status={company.subscription.status} />
  );
}

const COLUMNS: Column<CompanyListItem>[] = [
  {
    key: 'name',
    sort: (c) => c.name,
    header: 'Company',
    cell: (c) => (
      <Link to={`/master/companies/${c.id}`} className="font-semibold text-primary hover:underline">
        {c.name}
      </Link>
    ),
  },
  { key: 'plan', sort: (c) => c.planName, header: 'Plan', cell: (c) => c.planName ?? '—' },
  {
    key: 'status',
    sort: (c) => (c.status === 'active' ? c.subscription.status : c.status),
    header: 'Status',
    cell: (c) => <CompanyStatus company={c} />,
  },
  {
    key: 'until',
    sort: (c) => c.subscription.endsOn,
    header: 'Valid until',
    className: 'whitespace-nowrap',
    cell: (c) => formatDay(c.subscription.endsOn),
  },
  {
    key: 'left',
    sort: (c) => c.subscription.daysLeft,
    header: 'Days left',
    className: 'text-right tabular-nums',
    cell: (c) => c.subscription.daysLeft ?? '—',
  },
  {
    key: 'users',
    sort: (c) => c.activeUsers,
    header: 'Active users',
    className: 'text-right tabular-nums',
    cell: (c) => (c.maxUsers === null ? c.activeUsers : `${c.activeUsers} / ${c.maxUsers}`),
  },
  { key: 'created', sort: (c) => c.createdAt, header: 'Since', hideBelow: 'md', cell: (c) => formatDate(c.createdAt) },
];

export function CompaniesPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['master', 'companies'], queryFn: masterService.companies });
  const all = list.data ?? [];
  const count = (test: (c: CompanyListItem) => boolean) => (list.data ? all.filter(test).length : undefined);
  const running = (c: CompanyListItem) => c.status === 'active' && c.subscription.status !== 'expired';
  const due = (c: CompanyListItem) => running(c) && ['ending', 'grace'].includes(c.subscription.status);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Companies"
        description="Every company using the ERP, with its plan and renewal date."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" /> New company
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Companies" value={count(() => true)} icon={Building2} tone="brand" />
        <StatCard label="Can use the ERP" value={count(running)} icon={CircleCheck} tone="teal" />
        <StatCard label="Renewal due" value={count(due)} icon={CalendarClock} tone="orange" />
        <StatCard label="Ended or stopped" value={count((c) => !running(c))} icon={Ban} tone="coral" />
      </div>
      <Card className="overflow-hidden">
        <div className="border-b border-border px-3 py-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Company name" label="Search companies" />
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Companies"
            columns={COLUMNS}
            rows={all.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()))}
            rowKey={(c) => c.id}
            isLoading={list.isPending}
            emptyState={<EmptyState title="No company matches" />}
          />
        )}
      </Card>
      {creating ? (
        <CreateCompanyDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => navigate(`/master/companies/${id}`)}
        />
      ) : null}
    </div>
  );
}
