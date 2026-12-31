import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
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
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { PLANNING_KEY, planningService } from '../../services/planning.service';
import { JobsTable, STATE_META } from './planning-parts';
import { WorkOrderFormDialog } from './work-order-form-dialog';

export function WorkOrdersPage() {
  const { search: query, key } = useLocation();
  /** Opened from the search of the top bar, which finds finished jobs too. */
  const isLinked = new URLSearchParams(query).has('q');
  const [search, setSearch] = useLinkedSearch();
  const [state, setState] = useState<JobState | 'open' | ''>(isLinked ? '' : 'open');
  const [stage, setStage] = useState<StageType | ''>('');
  const [formOpen, setFormOpen] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);

  useEffect(() => setState(isLinked ? '' : 'open'), [isLinked, key]);
  const table = useTable([debounced, state, stage]);

  const listParams = { ...table.params, search: debounced, state, stage };
  const list = useQuery({
    queryKey: [...PLANNING_KEY, 'list', listParams],
    queryFn: () => planningService.list(listParams),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(debounced || state || stage);

  return (
    <div className="space-y-4">
      <PageHeader
        title="WIP"
        description="Work in progress: every work order, the stage it is in and for how long"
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
            onChange={(v) => setState(v as JobState | 'open' | '')}
            options={[
              { label: 'Work in progress', value: 'open' },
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
            sorting={table.sorting}
            emptyState={
              <EmptyState
                title={
                  state === 'open' && !debounced && !stage
                    ? 'No work in progress'
                    : filtered
                      ? 'No work orders match'
                      : 'No work orders yet'
                }
                action={
                  state === 'open' ? (
                    <Button variant="outline" size="sm" onClick={() => setState('')}>
                      Look in all statuses
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {formOpen ? <WorkOrderFormDialog onClose={() => setFormOpen(false)} /> : null}
    </div>
  );
}
