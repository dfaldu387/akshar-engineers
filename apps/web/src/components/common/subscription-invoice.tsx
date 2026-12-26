import { useState } from 'react';
import { Printer } from 'lucide-react';
import { GST_STATES, PAYMENT_METHODS, rupeesInWords, type SubscriptionRecord } from '@akshar/shared';
import { formatDay, formatMoney } from '../../lib/format';
import { TotalsList } from '../../features/orders/line-items';
import { InfoGrid } from '../../features/orders/order-parts';
import { Button } from '../ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from '../ui/dialog';
import { PrintDocument, PrintHeading, PrintTable, PrintTotals } from './print-document';

type Paid = SubscriptionRecord & { invoice: NonNullable<SubscriptionRecord['invoice']> };

function InvoiceDialog({ record, onClose }: { record: Paid; onClose: () => void }) {
  const { invoice: inv } = record;
  // A business without a GSTIN may not issue a tax invoice or show any tax.
  const taxed = inv.seller.gstin !== null;
  const title = `${taxed ? 'Tax Invoice' : 'Invoice'}${record.cancelledAt ? ' (Cancelled)' : ''}`;
  const state = `${GST_STATES[inv.billTo.stateCode as keyof typeof GST_STATES]} (${inv.billTo.stateCode})`;
  const period = `${formatDay(record.periodFrom)} to ${formatDay(record.periodTo)}`;
  const item = `ERP subscription, ${record.planName}`;
  const paid = [
    `₹ ${formatMoney(inv.totals.grandTotal)} received on ${formatDay(record.paidOn)}`,
    record.method && PAYMENT_METHODS[record.method],
    record.reference,
  ]
    .filter(Boolean)
    .join(', ');
  const totals = taxed ? (
    <TotalsList totals={inv.totals} gstRate={inv.gstRate} />
  ) : (
    <dl className="flex justify-between gap-6 text-sm font-semibold">
      <dt>Total</dt>
      <dd className="tabular-nums">₹ {formatMoney(inv.totals.grandTotal)}</dd>
    </dl>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg">
        <DialogHeader title={`${title} ${inv.invoiceNo}`} description={`Dated ${formatDay(inv.invoiceDate)}`} />
        <DialogBody className="p-0">
          <InfoGrid
            items={[
              ['From', [inv.seller.name, inv.seller.address].join('\n')],
              ['Seller GSTIN', inv.seller.gstin],
              ['Billed to', [inv.billTo.name, inv.billTo.address].filter(Boolean).join('\n')],
              ['Company GSTIN', inv.billTo.gstin],
              ['For', item],
              ['Period', period],
              ['Payment', paid],
              ['SAC', inv.sacCode],
            ]}
          />
          <div className="ml-auto w-72 max-w-full border-t border-border p-4">{totals}</div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => window.print()}>
            <Printer aria-hidden="true" /> Print or save as PDF
          </Button>
        </DialogFooter>
      </DialogContent>
      <PrintDocument title={title} from={inv.seller}>
        <PrintHeading
          party={inv.billTo}
          details={[
            ['Invoice No.', inv.invoiceNo],
            ['Invoice Date', formatDay(inv.invoiceDate)],
            ['Place of Supply', state],
            ...(taxed ? ([['Reverse Charge', 'No']] as Array<[string, string]>) : []),
          ]}
        />
        <PrintTable
          rows={[record]}
          columns={[
            { header: 'Sr.', cell: () => 1 },
            { header: 'Description', cell: () => item },
            { header: 'Period', cell: () => period },
            ...(inv.sacCode ? [{ header: 'SAC', cell: () => inv.sacCode }] : []),
            {
              header: taxed ? 'Taxable Value' : 'Amount',
              numeric: true,
              cell: () => formatMoney(inv.totals.subTotal),
            },
          ]}
        />
        <PrintTotals
          from={inv.seller}
          words={rupeesInWords(inv.totals.grandTotal)}
          totals={totals}
          notes={[['Payment', record.cancelledAt ? null : paid]]}
        />
      </PrintDocument>
    </Dialog>
  );
}

/** The invoice number of a payment. It opens the invoice, ready to print or save as PDF. */
export function InvoiceButton({ record }: { record: SubscriptionRecord }) {
  const [open, setOpen] = useState(false);
  if (!record.invoice) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="whitespace-nowrap rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {record.invoice.invoiceNo}
      </button>
      {open ? <InvoiceDialog record={record as Paid} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
