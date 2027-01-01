import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Tv } from 'lucide-react';
import { ACTIVITY_AREAS, type ActivityArea, type LiveActivity, type LiveDashboard } from '@akshar/shared';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { PageHeader } from '../../components/common/page-header';
import { PermissionGuard } from '../../components/common/permission-guard';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { addDays, formatDay, formatNumber, shopToday } from '../../lib/format';
import { cn } from '../../lib/utils';
import { LIVE_MS, liveService } from '../../services/live.service';
import { KpiChart } from '../dashboard/kpi-chart';
import { BoardKpis, JobsTable, plural } from '../planning/planning-parts';
import { ActivityLine, DayTiles, MachineCard, ProcessFlow, areaLabel, machineStatus, timeOf } from './live-parts';
import { TvDialog } from './tv-dialog';

/** What the company did today, kept up to date by itself, or on any earlier day. */
export function LivePage() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const asked = params.get('day') ?? '';
  const past = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < today ? asked : undefined;
  const day = past ?? today;
  const go = (to: string) => setParams(to && to < today ? { day: to } : {}, { replace: true });
  const [tvOpen, setTvOpen] = useState(false);
  const query = useQuery({
    queryKey: ['live', day],
    queryFn: () => liveService.get(past),
    placeholderData: keepPreviousData,
    refetchInterval: past ? false : LIVE_MS,
    refetchOnWindowFocus: true,
    staleTime: 5000,
  });
  const live = query.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Live Dashboard"
        description={`What the company did ${past ? `on ${formatDay(past)}` : 'today'}, from the entries made in the ERP`}
        actions={
          <>
            {live && !past ? <LiveBadge asOf={live.asOf} failed={query.isRefetchError} /> : null}
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" aria-label="Day before" onClick={() => go(addDays(day, -1))}>
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Input
                type="date"
                required
                aria-label="Day"
                className="w-36"
                value={day}
                max={today}
                onChange={(e) => go(e.target.value)}
              />
              <Button
                variant="outline"
                size="icon"
                aria-label="Next day"
                disabled={!past}
                onClick={() => go(addDays(day, 1))}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
              {past ? (
                <Button variant="outline" onClick={() => go('')}>
                  Today
                </Button>
              ) : null}
            </div>
            <PermissionGuard allOf={['settings.edit']}>
              <Button variant="outline" onClick={() => setTvOpen(true)}>
                <Tv aria-hidden="true" /> Show on TV
              </Button>
            </PermissionGuard>
          </>
        }
      />
      {query.isPending ? (
        <LoadingSkeleton rows={10} />
      ) : !live ? (
        <ErrorState message={query.error?.message ?? ''} onRetry={() => query.refetch()} />
      ) : (
        <div className={cn('space-y-4 transition-opacity', query.isPlaceholderData && 'opacity-60')}>
          <Day live={live} />
        </div>
      )}
      {tvOpen ? <TvDialog onClose={() => setTvOpen(false)} /> : null}
    </div>
  );
}

/** Moves on at midnight, for a page that stays open. */
function useToday(): string {
  const [today, setToday] = useState(shopToday);
  useEffect(() => {
    const timer = window.setInterval(() => setToday(shopToday()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

function LiveBadge({ asOf, failed }: { asOf: string; failed: boolean }) {
  return (
    <p
      role="status"
      className={cn('flex items-center gap-1.5 text-xs font-medium', failed ? 'text-destructive' : 'text-success')}
    >
      <span
        aria-hidden="true"
        className={cn('size-2 rounded-full', failed ? 'bg-destructive' : 'animate-pulse bg-success')}
      />
      {failed ? `Not updating. Last figures from ${timeOf(asOf)}` : `Live · updated ${timeOf(asOf)}`}
    </p>
  );
}

function Day({ live }: { live: LiveDashboard }) {
  const now = live.process?.now;
  const attention = (now?.jobs ?? []).filter((j) => j.state === 'stuck' || j.state === 'on_hold' || j.isOverdue);
  const chartable = live.process?.trend.some((t) => t.good || t.rejected);
  return (
    <>
      <section aria-label={live.isToday ? 'Today' : formatDay(live.day)}>
        <DayTiles live={live} className="grid-cols-2 md:grid-cols-4 2xl:grid-cols-8" />
        {live.process ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Good and rejected pieces are counted at every operation, so one piece can count more than once a day.
          </p>
        ) : null}
      </section>

      {now ? (
        <section aria-labelledby="process-heading" className="space-y-2">
          <Heading id="process-heading" title="Process now" to="/planning" link="Open planning board" />
          <BoardKpis summary={now.summary} />
          <div className="overflow-x-auto">
            <div className="min-w-[920px]">
              <ProcessFlow stages={now.stages} />
            </div>
          </div>
        </section>
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-5">
        <div className="min-w-0 xl:col-span-3">
          <ActivityCard key={live.day} live={live} />
        </div>
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <Team live={live} />
          {live.process ? (
            <KpiChart
              title="Pieces in 7 days"
              description="Counted at every operation completed that day"
              rows={chartable ? live.process.trend.map((t) => ({ ...t, name: formatDay(t.day).slice(0, 5) })) : []}
              nameKey="name"
              nameLabel="Day"
              series={[
                { key: 'good', label: 'Good', colour: 'main' },
                { key: 'rejected', label: 'Rejected', colour: 'bad' },
              ]}
              stacked
              empty="No operation completed in these 7 days"
            />
          ) : null}
        </div>
      </div>

      {attention.length ? (
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border py-2">
            <CardTitle>Needs attention</CardTitle>
            <CardDescription>Stuck, on hold or past the delivery date</CardDescription>
          </CardHeader>
          <JobsTable jobs={attention} caption="Jobs that need attention" />
        </Card>
      ) : null}

      {live.production ? <Machines live={live} production={live.production} /> : null}
    </>
  );
}

function Heading({ id, title, to, link }: { id: string; title: string; to: string; link: string }) {
  return (
    <div className="flex items-center justify-between">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      <Link to={to} className="text-xs font-semibold text-primary hover:underline">
        {link}
      </Link>
    </div>
  );
}

function Machines({
  live,
  production: p,
}: {
  live: LiveDashboard;
  production: NonNullable<LiveDashboard['production']>;
}) {
  const now = live.process?.now != null;
  // On a past day only the machines that made something have anything to say.
  const shown = now ? p.machines : p.machines.filter((m) => m.log);
  const busy = p.machines.filter((m) => machineStatus(m) === 'running').length;
  return (
    <section aria-labelledby="machines-heading" className="space-y-2">
      <Heading id="machines-heading" title="Machines" to="/production-log" link="Open production log" />
      <p className="text-xs text-muted-foreground">
        {now ? `${busy} of ${plural(p.machines.length, 'machine')} running · ` : ''}
        {p.targetQty || p.madeQty.value
          ? `${formatNumber(p.madeQty.value)} pieces logged against a target of ${formatNumber(p.targetQty)}${p.efficiency === null ? '' : ` (${p.efficiency}%)`}`
          : 'Nothing entered in the production log'}
      </p>
      {shown.length ? (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {shown.map((m) => (
            <MachineCard
              key={m.code}
              machine={m}
              now={now}
              jobLink={(j) => (
                <Link to={`/work-orders/${j.workOrderId}`} className="text-primary hover:underline">
                  {j.woNo}
                </Link>
              )}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const PAGES: Record<string, string> = {
  work_order: '/work-orders',
  job_card: '/job-cards',
  sales_order: '/sales-orders',
  invoice: '/invoices',
  purchase_order: '/purchase-orders',
  goods_receipt: '/goods-receipts',
  material_issue: '/material-issues',
  stock: '/stock',
};
const linkOf = (e: LiveActivity) =>
  PAGES[e.entityType] && e.entityId ? `${PAGES[e.entityType]}/${e.entityId}` : undefined;

function ActivityCard({ live }: { live: LiveDashboard }) {
  const [area, setArea] = useState<'' | ActivityArea>('');
  const rows = live.activity.filter((e) => !area || e.area === area);
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-center justify-between border-b border-border py-2">
        <div>
          <CardTitle>{live.isToday ? "Today's activity" : `Activity on ${formatDay(live.day)}`}</CardTitle>
          <CardDescription>
            {live.activityTotal > live.activity.length
              ? `Latest ${live.activity.length} of ${formatNumber(live.activityTotal)} entries`
              : `${formatNumber(live.activityTotal)} ${live.activityTotal === 1 ? 'entry' : 'entries'} made in the ERP`}
          </CardDescription>
        </div>
        <FilterDropdown
          label="Department"
          value={area}
          onChange={(v) => setArea(v as typeof area)}
          options={[
            { label: 'All departments', value: '' },
            ...ACTIVITY_AREAS.map((a) => ({ label: areaLabel(a), value: a })),
          ]}
        />
      </CardHeader>
      {rows.length ? (
        <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
          {rows.map((e) => (
            <li key={e.id}>
              <ActivityLine entry={e} link={linkOf(e)} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title={live.isToday ? 'No entries yet today' : 'No entries on this day'}
          description={area ? `Nothing in ${areaLabel(area)}.` : undefined}
        />
      )}
    </Card>
  );
}

function Team({ live }: { live: LiveDashboard }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border py-2">
        <CardTitle>Who made entries</CardTitle>
        <CardDescription>Entries in the ERP per person</CardDescription>
      </CardHeader>
      {live.team.length ? (
        <ul className="max-h-72 divide-y divide-border overflow-y-auto">
          {live.team.map((p) => (
            <li key={p.name} className="flex items-baseline justify-between gap-3 px-4 py-1.5 text-sm">
              <span className="min-w-0 truncate font-medium">{p.name}</span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold">{formatNumber(p.entries)}</span>
                <span className="text-xs text-muted-foreground"> · last at {timeOf(p.lastAt)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">{live.isToday ? 'Nobody yet.' : 'Nobody on this day.'}</p>
      )}
    </Card>
  );
}
