import {
  GST_STATES,
  lineAmount,
  rupeesInWords,
  type GoodsReceiptDetail,
  type PurchaseOrderDetail,
  type PurchaseOrderLine,
  type SalesOrderDetail,
  type SalesOrderLine,
} from '@akshar/shared';
import {
  AddressFoot,
  BannerHead,
  Logo,
  PaperDetails,
  PaperForm,
  PaperItems,
  PaperParty,
  PaperSign,
  PaperTitle,
  materialText,
  paperDay,
  type PaperColumn,
} from '../../components/common/paper-form';
import { useAuth } from '../../hooks/use-auth';
import { formatMoney } from '../../lib/format';

const sum = <T,>(rows: T[], value: (row: T) => number | null) => rows.reduce((n, r) => n + (value(r) ?? 0), 0);

/** Sales Order (F/MKT/09): goes to the shop, so it carries no rates. */
export function SalesOrderPrint({ order }: { order: SalesOrderDetail }) {
  const gstin = useAuth().admin?.company.gstin;
  const columns: PaperColumn<SalesOrderLine>[] = [
    {
      header: 'Sr.',
      width: '3.5%',
      align: 'right',
      cell: (_l, i) => i + 1,
      totalSpan: 5,
      total: (
        <div className="flex">
          <span className="w-[72%]">
            GSTIN No.: <span className="font-normal">{gstin}</span>
          </span>
          <span className="text-[11px]">Total</span>
        </div>
      ),
    },
    {
      header: 'Product Name',
      headerLeft: true,
      cell: (l) => (
        <>
          {[l.partCode, l.partName].filter(Boolean).join('-')}
          {l.size ? <p className="mt-[2mm]">{l.size}</p> : null}
        </>
      ),
    },
    { header: 'Material', width: '12%', align: 'center', cell: (l) => l.metal },
    {
      header: 'WO NO',
      width: '10%',
      align: 'center',
      // The shop knows a job by the number of its order. A job card numbered differently is added.
      cell: (l) =>
        [...new Set([order.orderNo, ...l.workOrders.filter((w) => w.state !== 'cancelled').map((w) => w.woNo)])].join(
          ', ',
        ),
    },
    { header: 'Delivery Date', width: '11%', align: 'center', cell: (l) => paperDay(l.deliveryDate) },
    { header: 'Quantity', width: '10%', align: 'center', cell: (l) => l.qty, total: sum(order.lines, (l) => l.qty) },
    { header: 'Remark', width: '13%', cell: (l) => l.remark },
  ];
  return (
    <PaperForm>
      {(company) => (
        <>
          <BannerHead company={company} />
          <div className="paper-spaced">
            <PaperTitle formNo={company.showFormNumbers && 'F/MKT/09(00/01.06.18)'}>Sales Order</PaperTitle>
          </div>
          <div className="paper-box grid h-[33mm] grid-cols-[47%_53%]">
            <p className="border-r p-[1.5mm] text-[13px] font-bold">M/s. : {order.customer.name}</p>
            <table className="paper-pairs h-[13mm] text-[11px] font-bold">
              <tbody>
                <tr>
                  <td className="w-[41%]">Party Order No. &nbsp;:</td>
                  <td>{order.poNo}</td>
                </tr>
                <tr>
                  <td>Order Date &nbsp;:</td>
                  <td>{paperDay(order.orderDate)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <PaperItems columns={columns} rows={order.lines} height="167mm" />
          <div className="paper-box min-h-[15mm] border-t-0 p-[1.5mm]">
            <p className="font-bold">Terms &amp; Conditions :-</p>
            <div className="grid grid-cols-[30mm_1fr] gap-y-[1mm]">
              <b>Special Note</b>
              <p className="whitespace-pre-line">: {order.remarks || 'General Terms and conditions applied'}</p>
              <b>Payment Terms</b>
              <p>: {order.paymentTerms}</p>
            </div>
          </div>
          <PaperSign company={company} className="paper-box h-[25mm] border-t-0 text-right" />
        </>
      )}
    </PaperForm>
  );
}

/** Purchase Order (F/PUR/01). Bought pieces add a Nos column; an HSN code shared by all then moves up to the heading. */
export function PurchaseOrderPrint({ order }: { order: PurchaseOrderDetail }) {
  const inNos = order.lines.some((l) => l.qtyNos);
  const hsnCodes = new Set(order.lines.map((l) => l.hsnCode));
  const hsnInRows = !inNos || hsnCodes.size > 1;
  const t = order.totals;
  const half = (order.gstRate / 2).toFixed(2);
  const columns: PaperColumn<PurchaseOrderLine>[] = [
    { header: 'Sr', width: '4%', align: 'right', cell: (_l, i) => i + 1 },
    {
      header: 'Description',
      cell: (l) => {
        const text = materialText(l);
        return (
          <>
            {text.name}
            {text.size ? <p className="mt-[1.5mm]">{text.size}</p> : null}
            {l.woNo && !text.isBar ? <p>{l.woNo}</p> : null}
          </>
        );
      },
    },
    { header: 'Delivery Dt', width: '11.5%', align: 'center', cell: (l) => paperDay(l.deliveryDate) },
    ...(hsnInRows
      ? [
          {
            header: 'HSN',
            width: '10%',
            align: 'center',
            cell: (l) => l.hsnCode,
          } satisfies PaperColumn<PurchaseOrderLine>,
        ]
      : []),
    ...(inNos
      ? [
          {
            header: 'Qty (Nos)',
            width: '10%',
            align: 'right',
            cell: (l) => l.qtyNos,
            total: sum(order.lines, (l) => l.qtyNos),
          } satisfies PaperColumn<PurchaseOrderLine>,
        ]
      : []),
    {
      header: 'Qty (KGS)',
      width: '11%',
      align: 'right',
      cell: (l) => l.qtyKg?.toFixed(3),
      total: sum(order.lines, (l) => l.qtyKg).toFixed(3),
    },
    { header: 'Rate', width: '10%', align: 'right', cell: (l) => l.rate.toFixed(3) },
    { header: 'Amount', width: '12.5%', align: 'right', cell: (l) => lineAmount(l).toFixed(2) },
  ];
  const tax: Array<[string, string, number]> = t.igst
    ? [['IGST', `${order.gstRate.toFixed(2)}%`, t.igst]]
    : [
        ['CGST', `${half}%`, t.cgst],
        ['SGST', `${half}%`, t.sgst],
      ];
  if (t.roundOff) tax.push(['Round Off', '', t.roundOff]);
  return (
    <PaperForm>
      {(company) => (
        <>
          <BannerHead company={company} />
          <PaperTitle left formNo={company.showFormNumbers && 'F/PUR/01(00/01.01.16)'}>
            Purchase Order
          </PaperTitle>
          <div className="paper-box grid min-h-[29mm] grid-cols-[57%_43%]">
            <PaperParty party={order.supplier} placeOfSupply={`${order.stateCode}-${GST_STATES[order.stateCode]}`} />
            <div className="border-l">
              <PaperDetails
                bold={2}
                rows={[
                  ['Order No.', order.poNo],
                  ['Date', paperDay(order.orderDate)],
                  ['Your Reference', order.reference],
                  ['Prepared By', order.createdBy],
                  ...(!hsnInRows ? ([['HSN Code', [...hsnCodes][0] ?? null]] as Array<[string, string | null]>) : []),
                ]}
              />
            </div>
          </div>
          <PaperItems columns={columns} rows={order.lines} height="145mm" />
          <div className="paper-box grid break-inside-avoid grid-cols-[69.5%_30.5%] border-t-0">
            <div className="flex flex-col">
              <div className="p-[1mm]">
                <PaperDetails
                  rows={[
                    ['GSTIN No.', <b key="g">{company.gstin}</b>],
                    ['Transport', order.transport],
                    ['Payment Terms', order.paymentTerms],
                    ['Delivery Period', order.deliveryPeriod],
                  ]}
                />
              </div>
              <p className="grow border-t p-[1.5mm]">
                <b>Bill Amount :</b> &nbsp;<i>{rupeesInWords(t.grandTotal)}</i>
              </p>
            </div>
            <table className="paper-sums border-l">
              <tbody>
                <tr className="border-b font-bold">
                  <td colSpan={2}>Sub Total</td>
                  <td>{t.subTotal.toFixed(2)}</td>
                </tr>
                <tr className="font-bold">
                  <td colSpan={2}>Taxable Amount</td>
                  <td>{t.subTotal.toFixed(2)}</td>
                </tr>
                {tax.map(([label, rate, value]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className="text-right">{rate}</td>
                    <td>{value.toFixed(2)}</td>
                  </tr>
                ))}
                <tr className="border-t text-[12px] font-bold">
                  <td colSpan={2}>Grand Total</td>
                  <td>{formatMoney(t.grandTotal)}</td>
                </tr>
              </tbody>
            </table>
            <div className="min-h-[40mm] border-t p-[1.5mm] font-bold">
              <p className="text-[11px]">Terms &amp; Conditions :-</p>
              <p className="whitespace-pre-line">{order.terms}</p>
            </div>
            <PaperSign company={company} className="border-l border-t text-center" />
          </div>
        </>
      )}
    </PaperForm>
  );
}

type ReceiptLine = GoodsReceiptDetail['lines'][number];

/** Goods Receipt Note. Pieces add the Material and Nos columns, as on the notes for castings. */
export function GoodsReceiptPrint({ receipt: g }: { receipt: GoodsReceiptDetail }) {
  const inNos = g.lines.some((l) => l.qtyNos);
  const inBatches = g.lines.some((l) => l.batchNo);
  const columns: PaperColumn<ReceiptLine>[] = [
    { header: 'Sr.', width: '3.5%', align: 'right', cell: (_l, i) => i + 1 },
    {
      header: 'Product Name',
      headerLeft: true,
      cell: (l) => {
        const text = materialText(l, !inNos);
        return (
          <>
            {text.name}
            {text.size ? <p className="mt-[1.5mm]">{text.size}</p> : null}
          </>
        );
      },
      total: inNos ? undefined : <p className="text-right">Total</p>,
    },
    {
      header: inBatches ? 'Batch' : 'Heat No.',
      width: inNos ? '11%' : '13%',
      align: 'center',
      cell: (l) => [l.batchNo, l.heatNo].filter(Boolean).join(' / '),
    },
    ...(inNos
      ? ([
          { header: 'Material', width: '10%', align: 'center', cell: (l) => l.metal, total: 'Total' },
        ] satisfies PaperColumn<ReceiptLine>[])
      : []),
    {
      header: inNos ? 'Quantity (Kgs)' : 'Quantity',
      width: '12%',
      align: 'right',
      cell: (l) => l.qtyKg?.toFixed(3),
      total: sum(g.lines, (l) => l.qtyKg).toFixed(3),
    },
    ...(inNos
      ? ([
          {
            header: 'Quantity (Nos)',
            width: '11%',
            align: 'right',
            cell: (l) => l.qtyNos,
            total: sum(g.lines, (l) => l.qtyNos),
          },
        ] satisfies PaperColumn<ReceiptLine>[])
      : []),
    { header: 'Rate', width: '10%', align: 'right', cell: (l) => l.rate.toFixed(2) },
    {
      header: 'P.O NO',
      width: '15%',
      align: 'center',
      cell: (l) => (
        <>
          {l.poNo}
          <p className="mt-[1.5mm]">{paperDay(l.poDate)}</p>
        </>
      ),
    },
  ];
  return (
    <PaperForm>
      {(company) => (
        <>
          <Logo company={company} className="h-[17mm]" />
          <div className="paper-spaced">
            <PaperTitle>{g.isCancelled ? 'Goods Receipt Note (Cancelled)' : 'Goods Receipt Note'}</PaperTitle>
          </div>
          <div className="paper-box grid min-h-[32mm] grid-cols-[62%_38%]">
            <PaperParty party={g.supplier} />
            <div className="border-l">
              <PaperDetails
                rows={[
                  ['GRN No.', g.grnNo],
                  ['GRN Date', paperDay(g.grnDate)],
                  // Receipts from before the challan was dropped still show it.
                  ...(g.challanNo || g.challanDate
                    ? ([
                        ['Challan No.', g.challanNo],
                        ['Challan Date', paperDay(g.challanDate)],
                      ] satisfies Array<[string, string | null]>)
                    : []),
                  ...(g.invoiceNo || !g.challanNo
                    ? ([['Invoice No.', g.invoiceNo]] satisfies Array<[string, string | null]>)
                    : []),
                  ...(g.invoiceDate || !g.challanNo
                    ? ([['Invoice Date', paperDay(g.invoiceDate)]] satisfies Array<[string, string | null]>)
                    : []),
                ]}
              />
            </div>
          </div>
          <PaperItems columns={columns} rows={g.lines} height="174mm" />
          <p className="paper-box min-h-[13mm] whitespace-pre-line border-t-0 p-[1.5mm]">
            <b>Note :</b> {g.note}
          </p>
          <PaperSign company={company} className="paper-box h-[18mm] border-t-0 text-right" />
          <AddressFoot company={company} />
        </>
      )}
    </PaperForm>
  );
}
