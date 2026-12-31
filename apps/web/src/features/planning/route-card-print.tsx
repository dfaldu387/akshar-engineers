import { nameRoute, type StageType, type WorkOrderDetail, type WorkOrderStage } from '@akshar/shared';
import { Logo, PaperForm } from '../../components/common/paper-form';

/** The operations printed on every route card; a job with more of one kind adds rows. */
const FORM: Array<[type: StageType, rows: number]> = [
  ['cutting', 1],
  ['turning', 3],
  ['milling', 2],
  ['other', 1],
  ['inspection', 1],
  ['dispatch', 1],
];
const OUTSOURCE_COLUMNS = 4;

const day = (d: string | null) => (d ? d.split('-').reverse().join('-') : '');
const good = (s: WorkOrderStage) => (s.receivedQty === null ? '' : s.receivedQty - (s.rejectedQty ?? 0));

function operations(stages: WorkOrderStage[]): Array<{ name: string; stage?: WorkOrderStage }> {
  return FORM.flatMap(([type, rows]) => {
    const own = stages.filter((s) => s.type === type);
    return nameRoute(Array<StageType>(Math.max(rows, own.length)).fill(type)).map(({ name }, i) => ({
      name: own[i]?.name ?? name,
      stage: own[i],
    }));
  });
}

/** Process Route Card, as the paper one that travels with the job. */
export function RouteCardPrint({ wo }: { wo: WorkOrderDetail }) {
  const sent = wo.stages.filter((s) => s.type === 'outsource');
  const columns = Array.from({ length: Math.max(OUTSOURCE_COLUMNS, sent.length) }, (_, i) => sent[i]);
  const outsource: Array<[string, (s: WorkOrderStage) => string | number | null]> = [
    ['Sent Dt.', (s) => day(s.startedOn)],
    ['Name', (s) => s.vendorName],
    ['Qty', (s) => s.receivedQty],
    ["Re'd Dt.", (s) => day(s.completedOn)],
    ['Qty', (s) => (s.status === 'done' ? good(s) : null)],
    ["Recd'Sign", () => null],
  ];
  return (
    <PaperForm className="route-card">
      {(company) => (
        <>
          <table>
            <colgroup>
              {[19, 15, 7.5, 7.5, 13, 13.5, 5.5, 19].map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <tbody>
              <tr className="h-[11.5mm]">
                <td colSpan={5}>
                  <div className="flex items-center">
                    <Logo company={company} className="h-[8.5mm]" />
                    <h1 className="grow text-center text-[22px] font-normal">PROCESS ROUTE CARD</h1>
                  </div>
                </td>
                <td colSpan={2} className="text-center text-[21px]" style={{ fontWeight: 400 }}>
                  WO No.
                </td>
                <td className="text-center text-[23px]" style={{ fontWeight: 400 }}>
                  {wo.woNo}
                </td>
              </tr>
              <tr>
                <td>Cus. Code</td>
                <td>{wo.customerCode}</td>
                <td>PO No.</td>
                <td colSpan={2}>{wo.poNo || '-'}</td>
                <td>PO DATE</td>
                <td colSpan={2}>{day(wo.poDate) || '-'}</td>
              </tr>
              <tr className="h-[7mm]">
                <td>Part Code</td>
                <td>{wo.partCode || '-'}</td>
                <td colSpan={2}>Cus. Part Code</td>
                <td>{wo.customerPartCode || '-'}</td>
                <td>Del. Dt.</td>
                <td colSpan={2}>{day(wo.deliveryDate) || '-'}</td>
              </tr>
              <tr>
                <td rowSpan={2}>Part Name</td>
                <td rowSpan={2} colSpan={4}>
                  {wo.partName}
                </td>
                <td>Raw Wtg.</td>
                <td colSpan={2}>{wo.rawWeight?.toFixed(3) ?? '-'}</td>
              </tr>
              <tr>
                <td>Required Wtg.</td>
                <td colSpan={2}>{wo.rawWeight === null ? '-' : (wo.rawWeight * wo.orderQty).toFixed(3)}</td>
              </tr>
              <tr>
                <td>Drg. No.</td>
                <td className="[overflow-wrap:anywhere]">{wo.drawingNo || '-'}</td>
                <td colSpan={2}>DRG. Rev. No.</td>
                <td className="text-center">{wo.drawingRev || '-'}</td>
                <td>Finish Wtg.</td>
                <td colSpan={2}>{wo.finishWeight?.toFixed(3) ?? '-'}</td>
              </tr>
              <tr>
                <td>FM SIZE</td>
                <td colSpan={4}>{wo.rmSize || '-'}</td>
                <td>Order Qty</td>
                <td colSpan={2}>{wo.orderQty}</td>
              </tr>
              <tr>
                <td>Metal</td>
                <td colSpan={4}>{wo.metal}</td>
                <td>Job Qty</td>
                <td colSpan={2}>{wo.jobQty}</td>
              </tr>
              <tr className="h-[7mm]">
                <td>Remarks</td>
                <td colSpan={7}>{wo.remarks || '-'}</td>
              </tr>
            </tbody>
          </table>

          <h2>Issued Material Details</h2>
          <table className="text-center">
            <colgroup>
              {(wo.batchNo ? [43, 13.5, 15, 8.8, 19.7] : [49.5, 22, 8.8, 19.7]).map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <tbody>
              <tr>
                {['Material Description', wo.batchNo && 'Batch No.', 'Heat No.', 'QTY (KG)', 'QTY (NOS)']
                  .filter(Boolean)
                  .map((h) => (
                    <td key={h}>{h}</td>
                  ))}
              </tr>
              <tr className="h-[7.5mm]">
                <td>{wo.materialDescription || '-'}</td>
                {wo.batchNo ? <td>{wo.batchNo}</td> : null}
                <td>{wo.heatNo || '-'}</td>
                <td>{wo.issuedKg?.toFixed(3)}</td>
                <td>{wo.issuedNos}</td>
              </tr>
              <tr>
                <td colSpan={wo.batchNo ? 2 : 1}>-</td>
                <td>Total</td>
                <td>{wo.issuedKg?.toFixed(3)}</td>
                <td>{wo.issuedNos}</td>
              </tr>
            </tbody>
          </table>

          <h2>Process Details</h2>
          <table className="text-center">
            <colgroup>
              {[10.5, 8.5, 6.5, 9, 6.5, 8, 6.5, 6.5, 9, 9.5, 10, 9.5].map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {['Operation', 'Machine No.', 'Cycle Time (Sec.)', 'Start Date'].map((h) => (
                  <th key={h} rowSpan={2}>
                    {h}
                  </th>
                ))}
                <th colSpan={3}>Quantity</th>
                {['Total Time (Min.)', 'End Date', 'Visual Inspection', 'Efficiency %', 'Operator'].map((h) => (
                  <th key={h} rowSpan={2}>
                    {h}
                  </th>
                ))}
              </tr>
              <tr>
                <th>Rec&apos;d</th>
                <th>Rej</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {operations(wo.stages).map(({ name, stage: s }) => {
                const blank = s?.status === 'done' ? '-' : '';
                return (
                  <tr key={name} className="route-step h-[7.4mm]">
                    <td className="whitespace-nowrap text-left">{name}</td>
                    <td>{s?.machineNo ?? blank}</td>
                    <td>{s?.cycleTimeSec ?? blank}</td>
                    <td className="whitespace-nowrap">{day(s?.startedOn ?? null)}</td>
                    <td>{s?.receivedQty}</td>
                    <td>{s?.rejectedQty}</td>
                    <td>{s ? good(s) : null}</td>
                    <td>{s?.totalTimeMin ?? blank}</td>
                    <td className="whitespace-nowrap">{day(s?.completedOn ?? null)}</td>
                    <td>{s?.status === 'done' ? 'OK' : null}</td>
                    <td>{s?.efficiency?.toFixed(2)}</td>
                    <td className="text-[9px]">{s?.operatorName}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mt-[7mm] break-inside-avoid">
            <table className="text-center text-[14px]">
              <tbody>
                <tr>
                  <td className="w-[26.5%]">Marking Details</td>
                  <td>Outsource Details</td>
                </tr>
              </tbody>
            </table>
            <table className="mt-[3.5mm] text-center">
              <tbody>
                {outsource.map(([label, value], i) => (
                  <tr key={i} className="h-[5.6mm]">
                    {i === 0 ? (
                      <td rowSpan={4} className="w-[26.5%] text-[24px] leading-tight" style={{ fontWeight: 400 }}>
                        {wo.heatNo ? <p>{`${initialsOf(company.name)}-${wo.heatNo}`}</p> : null}
                        <p>{wo.metal}</p>
                      </td>
                    ) : null}
                    {i === 4 ? (
                      <td rowSpan={2} className="align-top text-[10px]">
                        Approved By - QC Dep.
                      </td>
                    ) : null}
                    <td className="w-[8.5%]">{label}</td>
                    {columns.map((s, k) => (
                      <td key={k}>{s ? value(s) : null}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </PaperForm>
  );
}

/** "ae" for Akshar Engineers, the mark put on its parts before the heat number. */
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toLowerCase())
    .join('');
