import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { JOB_CARD_STATUSES } from '@akshar/shared';
import { DataTable } from '../../components/common/data-table';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { productionService } from '../../services/erp.service';
import { JobCardForm } from './job-card-form';
import { JOB_CARD_COLUMNS, JOB_CARD_LABELS } from './job-card-parts';
import { PRODUCTION_OPTIONS } from './production-log-page';

export function JobCardsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useLinkedSearch();
  const [status, setStatus] = useState('');
  const [machineId, setMachineId] = useState('');
  const [creating, setCreating] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced, status, machineId]);
  const options = useQuery(PRODUCTION_OPTIONS);
  const params = {
    ...table.params,
    search: debounced,
    ...(status ? { status } : {}),
    ...(machineId ? { machineId } : {}),
  };
  const list = useQuery({
    queryKey: ['production', 'job-cards', params],
    queryFn: () => productionService.jobCards(params),
    placeholderData: keepPreviousData,
  });
  const filtered = debounced || status || machineId;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Job Cards"
        description="What each machine and operator is to make, one operation at a time"
        actions={
          <PermissionGuard allOf={['production.edit']}>
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> New job card
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Card, work order, part, operator"
            label="Search job cards"
          />
          <FilterDropdown
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { label: 'All statuses', value: '' },
              ...JOB_CARD_STATUSES.map((s) => ({ label: JOB_CARD_LABELS[s], value: s })),
            ]}
          />
          <FilterDropdown
            label="Machine"
            value={machineId}
            onChange={setMachineId}
            options={[
              { label: 'All machines', value: '' },
              ...(options.data?.machines ?? []).map((m) => ({ label: m.code, value: m.id })),
            ]}
          />
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Job cards, newest first"
            columns={JOB_CARD_COLUMNS}
            rows={list.data?.data ?? []}
            rowKey={(c) => c.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            onRowClick={(c) => navigate(`/job-cards/${c.id}`)}
            emptyState={<EmptyState title={filtered ? 'No job cards match' : 'No job cards issued yet'} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {creating ? <JobCardForm onClose={() => setCreating(false)} /> : null}
    </div>
  );
}
