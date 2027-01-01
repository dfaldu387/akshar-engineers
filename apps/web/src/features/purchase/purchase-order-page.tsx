import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import { ORDER_MODES, RATE_BASES, lineAmount, type PurchaseOrderDetail, type PurchaseOrderLine } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { purchaseService } from '../../services/erp.service';
import { TotalsList } from '../orders/line-items';
import { InfoGrid, OrderHeader, Section } from '../orders/order-parts';
import { PurchaseOrderPrint } from '../orders/order-prints';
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
    sort: (l) => l.description,
    header: 'Item',
    cell: (l) => (
      <div className="min-w-44">
        <p className="font-medium">{l.description}</p>
        <p className="text-xs text-muted-foreground">{[l.itemCode, l.size, l.metal].filter(Boolean).join(' · ')}</p>
      </div>
    ),
  },
  { key: 'hsn', sort: (l) => l.hsnCode, header: 'HSN', className: 'tabular-nums', cell: (l) => l.hsnCode ?? '—' },
  { key: 'wo', sort: (l) => l.woNo, header: 'For WO', cell: (l) => l.woNo ?? '—' },
  {
    key: 'delivery',
    sort: (l) => l.deliveryDate,
    header: 'Delivery',
    className: 'whitespace-nowrap tabular-nums',
    cell: (l) => formatDay(l.deliveryDate),
  },
  {
    key: 'ordered',
    sort: (l) => l.qtyKg ?? l.qtyNos,
    header: 'Ordered',
    className: 'text-right tabular-nums',
    cell: (l) => quantity(l.qtyNos, l.qtyKg),
  },
  {
    key: 'received',
    sort: (l) => l.receivedKg || l.receivedNos,
    header: 'Received',
    className: 'text-right tabular-nums',
    cell: (l) => quantity(l.receivedNos, l.receivedKg),
  },
  {
    key: 'balance',
    sort: (l) => (l.rateBasis === 'kg' ? (l.qtyKg ?? 0) - l.receivedKg : (l.qtyNos ?? 0) - l.receivedNos),
    header: 'Balance',
    className: 'text-right font-semibold tabular-nums',
    cell: (l) =>
      l.rateBasis === 'kg'
        ? `${formatNumber(Math.max(0, (l.qtyKg ?? 0) - l.receivedKg))} kg`
        : `${formatNumber(Math.max(0, (l.qtyNos ?? 0) - l.receivedNos))} nos`,
  },
  {
    key: 'rate',
    sort: (l) => l.rate,
    header: 'Rate',
    className: 'whitespace-nowrap text-right tabular-nums',
    cell: (l) => `${formatMoney(l.rate)} ${RATE_BASES[l.rateBasis]}`,
  },
  {
    key: 'amount',
    sort: (l) => lineAmount(l),
    header: 'Amount',
    className: 'text-right tabular-nums',
    cell: (l) => formatMoney(lineAmount(l)),
  },
];

function PurchaseOrder({ order }: { order: PurchaseOrderDetail }) {
  const [editing, setEditing] = useState(false);
  const [receiving, setReceiving] = useState(false);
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

      <PurchaseOrderPrint order={order} />
    </div>
  );
}
