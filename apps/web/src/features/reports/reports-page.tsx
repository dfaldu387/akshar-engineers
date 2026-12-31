import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import {
  REPORTS,
  type InvoiceRegisterRow,
  type IssueRegisterRow,
  type ProductionReport,
  type PurchaseRegisterRow,
  type RejectionRegisterRow,
  type ReportKey,
  type SalesRegisterRow,
} from '@akshar/shared';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { PageHeader } from '../../components/common/page-header';
import { PrintDocument, PrintTable } from '../../components/common/print-document';
import { Pagination } from '../../components/common/pagination';
import { SortButton, ariaSort } from '../../components/common/sort-button';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../hooks/use-auth';
import { useLocalRows } from '../../hooks/use-local-rows';
import { downloadCsv, type CsvValue } from '../../lib/csv';
import { formatDay, formatMoney, formatNumber, shopToday } from '../../lib/format';
import { cn } from '../../lib/utils';
import { reportService } from '../../services/erp.service';
import {
  LOG_COLUMNS,
  PURCHASE_COLUMNS,
  INVOICE_COLUMNS,
  ISSUE_COLUMNS,
  REJECTION_COLUMNS,
  SALES_COLUMNS,
  show,
  summaryColumns,
  totalOf,
  type ReportColumn,
} from './report-columns';

const REPORT_META: Record<ReportKey, { tab: string; title: string; formNo?: string; needs: string; dated: string }> = {
  sales: { tab: 'Orders', title: 'Order Register', formNo: 'F/MKT/03', needs: 'sales.view', dated: 'order date' },
  invoices: { tab: 'Invoices', title: 'Tax Invoice Register', needs: 'invoices.view', dated: 'invoice date' },
  issues: { tab: 'Material issue', title: 'Material Issue Register', needs: 'stock.view', dated: 'issue date' },
  purchase: {
    tab: 'Purchase',
    title: 'Purchase Register',
    formNo: 'F/PUR/02',
    needs: 'purchase.view',
    dated: 'GRN date',
  },
  production: {
    tab: 'Production',
    title: 'Production Report',
    formNo: 'F/PRD/05',
    needs: 'production.view',
    dated: 'log date',
  },
  rejections: {
    tab: 'Rejection',
    title: 'Rejection Register',
    formNo: 'F/QC/07',
    needs: 'planning.view',
    dated: 'dispatch date',
  },
};

/** First and last day of the month `offset` months from the one holding `today`. */
export function monthRange(today: string, offset = 0): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(new Date(Date.UTC(y, m - 1 + offset, 1))), to: iso(new Date(Date.UTC(y, m + offset, 0))) };
}
function periods(today: string): Record<string, { label: string; from: string; to: string }> {
  const [year, month] = today.split('-').map(Number) as [number, number];
  const fy = month >= 4 ? year : year - 1;
  return {
    today: { label: 'Today', from: today, to: today },
    month: { label: 'This month', ...monthRange(today) },
    last: { label: 'Last month', ...monthRange(today, -1) },
    year: { label: 'This financial year', from: `${fy}-04-01`, to: `${fy + 1}-03-31` },
  };
}

export function ReportsPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const available = REPORTS.filter((r) => can(REPORT_META[r].needs));
  const report = available.find((r) => r === params.get('report')) ?? available[0];
  const presets = periods(shopToday());
  const [range, setRange] = useState({ from: presets.month!.from, to: presets.month!.to });
  const [pendingOnly, setPendingOnly] = useState(false);
  const preset = Object.keys(presets).find((k) => presets[k]!.from === range.from && presets[k]!.to === range.to) ?? '';

  const query = useQuery({
    queryKey: ['reports', report, range, pendingOnly],
    queryFn: () =>
      reportService.get<unknown>(report!, { ...range, ...(report === 'sales' && pendingOnly ? { pendingOnly } : {}) }),
    enabled: Boolean(report && range.from && range.to),
  });
  if (!report) {
    return (
      <EmptyState title="No reports available" description="Your role does not include any module that has a report." />
    );
  }
  const meta = REPORT_META[report];
  const period = `${formatDay(range.from)} to ${formatDay(range.to)}`;
  const shared = { title: meta.title, formNo: meta.formNo, period, file: `${report}-${range.from}-to-${range.to}.csv` };

  let body: ReactNode;
  if (query.isError) body = <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  else if (query.isPending) body = <LoadingSkeleton rows={8} />;
  else if (report === 'sales') {
    const rows = query.data as SalesRegisterRow[];
    const pending = rows.filter((r) => r.pendingQty > 0);
    body = (
      <Register
        {...shared}
        rows={rows}
        columns={SALES_COLUMNS}
        facts={[
          ['Items ordered', formatNumber(rows.length)],
          ['Items pending', formatNumber(pending.length)],
          ['Overdue', formatNumber(pending.filter((r) => r.deliveryDate && r.deliveryDate < shopToday()).length)],
          ['Order value', `₹ ${formatMoney(rows.reduce((n, r) => n + r.value, 0))}`],
        ]}
      />
    );
  } else if (report === 'invoices') {
    const rows = query.data as InvoiceRegisterRow[];
    const sum = (key: 'taxable' | 'total') => rows.reduce((n, r) => n + r[key], 0);
    body = (
      <Register
        {...shared}
        rows={rows}
        columns={INVOICE_COLUMNS}
        facts={[
          ['Invoices', formatNumber(rows.filter((r) => !r.isCancelled).length)],
          ['Taxable value', `₹ ${formatMoney(sum('taxable'))}`],
          ['GST', `₹ ${formatMoney(rows.reduce((n, r) => n + r.cgst + r.sgst + r.igst, 0))}`],
          ['Total', `₹ ${formatMoney(sum('total'))}`],
        ]}
      />
    );
  } else if (report === 'issues') {
    const rows = query.data as IssueRegisterRow[];
    const weight = (kind: 'issue' | 'return') =>
      `${formatNumber(Math.abs(rows.filter((r) => r.kind === kind).reduce((n, r) => n + (r.kg ?? 0), 0)))} kg`;
    body = (
      <Register
        {...shared}
        rows={rows}
        columns={ISSUE_COLUMNS}
        facts={[
          ['Work orders', formatNumber(new Set(rows.map((r) => r.woNo)).size)],
          ['Issued', weight('issue')],
          ['Returned', weight('return')],
          ['Net pieces', formatNumber(rows.reduce((n, r) => n + (r.nos ?? 0), 0))],
        ]}
      />
    );
  } else if (report === 'purchase') {
    const rows = query.data as PurchaseRegisterRow[];
    const both = rows.filter((r) => r.challanKg !== null && r.receivedKg !== null);
    body = (
      <Register
        {...shared}
        rows={rows}
        columns={PURCHASE_COLUMNS.filter(
          (c) => !c.header.startsWith('Challan') || rows.some((r) => r.challanNo || r.challanKg !== null),
        )}
        facts={[
          ['Items received', formatNumber(rows.length)],
          ['Weight received', `${formatNumber(rows.reduce((n, r) => n + (r.receivedKg ?? 0), 0))} kg`],
          ...(both.length
            ? ([
                [
                  'Short against challan',
                  `${both.reduce((n, r) => n + r.challanKg! - r.receivedKg!, 0).toFixed(3)} kg`,
                ],
              ] satisfies Array<[string, string]>)
            : []),
          ['Value', `₹ ${formatMoney(rows.reduce((n, r) => n + r.value, 0))}`],
        ]}
      />
    );
  } else if (report === 'rejections') {
    const rows = query.data as RejectionRegisterRow[];
    const total = rows.reduce((n, r) => n + r.totalQty, 0);
    const rejected = rows.reduce((n, r) => n + r.rejectedQty, 0);
    body = (
      <Register
        {...shared}
        rows={rows}
        columns={REJECTION_COLUMNS}
        facts={[
          ['Work orders dispatched', formatNumber(rows.length)],
          ['Total pieces', formatNumber(total)],
          ['Rejected', formatNumber(rejected)],
          ['Rejection', total ? `${((rejected / total) * 100).toFixed(2)}%` : '–'],
        ]}
      />
    );
  } else {
    const r = query.data as ProductionReport;
    const sum = (key: 'targetQty' | 'actualQty' | 'rejectedQty' | 'downtimeMin') =>
      r.entries.reduce((n, e) => n + e[key], 0);
    body = (
      <Register
        {...shared}
        rows={r.entries}
        columns={LOG_COLUMNS}
        facts={[
          ['Pieces made', formatNumber(sum('actualQty'))],
          ['Efficiency', sum('targetQty') ? `${((sum('actualQty') / sum('targetQty')) * 100).toFixed(1)}%` : '–'],
          ['Rejected', formatNumber(sum('rejectedQty'))],
          ['Downtime', `${formatNumber(sum('downtimeMin'))} min`],
        ]}
      >
        <div className="grid gap-3 xl:grid-cols-2">
          <ReportTable caption="By machine" columns={summaryColumns('Machine')} rows={r.byMachine} />
          <ReportTable caption="By operator" columns={summaryColumns('Operator')} rows={r.byOperator} />
        </div>
      </Register>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Reports" description="The company registers, filled in from the records of each module" />
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Reports" className="mr-auto flex flex-wrap rounded-lg border border-border bg-card p-0.5">
          {available.map((r) => (
            <button
              key={r}
              type="button"
              aria-current={r === report ? 'page' : undefined}
              onClick={() => setParams({ report: r }, { replace: true })}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium',
                r === report ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {REPORT_META[r].tab}
            </button>
          ))}
        </nav>
        {report === 'sales' ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={pendingOnly}
              onChange={(e) => setPendingOnly(e.target.checked)}
            />
            Pending only
          </label>
        ) : null}
        <FilterDropdown
          label="Period"
          value={preset}
          onChange={(key) => {
            const chosen = presets[key];
            if (chosen) setRange({ from: chosen.from, to: chosen.to });
          }}
          options={[
            ...(preset ? [] : [{ label: 'Custom period', value: '' }]),
            ...Object.entries(presets).map(([value, p]) => ({ value, label: p.label })),
          ]}
        />
        <Input
          type="date"
          required
          className="w-36"
          aria-label={`From ${meta.dated}`}
          value={range.from}
          onChange={(e) => setRange({ ...range, from: e.target.value })}
        />
        <span className="text-sm text-muted-foreground">to</span>
        <Input
          type="date"
          required
          className="w-36"
          aria-label={`To ${meta.dated}`}
          value={range.to}
          onChange={(e) => setRange({ ...range, to: e.target.value })}
        />
      </div>
      {body}
    </div>
  );
}

function Register<T>({
  title,
  formNo,
  period,
  file,
  rows,
  columns,
  facts,
  children,
}: {
  title: string;
  formNo?: string;
  period: string;
  file: string;
  rows: T[];
  columns: ReportColumn<T>[];
  facts: Array<[label: string, value: string]>;
  children?: ReactNode;
}) {
  const totals = columns.map((c) => totalOf(c, rows));
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border shadow-panel md:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label} className="bg-card px-4 py-2.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-heading text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {children}
      <ReportTable
        caption={title}
        columns={columns}
        rows={rows}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!rows.length}
              onClick={() =>
                downloadCsv(file, [
                  columns.map((c) => c.header),
                  ...rows.map((r) => columns.map((c) => c.value(r))),
                  columns.map((_c, i) => (i === 0 ? 'Total' : totals[i])),
                ])
              }
            >
              <Download aria-hidden="true" /> Export for Excel
            </Button>
            <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print
            </Button>
          </>
        }
      />
      <PrintDocument title={`${title} · ${period}`} formNo={formNo} landscape signature={false}>
        <PrintTable
          rows={rows}
          columns={columns.map((c) => ({
            header: c.header,
            numeric: Boolean(c.number),
            cell: (r: T) => show(c, c.value(r)),
          }))}
          footer={columns.map((c, i) => (i === 0 ? 'Total' : c.total ? show(c, totals[i]) : ''))}
        />
      </PrintDocument>
    </div>
  );
}

/** Registers hold dates as DD-MM-YYYY text; compared year first they sort by day. */
const sortable = (v: CsvValue) =>
  typeof v === 'string' && /^\d\d-\d\d-\d{4}$/.test(v) ? v.split('-').reverse().join('-') : v;

function ReportTable<T>({
  caption,
  columns,
  rows,
  actions,
}: {
  caption: string;
  columns: ReportColumn<T>[];
  rows: T[];
  actions?: ReactNode;
}) {
  const local = useLocalRows(rows, (header) => {
    const column = columns.find((c) => c.header === header);
    return column && ((r) => sortable(column.value(r)));
  });
  return (
    <Card className="overflow-hidden">
      <div className="flex min-h-11 items-center justify-between gap-2 border-b border-border px-4 py-1.5">
        <h2 className="text-base font-semibold">{caption}</h2>
        <div className="flex gap-2">{actions}</div>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="Nothing recorded in this period" />
      ) : (
        <div className="relative max-h-[60vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                {columns.map((c) => (
                  <th
                    key={c.header}
                    scope="col"
                    aria-sort={ariaSort(local.sort, c.header)}
                    className={cn('whitespace-nowrap px-3 py-2 font-semibold', c.number && 'text-right')}
                  >
                    <SortButton by={c.header} sort={local.sort} onSort={local.onSort}>
                      {c.header}
                    </SortButton>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {local.rows.map((r, i) => (
                <tr key={i} className="hover:bg-muted/50">
                  {columns.map((c) => {
                    const text = show(c, c.value(r));
                    return (
                      <td
                        key={c.header}
                        className={cn('whitespace-nowrap px-3 py-1.5 tabular-nums', c.number && 'text-right')}
                      >
                        {c.to ? (
                          <Link to={c.to(r)} className="font-semibold text-primary hover:underline">
                            {text}
                          </Link>
                        ) : (
                          text
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 border-t border-border bg-muted font-semibold">
              <tr>
                {columns.map((c, i) => (
                  <td
                    key={c.header}
                    className={cn('whitespace-nowrap px-3 py-2 tabular-nums', c.number && 'text-right')}
                  >
                    {i === 0 ? 'Total' : c.total ? show(c, totalOf(c, rows)) : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {local.meta ? <Pagination meta={local.meta} {...local.paging} /> : null}
    </Card>
  );
}
