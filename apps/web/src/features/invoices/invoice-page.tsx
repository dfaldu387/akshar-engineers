import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { GST_STATES, rupeesInWords, type InvoiceDetail } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { PrintDocument, PrintHeading, PrintTable, PrintTotals } from '../../components/common/print-document';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { invoiceService } from '../../services/erp.service';
import { TotalsList } from '../orders/line-items';
import { InfoGrid, Section } from '../orders/order-parts';

type Line = InvoiceDetail['lines'][number];
/** GST rules ask for three marked copies when goods are supplied. */
const COPIES = ['Original for recipient', 'Duplicate for transporter', 'Triplicate for supplier'];

export function InvoicePage() {
  const { invoiceId = '' } = useParams();
  const queryClient = useQueryClient();
  const canOpenOrders = usePermission('sales.view');
  const [confirming, setConfirming] = useState(false);
  const query = useQuery({ queryKey: ['invoices', invoiceId], queryFn: () => invoiceService.get(invoiceId) });
  const cancel = useMutation({
    mutationFn: () => invoiceService.cancel(invoiceId),
    onSuccess: () => {
      toast.success('Invoice cancelled');
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setConfirming(false),
  });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  const inv = query.data;
  const place = `${GST_STATES[inv.billTo.stateCode as keyof typeof GST_STATES]} (${inv.billTo.stateCode})`;
  const columns: Column<Line>[] = [
    {
      key: 'part',
      sort: (l) => l.partName,
      header: 'Part',
      cell: (l) => (
        <div className="min-w-44">
          <p className="font-medium">{l.partName}</p>
          <p className="text-xs text-muted-foreground">{[l.partCode, l.size, l.metal].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    {
      key: 'order',
      sort: (l) => l.orderNo,
      header: 'Order',
      className: 'whitespace-nowrap',
      cell: (l) =>
        l.orderId && canOpenOrders ? (
          <Link to={`/sales-orders/${l.orderId}`} className="font-semibold text-primary hover:underline">
            {l.orderNo}
          </Link>
        ) : (
          l.orderNo
        ),
    },
    { key: 'po', sort: (l) => l.poNo, header: 'Customer PO', cell: (l) => l.poNo ?? '—' },
    { key: 'hsn', sort: (l) => l.hsnCode, header: 'HSN', className: 'tabular-nums', cell: (l) => l.hsnCode },
    {
      key: 'qty',
      sort: (l) => l.qty,
      header: 'Qty',
      className: 'text-right tabular-nums',
      cell: (l) => formatNumber(l.qty),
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
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            {inv.invoiceNo} {inv.isCancelled ? <Badge tone="neutral">Cancelled</Badge> : null}
          </h1>
          <p className="text-sm text-muted-foreground">
            {inv.billTo.name} · {formatDay(inv.invoiceDate)}
          </p>
        </div>
        {inv.isCancelled ? null : (
          <PermissionGuard allOf={['invoices.delete']}>
            <Button variant="outline" onClick={() => setConfirming(true)}>
              <Ban aria-hidden="true" /> Cancel invoice
            </Button>
          </PermissionGuard>
        )}
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Print 3 copies
        </Button>
      </div>
      <Section title="Items">
        <DataTable caption="Items on this invoice" columns={columns} rows={inv.lines} rowKey={(l) => l.id} />
        <TotalsList totals={inv.totals} gstRate={inv.gstRate} className="ml-auto w-72 border-t border-border p-4" />
      </Section>
      <Section title="Invoice details">
        <InfoGrid
          items={[
            ['Billed to', [inv.billTo.name, inv.billTo.address].filter(Boolean).join('\n')],
            ['Delivered to', inv.shipTo ?? 'Same address'],
            ['GSTIN', inv.billTo.gstin],
            ['Place of supply', place],
            ['Payment terms', inv.paymentTerms],
            ['Transport', inv.transport],
            ['Vehicle No.', inv.vehicleNo],
            ['E-way bill No.', inv.ewayBillNo],
            ['Raised by', inv.createdBy],
            ['Remarks', inv.remarks],
          ]}
        />
      </Section>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Cancel ${inv.invoiceNo}?`}
        description="The number stays used and the invoice stays on record as cancelled. Its dispatches can be invoiced again. This cannot be undone."
        confirmLabel="Cancel this invoice"
        tone="destructive"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      />
      {COPIES.map((copy) => (
        <PrintDocument key={copy} title={inv.isCancelled ? 'Tax Invoice (Cancelled)' : 'Tax Invoice'} formNo={copy}>
          <PrintHeading
            party={inv.billTo}
            details={[
              ['Invoice No.', inv.invoiceNo],
              ['Invoice Date', formatDay(inv.invoiceDate)],
              ['Place of Supply', place],
              ['Reverse Charge', 'No'],
              ['Transport', inv.transport],
              ['Vehicle No.', inv.vehicleNo],
              ['E-way Bill No.', inv.ewayBillNo],
            ]}
          />
          {inv.shipTo ? (
            <p className="mb-2 whitespace-pre-line border border-black p-2 text-[10px]">
              <b>Deliver to:</b> {inv.shipTo}
            </p>
          ) : null}
          <PrintTable
            rows={inv.lines}
            columns={[
              { header: 'Sr.', cell: (_l, i) => i + 1 },
              {
                header: 'Product Name',
                cell: (l) => (
                  <>
                    {[l.partCode, l.partName].filter(Boolean).join('-')}
                    <div>{[l.size, l.metal].filter(Boolean).join(' · ')}</div>
                  </>
                ),
              },
              { header: 'Order / PO No.', cell: (l) => [l.orderNo, l.poNo].filter(Boolean).join(' / ') },
              { header: 'HSN', cell: (l) => l.hsnCode },
              { header: 'Qty (Nos)', numeric: true, cell: (l) => formatNumber(l.qty) },
              { header: 'Rate', numeric: true, cell: (l) => formatMoney(l.rate) },
              { header: 'Taxable Value', numeric: true, cell: (l) => formatMoney(l.qty * l.rate) },
            ]}
            footer={[
              '',
              'Total',
              '',
              '',
              formatNumber(inv.lines.reduce((n, l) => n + l.qty, 0)),
              '',
              formatMoney(inv.totals.subTotal),
            ]}
          />
          <PrintTotals
            words={rupeesInWords(inv.totals.grandTotal)}
            totals={<TotalsList totals={inv.totals} gstRate={inv.gstRate} />}
            notes={[
              ['Payment Terms', inv.paymentTerms],
              ['Remarks', inv.remarks],
              [
                'Declaration',
                'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
              ],
            ]}
          />
        </PrintDocument>
      ))}
    </div>
  );
}
