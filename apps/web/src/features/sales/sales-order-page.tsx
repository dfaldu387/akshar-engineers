import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Pencil, Printer, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import {
  dispatchSchema,
  rupeesInWords,
  type Dispatch,
  type DispatchInput,
  type SalesOrderDetail,
  type SalesOrderLine,
} from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PrintDocument, PrintHeading, PrintTable, PrintTotals } from '../../components/common/print-document';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatMoney, formatNumber, shopToday } from '../../lib/format';
import { salesService } from '../../services/erp.service';
import { OrderChat } from '../chat/order-chat';
import { ExternalInvoiceDialog } from '../invoices/external-invoice-dialog';
import { InfoGrid, OrderHeader, Section } from '../orders/order-parts';
import { SalesOrderPrint } from '../orders/order-prints';
import { TotalsList } from '../orders/line-items';
import { StateBadge } from '../planning/planning-parts';
import { WorkOrderFormDialog } from '../planning/work-order-form-dialog';
import { RemarkBox } from './remark-box';
import { SalesOrderForm } from './sales-order-form';

export function SalesOrderPage() {
  const { orderId = '' } = useParams();
  const query = useQuery({ queryKey: ['sales-orders', orderId], queryFn: () => salesService.get(orderId) });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  return <SalesOrder order={query.data} />;
}

function SalesOrder({ order }: { order: SalesOrderDetail }) {
  const queryClient = useQueryClient();
  const canRecord = usePermission('sales.record');
  const canEdit = usePermission('sales.edit');
  const canRaise = usePermission('planning.create');
  const canOpenJobs = usePermission('planning.view');
  const [editing, setEditing] = useState(false);
  /** What prints: the shop's sales order, or for one printout the acceptance with rates sent to the customer. */
  const [paper, setPaper] = useState<'order' | 'acceptance'>('order');
  const printAcceptance = () => {
    flushSync(() => setPaper('acceptance'));
    window.addEventListener('afterprint', () => setPaper('order'), { once: true });
    window.print();
  };
  const [dispatching, setDispatching] = useState<SalesOrderLine | null>(null);
  const [raising, setRaising] = useState<SalesOrderLine | null>(null);
  const canInvoice = usePermission('invoices.create');
  const canOpenInvoices = usePermission('invoices.view');
  const [billing, setBilling] = useState<Dispatch | null>(null);
  const [removing, setRemoving] = useState<Dispatch | null>(null);
  const remove = useMutation({
    mutationFn: (d: Dispatch) => salesService.removeDispatch(order.id, d.id),
    onSuccess: () => {
      toast.success('Dispatch removed');
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setRemoving(null),
  });
  const active = order.status !== 'cancelled' && order.status !== 'closed';
  const lineName = (id: string) => order.lines.find((l) => l.id === id)?.partName;

  const columns: Column<SalesOrderLine>[] = [
    {
      key: 'part',
      sort: (l) => l.partName,
      header: 'Part',
      cell: (l) => (
        <div className="min-w-36">
          <p className="font-medium">{l.partName}</p>
          <p className="text-xs text-muted-foreground">{[l.partCode, l.size, l.metal].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    {
      key: 'delivery',
      sort: (l) => l.deliveryDate,
      header: 'Delivery',
      className: 'whitespace-nowrap tabular-nums',
      cell: (l) => formatDay(l.deliveryDate),
    },
    {
      key: 'qty',
      sort: (l) => l.qty,
      header: 'Ordered',
      className: 'text-right tabular-nums',
      cell: (l) => formatNumber(l.qty),
    },
    {
      key: 'sent',
      sort: (l) => l.dispatched,
      header: 'Dispatched',
      className: 'text-right tabular-nums',
      cell: (l) => formatNumber(l.dispatched),
    },
    {
      key: 'left',
      sort: (l) => l.qty - l.dispatched,
      header: 'Balance',
      className: 'text-right font-semibold tabular-nums',
      cell: (l) => formatNumber(Math.max(0, l.qty - l.dispatched)),
    },
    {
      key: 'rate',
      sort: (l) => l.rate,
      header: 'Rate',
      className: 'text-right tabular-nums',
      cell: (l) => formatMoney(l.rate),
    },
    {
      key: 'amount',
      sort: (l) => l.qty * l.rate,
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (l) => formatMoney(l.qty * l.rate),
    },
    {
      key: 'jobs',
      sort: (l) => l.workOrders[0]?.woNo,
      header: 'Work order',
      cell: (l) => (
        <ul className="space-y-1">
          {l.workOrders.map((w) => (
            <li key={w.id} className="flex items-center gap-1.5 whitespace-nowrap">
              {canOpenJobs ? (
                <Link to={`/work-orders/${w.id}`} className="font-semibold text-primary hover:underline">
                  {w.woNo}
                </Link>
              ) : (
                w.woNo
              )}
              <StateBadge state={w.state} />
              {w.stage && w.state !== 'cancelled' ? (
                <span className="text-xs text-muted-foreground">{w.stage}</span>
              ) : null}
            </li>
          ))}
          {l.workOrders.length === 0 ? <li className="text-muted-foreground">—</li> : null}
        </ul>
      ),
    },
    {
      key: 'remark',
      sort: (l) => l.remark,
      header: 'Remark',
      cell: (l) =>
        canEdit && order.status !== 'cancelled' ? (
          <RemarkBox orderId={order.id} line={l} />
        ) : (
          <span className="whitespace-pre-line">{l.remark ?? '—'}</span>
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (l) => {
        const inProduction = l.workOrders.some((w) => w.state !== 'completed' && w.state !== 'cancelled');
        if (!active) return null;
        return (
          <div className="flex flex-col items-stretch gap-1.5">
            {canRaise && l.dispatched < l.qty && !inProduction ? (
              <Button size="sm" variant="outline" onClick={() => setRaising(l)}>
                <ClipboardList aria-hidden="true" /> Raise work order
              </Button>
            ) : null}
            {canRecord && !inProduction ? (
              <Button size="sm" variant="outline" onClick={() => setDispatching(l)}>
                <Truck aria-hidden="true" /> Dispatch
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];
  const sentColumns: Column<Dispatch>[] = [
    {
      key: 'date',
      sort: (d) => d.dispatchedOn,
      header: 'Date',
      className: 'whitespace-nowrap tabular-nums',
      cell: (d) => formatDay(d.dispatchedOn),
    },
    { key: 'part', sort: (d) => lineName(d.lineId), header: 'Part', cell: (d) => lineName(d.lineId) },
    {
      key: 'qty',
      sort: (d) => d.qty,
      header: 'Qty',
      className: 'text-right tabular-nums',
      cell: (d) => formatNumber(d.qty),
    },
    {
      key: 'kg',
      sort: (d) => d.weightKg,
      header: 'Weight (kg)',
      className: 'text-right tabular-nums',
      cell: (d) => d.weightKg ?? '—',
    },
    {
      key: 'invoice',
      sort: (d) => d.invoiceNo,
      header: 'Invoice No.',
      cell: (d) => (
        <span className="flex items-center gap-1 whitespace-nowrap">
          {d.invoiceId && canOpenInvoices ? (
            <Link to={`/invoices/${d.invoiceId}`} className="font-semibold text-primary hover:underline">
              {d.invoiceNo}
            </Link>
          ) : (
            (d.invoiceNo ?? '—')
          )}
          {d.invoiceNo && !d.invoiceId && canInvoice ? (
            <Button variant="ghost" size="icon" aria-label="Change invoice number" onClick={() => setBilling(d)}>
              <Pencil aria-hidden="true" />
            </Button>
          ) : null}
        </span>
      ),
    },
    {
      key: 'note',
      sort: (d) => d.workOrderNo ?? d.note,
      header: 'Note',
      cell: (d) => (d.workOrderNo ? `From work order ${d.workOrderNo}` : (d.note ?? '—')),
    },
    {
      key: 'remove',
      header: <span className="sr-only">Actions</span>,
      className: 'w-10',
      cell: (d) =>
        canRecord && active && !d.workOrderNo && !d.invoiceId ? (
          <Button variant="ghost" size="icon" aria-label="Remove dispatch" onClick={() => setRemoving(d)}>
            <Trash2 aria-hidden="true" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3">
      <OrderHeader
        path="sales-orders"
        id={order.id}
        number={order.orderNo}
        subtitle={`${order.customer.name} · ${order.customer.code}`}
        status={order.status}
        onEdit={() => setEditing(true)}
      >
        <Button variant="outline" onClick={printAcceptance}>
          <Printer aria-hidden="true" /> Order acceptance
        </Button>
        <OrderChat type="sales_order" id={order.id} />
      </OrderHeader>
      <Section title="Items">
        <DataTable caption="Items on this order" columns={columns} rows={order.lines} rowKey={(l) => l.id} />
        <TotalsList totals={order.totals} gstRate={order.gstRate} className="ml-auto w-72 border-t border-border p-4" />
      </Section>
      <Section title="Dispatches">
        <DataTable
          caption="Dispatches"
          columns={sentColumns}
          rows={order.dispatches}
          rowKey={(d) => d.id}
          emptyState={<EmptyState title="Nothing dispatched yet" />}
        />
      </Section>
      <Section title="Order details">
        <InfoGrid
          items={[
            ['Order date', formatDay(order.orderDate)],
            ['Customer PO No.', order.poNo],
            ['PO date', formatDay(order.poDate)],
            ['Delivery terms', order.deliveryTerms],
            ['Payment terms', order.paymentTerms],
            ['City', order.customer.city],
            ['Entered by', order.createdBy],
            ['Remarks', order.remarks],
          ]}
        />
      </Section>

      {editing ? <SalesOrderForm order={order} onClose={() => setEditing(false)} /> : null}
      {raising ? (
        <WorkOrderFormDialog
          fromSalesLine={{
            salesOrderLineId: raising.id,
            values: {
              customerCode: order.customer.code ?? '',
              poNo: order.poNo,
              poDate: order.poDate,
              deliveryDate: raising.deliveryDate,
              partCode: raising.partCode,
              partName: raising.partName,
              rmSize: raising.size,
              metal: raising.metal,
              rawWeight: raising.unitWeight,
              orderQty: Math.max(1, raising.qty - raising.dispatched),
              jobQty: Math.max(1, raising.qty - raising.dispatched),
              category: /ball/i.test(raising.partName) ? 'ball' : /stem/i.test(raising.partName) ? 'stem' : 'other',
            },
          }}
          onClose={() => setRaising(null)}
        />
      ) : null}
      {dispatching ? (
        <RecordDialog<DispatchInput>
          schema={dispatchSchema}
          defaults={{
            lineId: dispatching.id,
            dispatchedOn: shopToday(),
            qty: Math.max(0, dispatching.qty - dispatching.dispatched) || '',
            weightKg: '',
            invoiceNo: '',
            note: '',
          }}
          title="Record dispatch"
          description={`${dispatching.partName} · ${formatNumber(dispatching.qty)} ordered, ${formatNumber(dispatching.dispatched)} dispatched so far`}
          submitLabel="Record dispatch"
          onClose={() => setDispatching(null)}
          onSave={async (input) => {
            await salesService.dispatch(order.id, input);
            toast.success('Dispatch recorded');
          }}
        >
          {(form) => {
            const over = Number(form.watch('qty')) - Math.max(0, dispatching.qty - dispatching.dispatched);
            return (
              <FieldGrid
                form={form}
                fields={[
                  { name: 'dispatchedOn', label: 'Dispatch date', type: 'date', required: true, wide: true },
                  {
                    name: 'qty',
                    label: 'Quantity',
                    type: 'number',
                    required: true,
                    wide: true,
                    hint: over > 0 ? `${formatNumber(over)} more than the balance` : undefined,
                  },
                  { name: 'weightKg', label: 'Weight (kg)', type: 'number', step: '0.001', wide: true },
                  {
                    name: 'invoiceNo',
                    label: 'Invoice No.',
                    wide: true,
                    hint: 'Leave blank to raise the invoice here. Fill in only if it was billed elsewhere.',
                  },
                  { name: 'note', label: 'Note', type: 'textarea' },
                ]}
              />
            );
          }}
        </RecordDialog>
      ) : null}
      {billing ? (
        <ExternalInvoiceDialog
          dispatchId={billing.id}
          invoiceNo={billing.invoiceNo}
          what={`${lineName(billing.lineId)} · ${formatNumber(billing.qty)} pcs`}
          onClose={() => setBilling(null)}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this dispatch?"
        description={removing ? `${formatNumber(removing.qty)} pieces go back to the balance of the order.` : ''}
        confirmLabel="Remove dispatch"
        tone="destructive"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />

      {paper === 'acceptance' ? (
        <PrintDocument title="Order Acceptance" formNo="F/MKT/08(00/01.06.18)">
          <PrintHeading
            party={order.customer}
            details={[
              ['Order No.', order.orderNo],
              ['Order Date', formatDay(order.orderDate)],
              ['PO No.', order.poNo],
              ['PO Date', order.poDate && formatDay(order.poDate)],
              ['Delivery Terms', order.deliveryTerms],
            ]}
          />
          <PrintTable
            rows={order.lines}
            columns={[
              { header: 'Sr.', cell: (_l, i) => i + 1 },
              {
                header: 'Product Name',
                cell: (l) => (
                  <>
                    {[l.partCode, l.partName].filter(Boolean).join('-')}
                    {l.size ? <div>{l.size}</div> : null}
                  </>
                ),
              },
              { header: 'Metal', cell: (l) => l.metal },
              {
                header: 'WO No.',
                cell: (l) =>
                  l.workOrders
                    .filter((w) => w.state !== 'cancelled')
                    .map((w) => w.woNo)
                    .join(', ') || '-',
              },
              { header: 'Delivery', cell: (l) => l.deliveryDate && formatDay(l.deliveryDate) },
              { header: 'Qty', numeric: true, cell: (l) => formatNumber(l.qty) },
              { header: 'Rate', numeric: true, cell: (l) => formatMoney(l.rate) },
              { header: 'Amount', numeric: true, cell: (l) => formatMoney(l.qty * l.rate) },
            ]}
            footer={[
              '',
              'Total',
              '',
              '',
              '',
              formatNumber(order.lines.reduce((n, l) => n + l.qty, 0)),
              '',
              formatMoney(order.totals.subTotal),
            ]}
          />
          <PrintTotals
            words={rupeesInWords(order.totals.grandTotal)}
            totals={<TotalsList totals={order.totals} gstRate={order.gstRate} />}
            notes={[
              ['Payment Terms', order.paymentTerms],
              ['Remarks', order.remarks],
            ]}
          />
        </PrintDocument>
      ) : (
        <SalesOrderPrint order={order} />
      )}
    </div>
  );
}
