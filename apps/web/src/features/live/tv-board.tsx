import { Link } from 'react-router-dom';
import type { LiveDashboard, WorkOrderListItem } from '@akshar/shared';
import { formatDay, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { RouteProgress, StateBadge, plural, whereabouts } from '../planning/planning-parts';
import { ActivityLine, DayTiles, MachineCard, ProcessFlow, WHOLE, machineStatus } from './live-parts';
import { ColumnChart, Frame, GOOD_AND_REJECTED, Panel, TvHeader, type Layout } from './tv-parts';

/** Today on the television. */
export function TvBoard({ live, failed, layout }: { live: LiveDashboard; failed: boolean; layout: Layout }) {
  const phone = layout === 'phone';
  const floor = live.process?.now;
  const machines = live.production?.machines ?? [];
  const busy = machines.filter((m) => machineStatus(m) === 'running').length;
  return (
    <Frame layout={layout}>
      <TvHeader title="Live Production" asOf={live.asOf} failed={failed} layout={layout} />

      <DayTiles
        live={live}
        className={cn('mt-3 shrink-0', { phone: 'grid-cols-2', tall: 'grid-cols-4', wide: 'grid-cols-8' }[layout])}
      />
      {floor ? (
        <div className={cn('mt-3 shrink-0', phone && 'overflow-x-auto')}>
          <div className={phone ? 'min-w-[920px]' : undefined}>
            <ProcessFlow stages={floor.stages} />
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          'mt-3 grid min-h-0 flex-1 gap-3',
          // `gap` in a grid, unlike in a flex row, is known to old browsers too.
          { phone: 'grid-cols-1', tall: 'grid-cols-2 grid-rows-[3fr_2fr]', wide: 'grid-cols-3' }[layout],
        )}
      >
        <Panel
          title="Machines"
          note={`${busy} of ${machines.length} running`}
          items={machines}
          rowRem={6.1}
          perRow={2}
          layout={layout}
          listClass="grid-cols-2 gap-2 p-2"
          empty="No machines added yet"
          render={(m) => (
            <MachineCard
              key={m.code}
              machine={m}
              now
              jobLink={(j) => (
                <Link to={`/tv/${j.workOrderId}`} className={WHOLE}>
                  {j.woNo}
                </Link>
              )}
            />
          )}
        />
        <Panel
          title="Open jobs"
          note={
            floor
              ? [
                  `${plural(floor.summary.open, 'job')}`,
                  floor.summary.stuck ? `${floor.summary.stuck} stuck` : '',
                  floor.summary.overdue ? `${floor.summary.overdue} late` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : ''
          }
          items={floor?.jobs ?? []}
          rowRem={3.65}
          layout={layout}
          listClass="divide-y divide-border"
          empty="No open jobs"
          render={(j) => <JobLine key={j.id} job={j} />}
        />
        <div
          className={cn(
            'grid min-h-0 gap-3',
            { phone: 'grid-cols-1', tall: 'col-span-2 grid-cols-2', wide: 'grid-rows-[4fr_5fr]' }[layout],
          )}
        >
          {live.process ? (
            <ColumnChart
              title="Pieces in 7 days"
              layout={layout}
              series={GOOD_AND_REJECTED}
              rows={live.process.trend.map((t) => ({
                key: t.day,
                label: t.day === live.day ? 'Today' : formatDay(t.day).slice(0, 5),
                values: [t.good, t.rejected],
              }))}
            />
          ) : null}
          <Panel
            title="Latest entries"
            note={`${formatNumber(live.activityTotal)} today`}
            items={live.activity}
            rowRem={3}
            // The newest matter; older ones are not turned to.
            turns={false}
            layout={layout}
            listClass="divide-y divide-border"
            empty="No entries yet today"
            render={(e) => (
              <li key={e.id} className="flex min-h-0 flex-col justify-center overflow-hidden">
                <ActivityLine
                  entry={e}
                  clip
                  link={e.entityType === 'work_order' && e.entityId ? `/tv/${e.entityId}` : undefined}
                />
              </li>
            )}
          />
        </div>
      </div>
    </Frame>
  );
}

function JobLine({ job: j }: { job: WorkOrderListItem }) {
  return (
    <li className="relative flex min-h-0 flex-col justify-center overflow-hidden px-4 py-2">
      <div className="flex items-baseline justify-between">
        <p className="min-w-0 flex-1 truncate pr-3">
          <Link to={`/tv/${j.id}`} className={cn('text-base font-semibold', WHOLE)}>
            {j.woNo}
          </Link>{' '}
          <span className="text-muted-foreground">{j.partName}</span>
        </p>
        <StateBadge state={j.state} />
      </div>
      <div className="mt-1 flex items-center justify-between">
        <p className="min-w-0 flex-1 truncate pr-3 text-xs">
          <span className="font-semibold">{j.current?.name}</span>{' '}
          <span className={j.state === 'stuck' ? 'text-destructive' : 'text-muted-foreground'}>
            {[j.current ? plural(j.current.days, 'day') : '', j.current ? whereabouts(j.current) : '']
              .filter(Boolean)
              .join(' · ')}
            {j.isOverdue ? ' · late' : ''}
          </span>
        </p>
        <RouteProgress job={j} />
      </div>
    </li>
  );
}
