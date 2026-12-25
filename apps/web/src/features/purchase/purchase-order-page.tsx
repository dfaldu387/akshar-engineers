import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import {
  GST_STATES,
  ORDER_MODES,
  RATE_BASES,
  lineAmount,
  rupeesInWords,
  type PurchaseOrderDetail,
  type PurchaseOrderLine,
} from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { PrintDocument, PrintHeading, PrintTable, PrintTotals } from '../../components/common/print-document';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { purchaseService } from '../../services/erp.service';
import { TotalsList } from '../orders/line-items';
import { InfoGrid, OrderHeader, Section } from '../orders/order-parts';
import { GoodsReceiptForm } from './goods-receipt-form';
import { PurchaseOrderForm } from './purchase-order-form';

export function PurchaseOrderPage() {
  const { orderId = '' } = useParams();
  const query = useQuery({ queryKey: ['purchase-orders', orderId], queryFn: () => purchaseService.get(orderId) });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  return <PurchaseOrder order={query.data} />;
}

const quantity = (nos: number | null, kg: number | null) =>
  [nos ? `${formatNumber(nos)} nos` : '', kg ? `${formatNumber(kg)} kg` : ''].filter(Boolean).join(' / ') || '—';

const COLUMNS: Column<PurchaseOrderLine>[] = [
  {
    key: 'item',
    header: 'Item',
    cell: (l) => (
      <div className="min-w-44">
        <p className="font-medium">{l.description}</p>
        <p className="text-xs text-muted-foreground">{[l.itemCode, l.size, l.metal].filter(Boolean).join(' · ')}</p>
      </div>
    ),
  },
  { key: 'wo', header: 'For WO', cell: (l) => l.woNo ?? '—' },
  {
    key: 'delivery',
    header: 'Delivery',
    className: 'whitespace-nowrap tabular-nums',
    cell: (l) => formatDay(l.deliveryDate),
  },
  { key: 'ordered', header: 'Ordered', className: 'text-right tabular-nums', cell: (l) => quantity(l.qtyNos, l.qtyKg) },
  {
    key: 'received',
    header: 'Received',
    className: 'text-right tabular-nums',
    cell: (l) => quantity(l.receivedNos, l.receivedKg),
  },
  {
    key: 'balance',
    header: 'Balance',
    className: 'text-right font-semibold tabular-nums',
    cell: (l) =>
      l.rateBasis === 'kg'
        ? `${formatNumber(Math.max(0, (l.qtyKg ?? 0) - l.receivedKg))} kg`
        : `${formatNumber(Math.max(0, (l.qtyNos ?? 0) - l.receivedNos))} nos`,
  },
  {
    key: 'rate',
    header: 'Rate',
    className: 'whitespace-nowrap text-right tabular-nums',
    cell: (l) => `${formatMoney(l.rate)} ${RATE_BASES[l.rateBasis]}`,
  },
  { key: 'amount', header: 'Amount', className: 'text-right tabular-nums', cell: (l) => formatMoney(lineAmount(l)) },
];

function PurchaseOrder({ order }: { order: PurchaseOrderDetail }) {
  const [editing, setEditing] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const sum = (key: 'qtyNos' | 'qtyKg') => formatNumber(order.lines.reduce((n, l) => n + (l[key] ?? 0), 0));
  return (
    <div className="space-y-3">
      <OrderHeader
        path="purchase-orders"
        id={order.id}
        number={order.poNo}
        subtitle={order.supplier.name}
        status={order.status}
        onEdit={() => setEditing(true)}
      >
        {order.status === 'open' || order.status === 'partial' ? (
          <PermissionGuard allOf={['purchase.record']}>
            <Button onClick={() => setReceiving(true)}>
              <PackageCheck aria-hidden="true" /> Receive goods
            </Button>
          </PermissionGuard>
        ) : null}
      </OrderHeader>
      <Section title="Items">
        <DataTable caption="Items on this order" columns={COLUMNS} rows={order.lines} rowKey={(l) => l.id} />
        <TotalsList totals={order.totals} gstRate={order.gstRate} className="ml-auto w-72 border-t border-border p-4" />
      </Section>
      <Section title="Goods receipts">
        {order.receipts.length ? (
          <ul className="flex flex-wrap gap-x-6 gap-y-1 p-4 text-sm">
            {order.receipts.map((r) => (
              <li key={r.id}>
                <Link to={`/goods-receipts/${r.id}`} className="font-semibold text-primary hover:underline">
                  {r.grnNo}
                </Link>{' '}
                <span className="text-muted-foreground">{formatDay(r.grnDate)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Nothing received yet.</p>
        )}
      </Section>
      <Section title="Order details">
        <InfoGrid
          items={[
            ['Date', formatDay(order.orderDate)],
            ['Ordered by', ORDER_MODES[order.orderMode]],
            ['Reference', order.reference],
            ['HSN code', order.hsnCode],
            ['Transport', order.transport],
            ['Payment terms', order.paymentTerms],
            ['Delivery period', order.deliveryPeriod],
            ['Prepared by', order.createdBy],
            ['GSTIN', order.supplier.gstin],
            ['Address', order.supplier.address],
          ]}
        />
        {order.terms ? <p className="whitespace-pre-line border-t border-border p-4 text-sm">{order.terms}</p> : null}
      </Section>
      {editing ? <PurchaseOrderForm order={order} onClose={() => setEditing(false)} /> : null}
      {receiving ? <GoodsReceiptForm supplierId={order.supplier.id} onClose={() => setReceiving(false)} /> : null}

      <PrintDocument title="Purchase Order" formNo="F/PUR/01(00/01.01.16)">
        <PrintHeading
          party={order.supplier}
          details={[
            ['Order No.', order.poNo],
            ['Date', formatDay(order.orderDate)],
            ['Your Reference', order.reference],
            ['Prepared By', order.createdBy],
            ['HSN Code', order.hsnCode],
            ['Place of Supply', `${order.stateCode}-${GST_STATES[order.stateCode]}`],
          ]}
        />
        <PrintTable
          rows={order.lines}
          columns={[
            { header: 'Sr', cell: (_l, i) => i + 1 },
            {
              header: 'Description',
              cell: (l) => (
                <>
                  {[l.itemCode, l.description].filter(Boolean).join('-')} ~ {l.metal}
                  {l.size ? <div>{l.size}</div> : null}
                  {l.woNo ? <div>{l.woNo}</div> : null}
                </>
              ),
            },
            { header: 'Delivery', cell: (l) => l.deliveryDate && formatDay(l.deliveryDate) },
            { header: 'Qty (Nos)', numeric: true, cell: (l) => l.qtyNos && formatNumber(l.qtyNos) },
            { header: 'Qty (Kgs)', numeric: true, cell: (l) => l.qtyKg?.toFixed(3) },
            { header: 'Rate', numeric: true, cell: (l) => `${formatMoney(l.rate)} ${RATE_BASES[l.rateBasis]}` },
            { header: 'Amount', numeric: true, cell: (l) => formatMoney(lineAmount(l)) },
          ]}
          footer={['', 'Total', '', sum('qtyNos'), sum('qtyKg'), '', formatMoney(order.totals.subTotal)]}
        />
        <PrintTotals
          words={rupeesInWords(order.totals.grandTotal)}
          totals={<TotalsList totals={order.totals} gstRate={order.gstRate} />}
          notes={[
            ['Transport', order.transport],
            ['Payment Terms', order.paymentTerms],
            ['Delivery Period', order.deliveryPeriod],
            ['Terms & Conditions', order.terms && `\n${order.terms}`],
          ]}
        />
      </PrintDocument>
    </div>
  );
}
