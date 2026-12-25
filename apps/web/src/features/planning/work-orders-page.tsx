import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { JOB_STATES, STAGE_TYPES, STAGE_TYPE_LABELS, type JobState, type StageType } from '@akshar/shared';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { PLANNING_KEY, planningService } from '../../services/planning.service';
import { JobsTable, STATE_META } from './planning-parts';
import { WorkOrderFormDialog } from './work-order-form-dialog';

const PAGE_SIZE = 25;

export function WorkOrdersPage() {
  const [params] = useSearchParams();
  const linked = params.get('q') ?? '';
  const [search, setSearch] = useState(linked);
  const [state, setState] = useState<JobState | ''>('');
  const [stage, setStage] = useState<StageType | ''>('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);

  // The navbar search links here with ?q=, including while this page is already open.
  useEffect(() => setSearch(linked), [linked]);
  useEffect(() => setPage(1), [debounced, state, stage]);

  const listParams = { page, pageSize: PAGE_SIZE, search: debounced, state, stage };
  const list = useQuery({
    queryKey: [...PLANNING_KEY, 'list', listParams],
    queryFn: () => planningService.list(listParams),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(debounced || state || stage);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Work Orders"
        description="Every route card raised, open and dispatched"
        actions={
          <PermissionGuard allOf={['planning.create']}>
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" /> New work order
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="WO no., part, customer, PO"
            label="Search work orders"
          />
          <FilterDropdown
            label="Status"
            value={state}
            onChange={(v) => setState(v as JobState | '')}
            options={[
              { label: 'All statuses', value: '' },
              ...JOB_STATES.map((s) => ({ label: STATE_META[s].label, value: s })),
            ]}
          />
          <FilterDropdown
            label="Stage"
            value={stage}
            onChange={(v) => setStage(v as StageType | '')}
            options={[
              { label: 'All stages', value: '' },
              ...STAGE_TYPES.map((s) => ({ label: STAGE_TYPE_LABELS[s], value: s })),
            ]}
          />
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <JobsTable
            jobs={list.data?.data ?? []}
            caption="Work orders, newest first"
            isLoading={list.isPending}
            emptyState={<EmptyState title={filtered ? 'No work orders match' : 'No work orders yet'} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} onPageChange={setPage} /> : null}
      </Card>
      {formOpen ? <WorkOrderFormDialog onClose={() => setFormOpen(false)} /> : null}
    </div>
  );
}
