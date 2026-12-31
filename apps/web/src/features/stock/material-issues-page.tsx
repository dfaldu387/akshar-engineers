import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, PackageMinus, PackagePlus, Printer } from 'lucide-react';
import { toast } from 'sonner';
import type { MaterialIssueDetail, MaterialIssueListItem } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { PrintDocument, PrintTable } from '../../components/common/print-document';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { usePermission } from '../../hooks/use-auth';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useTable } from '../../hooks/use-table';
import { formatDay, formatNumber } from '../../lib/format';
import { stockService } from '../../services/erp.service';
import { InfoGrid, Section } from '../orders/order-parts';
import { MaterialIssueForm } from './material-issue-form';

function Tags({ kind, isCancelled }: { kind: 'issue' | 'return'; isCancelled: boolean }) {
  return (
    <>
      {kind === 'return' ? <Badge tone="primary">Return</Badge> : null}
      {isCancelled ? <Badge tone="neutral">Cancelled</Badge> : null}
    </>
  );
}

const COLUMNS: Column<MaterialIssueListItem>[] = [
  {
    key: 'no',
    sort: true,
    header: 'Slip No.',
    cell: (m) => (
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <Link
          to={`/material-issues/${m.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-semibold tabular-nums text-primary hover:underline"
        >
          {m.issueNo}
        </Link>
        <Tags {...m} />
      </span>
    ),
  },
  {
    key: 'date',
    sort: true,
    header: 'Date',
    className: 'whitespace-nowrap tabular-nums',
    cell: (m) => formatDay(m.issuedOn),
  },
  {
    key: 'wo',
    sort: true,
    header: 'Work order',
    cell: (m) => (
      <>
        <p className="font-medium">{m.woNo}</p>
        <p className="text-xs text-muted-foreground">{m.partName}</p>
      </>
    ),
  },
  { key: 'material', sort: true, header: 'Material', hideBelow: 'md', cell: (m) => m.materials },
  {
    key: 'kg',
    sort: true,
    header: 'Kg',
    className: 'text-right tabular-nums',
    cell: (m) => (m.kg ? m.kg.toFixed(3) : '—'),
  },
  {
    key: 'nos',
    sort: true,
    header: 'Nos',
    className: 'text-right tabular-nums',
    cell: (m) => (m.nos ? formatNumber(m.nos) : '—'),
  },
];

export function MaterialIssuesPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<'issue' | 'return' | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced]);
  const params = { ...table.params, search: debounced };
  const list = useQuery({
    queryKey: ['material-issues', params],
    queryFn: () => stockService.issues(params),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Material Issues"
        description="Material given to work orders, and surplus brought back"
        actions={
          <PermissionGuard allOf={['stock.record']}>
            <Button variant="outline" onClick={() => setForm('return')}>
              <PackagePlus aria-hidden="true" /> Return material
            </Button>
            <Button onClick={() => setForm('issue')}>
              <PackageMinus aria-hidden="true" /> Issue material
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Slip, work order, material, heat"
            label="Search material issues"
          />
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Material issues, newest first"
            columns={COLUMNS}
            rows={list.data?.data ?? []}
            rowKey={(m) => m.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            onRowClick={(m) => navigate(`/material-issues/${m.id}`)}
            emptyState={<EmptyState title={debounced ? 'No slips match' : 'No material issued yet'} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {form ? <MaterialIssueForm kind={form} onClose={() => setForm(null)} /> : null}
    </div>
  );
}

type Line = MaterialIssueDetail['lines'][number];
const LINE_COLUMNS: Column<Line>[] = [
  {
    key: 'material',
    sort: (l) => l.description,
    header: 'Material',
    cell: (l) => (
      <div className="min-w-44">
        <Link to={`/stock/${l.lotId}`} className="font-semibold text-primary hover:underline">
          {l.description}
        </Link>
        <p className="text-xs text-muted-foreground">{l.size}</p>
      </div>
    ),
  },
  { key: 'metal', sort: (l) => l.metal, header: 'Metal', cell: (l) => l.metal },
  { key: 'batch', sort: (l) => l.batchNo, header: 'Batch', cell: (l) => l.batchNo ?? '—' },
  { key: 'heat', sort: (l) => l.heatNo, header: 'Heat No.', cell: (l) => l.heatNo ?? '—' },
  {
    key: 'kg',
    sort: (l) => l.qtyKg,
    header: 'Kg',
    className: 'text-right tabular-nums',
    cell: (l) => l.qtyKg?.toFixed(3) ?? '—',
  },
  {
    key: 'nos',
    sort: (l) => l.qtyNos,
    header: 'Nos',
    className: 'text-right tabular-nums',
    cell: (l) => l.qtyNos ?? '—',
  },
];

export function MaterialIssuePage() {
  const { issueId = '' } = useParams();
  const queryClient = useQueryClient();
  const canOpenJobs = usePermission('planning.view');
  const [confirming, setConfirming] = useState(false);
  const query = useQuery({ queryKey: ['material-issues', issueId], queryFn: () => stockService.issue(issueId) });
  const cancel = useMutation({
    mutationFn: () => stockService.cancelIssue(issueId),
    onSuccess: () => {
      toast.success('Entry cancelled');
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setConfirming(false),
  });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  const m = query.data;
  const issuing = m.kind === 'issue';
  const inBatches = m.lines.some((l) => l.batchNo);
  const kg = m.lines.reduce((n, l) => n + (l.qtyKg ?? 0), 0);
  const nos = m.lines.reduce((n, l) => n + (l.qtyNos ?? 0), 0);
  const title = issuing ? 'Material Issue Slip' : 'Material Return Slip';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            {m.issueNo} <Tags {...m} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {issuing ? 'Issued to' : 'Returned from'} {m.woNo} · {m.partName}
          </p>
        </div>
        {m.isCancelled ? null : (
          <PermissionGuard allOf={['stock.delete']}>
            <Button variant="outline" onClick={() => setConfirming(true)}>
              <Ban aria-hidden="true" /> Cancel slip
            </Button>
          </PermissionGuard>
        )}
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Print
        </Button>
      </div>
      <Section title="Material">
        <DataTable
          caption="Material on this slip"
          columns={LINE_COLUMNS.filter((c) => c.key !== 'batch' || inBatches)}
          rows={m.lines}
          rowKey={(l) => l.id}
        />
        <p className="border-t border-border px-4 py-2 text-right text-sm font-semibold tabular-nums">
          Total {kg.toFixed(3)} kg · {formatNumber(nos)} nos
        </p>
      </Section>
      <Section title="Details">
        <InfoGrid
          items={[
            ['Date', formatDay(m.issuedOn)],
            [
              'Work order',
              canOpenJobs ? (
                <Link to={`/work-orders/${m.workOrderId}`} className="text-primary hover:underline">
                  {m.woNo}
                </Link>
              ) : (
                m.woNo
              ),
            ],
            ['Job', `${m.jobMetal}, ${formatNumber(m.jobQty)} pcs`],
            [issuing ? 'Issued to' : 'Returned by', m.issuedTo],
            ['Entered by', m.createdBy],
            ['Note', m.note],
          ]}
        />
      </Section>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Cancel ${m.issueNo}?`}
        description={`Use this to correct a wrong entry. The material ${issuing ? 'goes back into stock' : 'counts as issued again'} and the route card is updated. This cannot be undone.`}
        confirmLabel="Cancel this slip"
        tone="destructive"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      />
      <PrintDocument title={m.isCancelled ? `${title} (Cancelled)` : title}>
        <dl className="mb-2 grid grid-cols-[auto_1fr_auto_1fr] gap-x-3 gap-y-0.5 border border-black p-2 text-[10px]">
          {[
            ['Slip No.', m.issueNo],
            ['Date', formatDay(m.issuedOn)],
            ['Work Order', m.woNo],
            ['Part', m.partName],
            ['Metal', m.jobMetal],
            ['Job Qty', formatNumber(m.jobQty)],
            [issuing ? 'Issued To' : 'Returned By', m.issuedTo],
            ['Note', m.note],
          ].map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-bold">{label}</dt>
              <dd>: {value || '-'}</dd>
            </div>
          ))}
        </dl>
        <PrintTable
          rows={m.lines}
          columns={[
            { header: 'Sr.', cell: (_l, i) => i + 1 },
            {
              header: 'Material Description',
              cell: (l) => [l.description, l.size, l.metal].filter(Boolean).join(' · '),
            },
            ...(inBatches ? [{ header: 'Batch No.', cell: (l: Line) => l.batchNo }] : []),
            { header: 'Heat No.', cell: (l) => l.heatNo },
            { header: 'Qty (Kg)', numeric: true, cell: (l) => l.qtyKg?.toFixed(3) },
            { header: 'Qty (Nos)', numeric: true, cell: (l) => l.qtyNos },
          ]}
          footer={['', 'Total', ...(inBatches ? [''] : []), '', kg.toFixed(3), formatNumber(nos)]}
        />
      </PrintDocument>
    </div>
  );
}
