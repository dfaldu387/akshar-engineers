import { useEffect, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HOLD_REASONS, type TvJob } from '@akshar/shared';
import { ApiError } from '../../lib/api';
import { formatDay, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { LIVE_MS, tvService } from '../../services/live.service';
import { StateBadge, plural } from '../planning/planning-parts';
import { ActivityLine } from './live-parts';
import { ColumnChart, Frame, GOOD_AND_REJECTED, Message, Panel, TvHeader, type Layout } from './tv-parts';

/** A television left on one job goes back to the dashboard by itself. */
const BACK_MS = 3 * 60_000;

const Back = ({ children }: { children: ReactNode }) => (
  <Link
    to="/tv"
    className="shrink-0 whitespace-nowrap rounded-lg border border-border bg-card px-4 py-2 text-base font-semibold text-foreground hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring"
  >
    {children}
  </Link>
);

/** The whole route of one job: where it is, how long each operation took and what it passed on. */
export function TvJobPage({ id, layout }: { id: string; layout: Layout }) {
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ['tv', 'job', id],
    queryFn: () => tvService.job(id),
    refetchInterval: LIVE_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });
  useEffect(() => {
    let timer = 0;
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => navigate('/tv'), BACK_MS);
    };
    const events = ['mousemove', 'touchstart', 'keydown', 'scroll'];
    wait();
    events.forEach((e) => window.addEventListener(e, wait));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wait));
    };
  }, [navigate]);

  const gone = query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400);
  if (gone || !query.data) {
    return (
      <Message title={gone ? 'This job was not found' : query.isError ? 'Cannot reach the server' : 'Loading…'}>
        {query.isError ? <Back>Back to dashboard</Back> : null}
      </Message>
    );
  }
  return <Job job={query.data} failed={query.isError} layout={layout} />;
}

function Job({ job: j, failed, layout }: { job: TvJob; failed: boolean; layout: Layout }) {
  const phone = layout === 'phone';
  const good = (s: TvJob['stages'][number]) => (s.receivedQty === null ? null : s.receivedQty - (s.rejectedQty ?? 0));
  const passed = j.stages.filter((s) => s.status === 'done');
  const last = passed[passed.length - 1];
  const rejected = j.stages.reduce((n, s) => n + (s.rejectedQty ?? 0), 0);
  const now = j.state === 'cancelled' ? null : j.current;
  const facts: Array<{ label: string; value: string; hint: string; bad?: boolean }> = [
    { label: 'Customer', value: j.customerCode, hint: j.orderNo ? `Order ${j.orderNo}` : j.poNo ? `PO ${j.poNo}` : '' },
    { label: 'Material', value: j.metal, hint: [j.rmSize, j.heatNo && `Heat ${j.heatNo}`].filter(Boolean).join(' · ') },
    { label: 'Job quantity', value: formatNumber(j.jobQty), hint: `Ordered ${formatNumber(j.orderQty)}` },
    {
      label: 'Good pieces now',
      value: formatNumber((last && good(last)) ?? now?.qty ?? j.jobQty),
      hint: last ? `After ${last.name}` : 'Nothing done yet',
    },
    { label: 'Rejected pieces', value: formatNumber(rejected), hint: 'In all operations', bad: rejected > 0 },
    {
      label: 'Operations done',
      value: `${j.stagesDone} of ${j.stagesTotal}`,
      hint: `${Math.round((j.stagesDone / Math.max(1, j.stagesTotal)) * 100)}% of the route`,
    },
    {
      label: now ? `At ${now.name}` : 'Now',
      value: now ? plural(now.days, 'day') : j.state === 'cancelled' ? 'Cancelled' : 'Dispatched',
      hint: now ? `Limit ${plural(now.allowedDays, 'day')}` : '',
      bad: Boolean(now && now.days > now.allowedDays),
    },
    {
      label: 'Delivery',
      value: j.deliveryDate ? formatDay(j.deliveryDate) : 'No date',
      hint: j.isOverdue ? 'Late' : `Card ${formatDay(j.cardDate)}`,
      bad: j.isOverdue,
    },
  ];
  const n = j.stages.length;
  // A long route takes two rows or more, so that the names stay readable.
  const perRow = phone ? 2 : layout === 'tall' ? Math.min(n, 6) : n <= 9 ? n : Math.min(9, Math.ceil(n / 2));
  return (
    <Frame layout={layout}>
      <TvHeader
        before={<Back>← Back</Back>}
        title={
          <>
            {j.woNo} <span className="font-normal text-muted-foreground">{j.partName}</span>
          </>
        }
        asOf={j.asOf}
        failed={failed}
        layout={layout}
      />

      <dl
        className={cn(
          'mt-3 grid shrink-0 gap-px overflow-hidden rounded-lg border border-border bg-border',
          { phone: 'grid-cols-2', tall: 'grid-cols-4', wide: 'grid-cols-8' }[layout],
        )}
      >
        {facts.map((f) => (
          <div key={f.label} className="min-w-0 bg-card px-3 py-2">
            <dt className="truncate text-xs text-muted-foreground">{f.label}</dt>
            <dd className={cn('truncate text-2xl font-semibold tabular-nums', f.bad && 'text-destructive')}>
              {f.value}
            </dd>
            <dd className="min-h-4 truncate text-xs text-muted-foreground">{f.hint}</dd>
          </div>
        ))}
      </dl>

      <section aria-label="Process" className="mt-3 shrink-0">
        <div className="flex items-baseline justify-between pb-1.5">
          <h2 className="text-lg font-semibold">Process</h2>
          <StateBadge state={j.state} />
        </div>
        <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}>
          {j.stages.map((s) => (
            <Step key={s.id} stage={s} job={j} />
          ))}
        </ol>
      </section>

      <div
        className={cn(
          'mt-3 grid min-h-0 flex-1 gap-3',
          { phone: 'grid-cols-1', tall: 'grid-cols-2 grid-rows-2', wide: 'grid-cols-3' }[layout],
        )}
      >
        <ColumnChart
          title="Good pieces"
          note="By operation"
          layout={layout}
          series={GOOD_AND_REJECTED}
          rows={j.stages.map((s) => ({
            key: s.id,
            label: String(s.sequence),
            name: s.name,
            values: s.status === 'done' ? [good(s), s.rejectedQty] : [null, null],
          }))}
        />
        <ColumnChart
          title="Days taken"
          note="By operation, red is over the limit"
          layout={layout}
          series={[{ label: 'Days', className: 'bg-primary' }]}
          rows={j.stages.map((s) => ({
            key: s.id,
            label: String(s.sequence),
            name: s.name,
            values: [s.days],
            className: s.days !== null && s.days > s.allowedDays ? 'bg-destructive' : undefined,
          }))}
        />
        <Panel
          title="History"
          note={`${j.history.length} ${j.history.length === 1 ? 'entry' : 'entries'}`}
          items={j.history}
          rowRem={3}
          layout={layout}
          className={layout === 'tall' ? 'col-span-2' : undefined}
          listClass="divide-y divide-border"
          empty="No entries yet"
          render={(e) => (
            <li key={e.id} className="flex min-h-0 flex-col justify-center overflow-hidden">
              <ActivityLine entry={e} clip withDay />
            </li>
          )}
        />
      </div>
    </Frame>
  );
}

function Step({ stage: s, job }: { stage: TvJob['stages'][number]; job: TvJob }) {
  const isCurrent = s.id === job.current?.stageId && job.state !== 'cancelled';
  const look =
    s.status === 'done'
      ? { label: `Done ${formatDay(s.completedOn).slice(0, 5)}`, bar: 'bg-success', text: 'text-success' }
      : isCurrent && job.state === 'stuck'
        ? { label: 'Stuck', bar: 'bg-destructive', text: 'text-destructive' }
        : s.status === 'on_hold'
          ? { label: 'On hold', bar: 'bg-warning', text: 'text-warning' }
          : s.status === 'in_progress'
            ? { label: 'Running', bar: 'bg-primary', text: 'text-primary' }
            : isCurrent
              ? { label: 'Waiting to start', bar: 'bg-primary', text: 'text-primary' }
              : { label: 'To come', bar: 'bg-border', text: 'text-muted-foreground' };
  const where = s.vendorName ?? [s.machineNo, s.operatorName].filter(Boolean).join(' · ');
  return (
    <li
      aria-current={isCurrent ? 'step' : undefined}
      className={cn(
        'relative min-w-0 overflow-hidden rounded-lg border bg-card px-3 pb-2 pt-2.5',
        isCurrent ? 'border-foreground/60' : 'border-border',
      )}
    >
      <span aria-hidden="true" className={cn('absolute left-0 right-0 top-0 h-1', look.bar)} />
      <p className="truncate font-heading text-sm font-semibold">
        {s.sequence}. {s.name}
      </p>
      <p className={cn('truncate text-xs font-semibold', look.text)}>{look.label}</p>
      <p className="min-h-4 truncate text-xs text-muted-foreground">
        {where || (s.holdReason ? HOLD_REASONS[s.holdReason] : '')}
      </p>
      <p className="min-h-4 truncate text-xs tabular-nums text-muted-foreground">
        {s.status === 'done' && s.receivedQty !== null ? (
          <>
            <span className="font-semibold text-foreground">{formatNumber(s.receivedQty - (s.rejectedQty ?? 0))}</span>{' '}
            good
            {s.rejectedQty ? <span className="text-destructive"> · {formatNumber(s.rejectedQty)} rej.</span> : null}
          </>
        ) : s.startedOn && s.status !== 'done' ? (
          `Since ${formatDay(s.startedOn)}`
        ) : null}
      </p>
    </li>
  );
}
