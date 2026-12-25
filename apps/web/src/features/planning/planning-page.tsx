import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Columns3, List, Plus, TimerReset } from 'lucide-react';
import {
  HOLD_REASONS,
  STAGE_TYPE_LABELS,
  type JobState,
  type PlanningBoard,
  type PlanningStageSummary,
  type StageType,
  type WorkOrderListItem,
} from '@akshar/shared';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { PageHeader } from '../../components/common/page-header';
import { PermissionGuard } from '../../components/common/permission-guard';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { formatDay, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { PLANNING_KEY, planningService } from '../../services/planning.service';
import { BoardKpis, DaysInStage, JobsTable, StateBadge, plural, whereabouts } from './planning-parts';
import { StageLimitsDialog } from './stage-limits-dialog';
import { WorkOrderFormDialog } from './work-order-form-dialog';

type StateFilter = '' | JobState | 'overdue';

export function PlanningPage() {
  const [stage, setStage] = useState<StageType | null>(null);
  const [state, setState] = useState<StateFilter>('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'list' | 'board'>('list');
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  const query = useQuery({
    queryKey: [...PLANNING_KEY, 'board'],
    queryFn: async () => (await planningService.board()).data,
    refetchInterval: 60_000,
  });
  const board = query.data;

  const term = search.trim().toLowerCase();
  const jobs = (board?.jobs ?? []).filter(
    (j) =>
      (!stage || j.current?.type === stage) &&
      (!state || (state === 'overdue' ? j.isOverdue : j.state === state)) &&
      (!term || [j.woNo, j.partName, j.customerCode, j.poNo ?? ''].some((v) => v.toLowerCase().includes(term))),
  );
  const filtered = Boolean(stage || state || term);
  const clear = () => {
    setStage(null);
    setState('');
    setSearch('');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Planning Board"
        description={
          board ? `Where every open job stands, as of ${formatDay(board.asOf)}` : 'Where every open job stands'
        }
        actions={
          <>
            <PermissionGuard allOf={['planning.edit']}>
              <Button variant="outline" onClick={() => setLimitsOpen(true)} disabled={!board}>
                <TimerReset aria-hidden="true" /> Stage limits
              </Button>
            </PermissionGuard>
            <PermissionGuard allOf={['planning.create']}>
              <Button onClick={() => setFormOpen(true)}>
                <Plus aria-hidden="true" /> New work order
              </Button>
            </PermissionGuard>
          </>
        }
      />

      {query.isError ? (
        <Card>
          <ErrorState message={query.error.message} onRetry={() => query.refetch()} />
        </Card>
      ) : (
        <>
          <BoardKpis summary={board?.summary} />
          <StageFlow stages={board?.stages} selected={stage} onSelect={(s) => setStage(s === stage ? null : s)} />

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <h2 className="mr-auto text-base font-semibold">
                {stage ? `Jobs in ${STAGE_TYPE_LABELS[stage]}` : 'Open jobs'}
                {board ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">{jobs.length}</span> : null}
              </h2>
              {filtered ? (
                <Button variant="link" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              ) : null}
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="WO no., part, customer, PO"
                label="Filter jobs"
              />
              <FilterDropdown
                label="Status"
                value={state}
                onChange={(v) => setState(v as StateFilter)}
                options={[
                  { label: 'All statuses', value: '' },
                  { label: 'Stuck', value: 'stuck' },
                  { label: 'On hold', value: 'on_hold' },
                  { label: 'Running', value: 'running' },
                  { label: 'Waiting', value: 'waiting' },
                  { label: 'Past delivery date', value: 'overdue' },
                ]}
              />
              <div className="flex rounded-lg border border-input p-0.5" role="group" aria-label="View">
                {(
                  [
                    ['list', 'List', List],
                    ['board', 'Columns', Columns3],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={view === id}
                    onClick={() => setView(id)}
                    className={cn(
                      'flex h-6 items-center gap-1.5 rounded px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      view === id ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" /> {label}
                  </button>
                ))}
              </div>
            </div>
            {view === 'list' ? (
              <JobsTable
                jobs={jobs}
                caption="Open work orders, most delayed first"
                isLoading={query.isPending}
                emptyState={
                  <EmptyState
                    title={filtered ? 'No jobs match these filters' : 'No open work orders'}
                    description={filtered ? undefined : 'Raise a work order to start tracking it here.'}
                  />
                }
              />
            ) : (
              <StageColumns board={board} jobs={jobs} only={stage} />
            )}
          </Card>
        </>
      )}

      {limitsOpen && board ? <StageLimitsDialog stages={board.stages} onClose={() => setLimitsOpen(false)} /> : null}
      {formOpen ? <WorkOrderFormDialog onClose={() => setFormOpen(false)} /> : null}
    </div>
  );
}

/** The route from left to right, showing where work is piling up. Selecting a stage filters the jobs below. */
function StageFlow({
  stages,
  selected,
  onSelect,
}: {
  stages: PlanningStageSummary[] | undefined;
  selected: StageType | null;
  onSelect: (stage: StageType) => void;
}) {
  if (!stages) return <Skeleton className="h-24 w-full" />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-panel">
      <div className="flex min-w-[920px] divide-x divide-border" role="group" aria-label="Filter by stage">
        {stages.map((s) => {
          const active = selected === s.type;
          return (
            <button
              key={s.type}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(s.type)}
              className={cn(
                'relative flex-1 px-3 pb-2 pt-2.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                active && 'bg-accent',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-x-0 top-0 h-[3px]',
                  s.stuck ? 'bg-destructive' : s.onHold ? 'bg-warning' : s.jobs ? 'bg-primary' : 'bg-border',
                )}
              />
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-heading text-sm font-semibold">{STAGE_TYPE_LABELS[s.type]}</span>
                <span className="text-xs text-muted-foreground">limit {s.allowedDays}d</span>
              </span>
              <span className="mt-0.5 flex items-baseline gap-1.5">
                <span className={cn('text-xl font-semibold tabular-nums', !s.jobs && 'text-muted-foreground')}>
                  {s.jobs}
                </span>
                <span className="text-xs text-muted-foreground">
                  {s.jobs === 1 ? 'job' : 'jobs'}
                  {s.jobs ? ` · ${formatNumber(s.pieces)} pcs` : ''}
                </span>
              </span>
              <span className="block min-h-4 text-xs">
                {s.stuck ? <span className="font-semibold text-destructive">{s.stuck} stuck</span> : null}
                {s.stuck && s.onHold ? ' · ' : null}
                {s.onHold ? <span className="font-semibold text-warning">{s.onHold} on hold</span> : null}
                {s.jobs ? (
                  <span className="text-muted-foreground">
                    {s.stuck || s.onHold ? ' · ' : ''}oldest {plural(s.oldestDays, 'day')}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StageColumns({
  board,
  jobs,
  only,
}: {
  board: PlanningBoard | undefined;
  jobs: WorkOrderListItem[];
  only: StageType | null;
}) {
  const stages = (board?.stages ?? []).filter((s) => !only || s.type === only);
  return (
    <div className="flex gap-2 overflow-x-auto bg-muted/50 p-2">
      {stages.map((s) => {
        const here = jobs.filter((j) => j.current?.type === s.type);
        return (
          <section key={s.type} aria-label={STAGE_TYPE_LABELS[s.type]} className="w-56 shrink-0 flex-1">
            <h3 className="flex justify-between px-1 pb-1.5 text-xs font-semibold text-muted-foreground">
              {STAGE_TYPE_LABELS[s.type]} <span className="tabular-nums">{here.length}</span>
            </h3>
            <ul className="space-y-1.5">
              {here.map((j) => (
                <li key={j.id}>
                  <Link
                    to={`/work-orders/${j.id}`}
                    className={cn(
                      'block rounded-lg border border-l-[3px] border-border bg-card p-2 shadow-panel hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      j.state === 'stuck'
                        ? 'border-l-destructive'
                        : j.state === 'on_hold'
                          ? 'border-l-warning'
                          : j.state === 'running'
                            ? 'border-l-primary'
                            : 'border-l-input',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold tabular-nums text-primary">{j.woNo}</span>
                      <StateBadge state={j.state} />
                    </span>
                    <span className="mt-1 block text-xs font-medium">{j.partName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {j.current!.name} · {formatNumber(j.current!.qty)} pcs
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {j.current!.holdReason ? HOLD_REASONS[j.current!.holdReason] : whereabouts(j.current!)}
                    </span>
                    <span className="mt-1 block text-xs">
                      <DaysInStage job={j} />
                    </span>
                    {j.isOverdue ? (
                      <span className="block text-xs font-semibold text-destructive">
                        Delivery was {formatDay(j.deliveryDate)}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
            {here.length === 0 ? <p className="px-1 text-xs text-muted-foreground">No jobs</p> : null}
          </section>
        );
      })}
    </div>
  );
}
