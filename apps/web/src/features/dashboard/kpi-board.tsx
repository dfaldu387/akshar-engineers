import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { REJECTION_REASON_LABELS, STAGE_TYPE_LABELS, type KpiDashboard, type KpiPeriod } from '@akshar/shared';
import { DataTable } from '../../components/common/data-table';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { dashboardService } from '../../services/dashboard.service';
import { PLANNING_KEY, planningService } from '../../services/planning.service';
import { plural } from '../planning/planning-parts';
import { KpiChart } from './kpi-chart';
import { KpiTile, NowTile, shortMoney } from './kpi-tile';
import { ProductionSummary } from './production-summary';

const PERIODS: Array<{ value: KpiPeriod; label: string }> = [
  { value: 'month', label: 'This month' },
  { value: 'quarter', label: 'Last 3 months' },
  { value: 'half', label: 'Last 6 months' },
  { value: 'year', label: 'This financial year' },
];
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });

/** The business at a glance: how it stands today, then how the chosen period went. */
export function KpiBoard() {
  const [period, setPeriod] = useState<KpiPeriod>('quarter');
  const canPlan = usePermission('planning.view');
  const kpis = useQuery({
    queryKey: ['dashboard', 'kpis', period],
    queryFn: () => dashboardService.kpis(period),
    placeholderData: keepPreviousData,
    refetchInterval: 300_000,
  });
  if (kpis.isPending) return <LoadingSkeleton rows={10} />;
  if (kpis.isError) return <ErrorState message={kpis.error.message} onRetry={() => kpis.refetch()} />;
  const k = kpis.data;
  return (
    <div className="space-y-5">
      <Today k={k} />
      {canPlan ? <ProductionSummary /> : null}
      <section aria-labelledby="period-heading" className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id="period-heading" className="text-base font-semibold">
            Performance
          </h2>
          <FilterDropdown label="Period" value={period} onChange={(v) => setPeriod(v as KpiPeriod)} options={PERIODS} />
          <p className="text-xs text-muted-foreground">
            {formatDay(k.from)} to {formatDay(k.to)}, compared with {formatDay(k.previousFrom)} to{' '}
            {formatDay(k.previousTo)}
          </p>
        </div>
        <div className={cn('space-y-3 transition-opacity', kpis.isPlaceholderData && 'opacity-60')}>
          <Period k={k} />
        </div>
      </section>
      {k.sales && k.sales.late.length > 0 ? <LateItems sales={k.sales} /> : null}
    </div>
  );
}

function Today({ k }: { k: KpiDashboard }) {
  const { sales, purchase, stock, invoices } = k;
  if (!sales && !purchase && !stock && !invoices) return null;
  return (
    <section aria-labelledby="today-heading" className="space-y-2">
      <h2 id="today-heading" className="text-base font-semibold">
        Today
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {sales ? (
          <>
            <NowTile
              label="Pieces to dispatch"
              value={formatNumber(sales.pendingQty)}
              hint={`${plural(sales.pendingOrders, 'order')} open`}
              to="/sales-orders"
            />
            <NowTile
              label="Value to dispatch"
              value={shortMoney(sales.pendingValue)}
              hint={
                sales.unpricedLines > 0
                  ? `Too low: ${plural(sales.unpricedLines, 'item')} without a real rate`
                  : 'Without GST'
              }
              to="/sales-orders"
            />
            <NowTile
              label="Late order items"
              value={formatNumber(sales.lateLines)}
              hint="Past their delivery date"
              alert={sales.lateLines > 0}
              to="/sales-orders"
            />
          </>
        ) : null}
        {purchase ? (
          <NowTile
            label="Late purchase orders"
            value={formatNumber(purchase.lateOrders)}
            hint={`Of ${plural(purchase.pendingOrders, 'open order')}`}
            alert={purchase.lateOrders > 0}
            to="/purchase-orders"
          />
        ) : null}
        {stock ? (
          <NowTile
            label="Material in stock"
            value={`${formatNumber(Math.round(stock.kg))} kg`}
            hint={
              stock.value === null
                ? plural(stock.lots, 'lot')
                : `${plural(stock.lots, 'lot')}, ${shortMoney(stock.value)}`
            }
            to="/stock"
          />
        ) : null}
        {invoices ? (
          <NowTile
            label="Dispatches to invoice"
            value={formatNumber(invoices.unbilledDispatches)}
            hint="Sent, no invoice yet"
            to="/invoices"
          />
        ) : null}
      </div>
    </section>
  );
}

function Period({ k }: { k: KpiDashboard }) {
  const { sales, quality, machines, purchase, invoices } = k;
  const before = `${formatDay(k.previousFrom)} to ${formatDay(k.previousTo)}`;
  const tiles: ReactNode[] = [];
  if (sales) {
    tiles.push(
      <KpiTile key="orders" label="Orders received" figure={sales.orders} good="up" before={before} />,
      <KpiTile key="value" label="Order value" figure={sales.value} unit="money" good="up" before={before} />,
      <KpiTile key="sent" label="Pieces dispatched" figure={sales.dispatchedQty} good="up" before={before} />,
      <KpiTile
        key="ontime"
        label="On-time delivery"
        figure={sales.onTime}
        unit="percent"
        good="up"
        before={before}
        hint={`${plural(sales.linesDue, 'item')} fell due`}
      />,
    );
  }
  if (quality) {
    tiles.push(
      <KpiTile key="jobs" label="Work orders completed" figure={quality.jobsDispatched} good="up" before={before} />,
      <KpiTile
        key="lead"
        label="Lead time"
        figure={quality.leadDays}
        unit="days"
        good="down"
        before={before}
        hint="Route card to dispatch, average"
      />,
      <KpiTile
        key="rejection"
        label="Rejection"
        figure={quality.rejection}
        unit="percent"
        good="down"
        before={before}
        hint="Pieces of completed work orders"
      />,
    );
  }
  if (machines) {
    tiles.push(
      <KpiTile
        key="efficiency"
        label="Machine efficiency"
        figure={machines.efficiency}
        unit="percent"
        good="up"
        before={before}
        hint="From the production log"
      />,
      <KpiTile
        key="down"
        label="Machine downtime"
        figure={machines.downtimeMin}
        unit="minutes"
        good="down"
        before={before}
      />,
    );
  }
  if (purchase) {
    tiles.push(
      <KpiTile key="bought" label="Material received" figure={purchase.receivedValue} unit="money" before={before} />,
    );
  }
  if (invoices) {
    tiles.push(
      <KpiTile
        key="billed"
        label="Invoiced"
        figure={invoices.billed}
        unit="money"
        good="up"
        before={before}
        hint="Without GST"
      />,
    );
  }
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{tiles}</dl>
      <div className="grid gap-3 lg:grid-cols-2">
        {sales ? (
          <>
            <KpiChart
              title="Ordered and dispatched"
              description={`Pieces per ${sales.trendBy}`}
              rows={sales.trend.map((t) => ({
                ...t,
                name: sales.trendBy === 'month' ? monthName.format(new Date(t.start)) : formatDay(t.start).slice(0, 5),
              }))}
              nameKey="name"
              nameLabel={sales.trendBy === 'month' ? 'Month' : 'Week from'}
              series={[
                { key: 'ordered', label: 'Ordered', colour: 'main' },
                { key: 'dispatched', label: 'Dispatched', colour: 'second' },
              ]}
              empty="No orders in this period"
            />
            <KpiChart
              title="Still to dispatch, by customer"
              description="Pieces today, for the customers with the most"
              rows={sales.customers.map((c) => ({ ...c, inTime: c.pendingQty - c.lateQty }))}
              nameKey="name"
              nameLabel="Customer"
              layout="across"
              stacked
              series={[
                { key: 'inTime', label: 'Not due yet', colour: 'main' },
                { key: 'lateQty', label: 'Late', colour: 'bad' },
              ]}
              empty="Everything is dispatched"
            />
          </>
        ) : null}
        {quality ? <Stages /> : null}
        {quality ? (
          <KpiChart
            title="Rejection by cause"
            description="Pieces, from work orders completed in the period"
            rows={quality.causes.map((c) => ({ ...c, name: REJECTION_REASON_LABELS[c.reason] }))}
            nameKey="name"
            nameLabel="Cause"
            layout="across"
            series={[{ key: 'qty', label: 'Pieces', colour: 'main' }]}
            empty={
              quality.jobsDispatched.value ? 'No pieces were rejected' : 'No work order was completed in this period'
            }
          />
        ) : null}
        {machines ? (
          <KpiChart
            title="Efficiency by machine"
            description="Made against what the cycle time allows"
            rows={machines.byMachine}
            nameKey="name"
            nameLabel="Machine"
            layout="across"
            unit="%"
            target={{ value: 100, label: 'Target 100%' }}
            series={[{ key: 'efficiency', label: 'Efficiency', colour: 'main' }]}
            empty="No production was logged in this period"
          />
        ) : null}
      </div>
    </>
  );
}

/** Shares its data with the production summary above, so both always agree. */
function Stages() {
  const board = useQuery({
    queryKey: [...PLANNING_KEY, 'board'],
    queryFn: async () => (await planningService.board()).data,
  });
  const rows = (board.data?.stages ?? [])
    .filter((s) => s.jobs > 0)
    .map((s) => ({ name: STAGE_TYPE_LABELS[s.type], late: s.stuck, rest: s.jobs - s.stuck }));
  return (
    <KpiChart
      title="Open work orders by stage"
      description="Where the jobs stand today"
      rows={rows}
      nameKey="name"
      nameLabel="Stage"
      layout="across"
      stacked
      series={[
        { key: 'rest', label: 'Within the time limit', colour: 'main' },
        { key: 'late', label: 'Stuck', colour: 'bad' },
      ]}
      empty="No open work orders"
    />
  );
}

function LateItems({ sales }: { sales: NonNullable<KpiDashboard['sales']> }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border">
        <CardTitle>Late order items</CardTitle>
        <CardDescription>
          {sales.lateLines > sales.late.length
            ? `The ${sales.late.length} longest overdue of ${formatNumber(sales.lateLines)}`
            : 'Longest overdue first'}
        </CardDescription>
      </CardHeader>
      <DataTable
        caption="Late order items"
        rows={sales.late}
        rowKey={(r) => r.lineId}
        columns={[
          {
            key: 'order',
            header: 'Sales order',
            sort: (r) => r.orderNo,
            cell: (r) => (
              <Link to={`/sales-orders/${r.orderId}`} className="font-semibold text-primary hover:underline">
                {r.orderNo}
              </Link>
            ),
          },
          {
            key: 'customer',
            header: 'Customer',
            sort: (r) => r.customerName,
            cell: (r) => r.customerName,
            hideBelow: 'md',
          },
          { key: 'part', header: 'Part', sort: (r) => r.partName, cell: (r) => r.partName },
          {
            key: 'qty',
            header: 'Pending',
            sort: (r) => r.pendingQty,
            cell: (r) => formatNumber(r.pendingQty),
            className: 'text-right tabular-nums',
          },
          {
            key: 'due',
            header: 'Due',
            sort: (r) => r.deliveryDate,
            cell: (r) => formatDay(r.deliveryDate),
            className: 'whitespace-nowrap tabular-nums',
          },
          {
            key: 'late',
            header: 'Late by',
            sort: (r) => r.daysLate,
            cell: (r) => plural(r.daysLate, 'day'),
            className: 'whitespace-nowrap text-right tabular-nums text-destructive',
          },
        ]}
      />
    </Card>
  );
}
