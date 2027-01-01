import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CompanyProfile } from '@akshar/shared';
import { useAuth } from '../../hooks/use-auth';

/**
 * The company's own printed forms (sales order, purchase order, goods receipt note and route card), laid out as on
 * its paper: one ruled frame that fills an A4 page. Styles are under `.paper-form` in index.css. Other printouts use
 * print-document.tsx.
 */

export const paperDay = (day: string | null | undefined) => (day ? day.split('-').reverse().join('/') : '');

/** Colours need a style attribute: on paper every element otherwise takes its parent's colour. */
const BLUE: CSSProperties = { color: '#0058A0' };

const oneLine = (text: string | null) => (text ?? '').replace(/\s*\n\s*/g, ' ');

/** Logo on the left, address on the right, and the blue band with email and web address. */
export function BannerHead({ company }: { company: CompanyProfile }) {
  return (
    <header className="relative h-[24mm] border-b-2" style={{ borderColor: '#0058A0' }}>
      <Logo company={company} className="absolute bottom-[2mm] left-0 h-[17mm]" />
      <div className="absolute right-0 top-0 text-right text-[10px] leading-[1.45]">
        <p className="font-bold">Works &amp; Office</p>
        <p className="whitespace-pre-line">{company.address}</p>
        {company.phone ? <p>Contact : {company.phone}</p> : null}
      </div>
      {company.email || company.website ? (
        <div className="paper-band absolute bottom-0 right-0 py-[1mm] pl-[10mm] pr-[1.5mm] text-[10px]">
          {[company.email && `Email: ${company.email}`, company.website && `Web : ${company.website}`]
            .filter(Boolean)
            .join(' | ')}
        </div>
      ) : null}
    </header>
  );
}

export function Logo({ company, className }: { company: CompanyProfile; className?: string }) {
  return company.logoUrl ? (
    <img src={company.logoUrl} alt={company.name} className={`w-auto max-w-[72mm] object-contain ${className ?? ''}`} />
  ) : (
    <p className={`flex items-center text-[20px] font-bold ${className ?? ''}`} style={BLUE}>
      {company.name}
    </p>
  );
}

/** Address line at the foot of the goods receipt note. */
export function AddressFoot({ company }: { company: CompanyProfile }) {
  const contact = [company.email && `Email:${company.email}`, company.website && `Web: ${company.website}`];
  return (
    <footer className="ml-auto mt-[2mm] w-fit border-l-2 pl-[2mm] text-center text-[9px]" style={{ color: '#0000d0' }}>
      <p>
        <b>Works &amp; Office :</b> {oneLine(company.address)}
      </p>
      <p>{contact.filter(Boolean).join(' | ')}</p>
    </footer>
  );
}

export function PaperForm({
  className = '',
  children,
}: {
  className?: string;
  children: (company: CompanyProfile) => ReactNode;
}) {
  const company = useAuth().admin?.company;
  if (!company) return null;
  return createPortal(
    <div className={`print-document paper-form ${className}`}>
      <style>{'@media print { @page { size: A4 portrait; margin: 8mm 11mm; } }'}</style>
      {children(company)}
    </div>,
    document.body,
  );
}

export function PaperTitle({ children, formNo, left }: { children: string; formNo?: string | false; left?: boolean }) {
  return (
    <div className="relative py-[1.5mm] text-center">
      <h1 className="text-[15px] font-bold uppercase">{children}</h1>
      {formNo ? (
        <span className={`absolute bottom-[1.5mm] text-[11px] font-bold ${left ? 'left-0' : 'right-0'}`}>{formNo}</span>
      ) : null}
    </div>
  );
}

/** Name and address, with the town line in bold. */
export function PaperParty({
  party,
  placeOfSupply,
}: {
  party: { name: string; address: string | null; gstin: string | null };
  placeOfSupply?: string;
}) {
  const address = (party.address ?? '').split('\n');
  const town = address.pop();
  return (
    <div className="grid grid-cols-[auto_1fr] content-start gap-x-2 p-[1.5mm]">
      <b className="text-[12px]">M/s. :</b>
      <div>
        <p className="text-[13px] font-bold">{party.name}</p>
        {address.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
        <p className="font-bold">{town}</p>
      </div>
      <p className="col-span-2 mt-[1mm]">
        {placeOfSupply ? (
          <>
            <b>Place of Supply :</b> {placeOfSupply}
            <br />
          </>
        ) : null}
        <b>GSTIN No. :</b> {party.gstin}
      </p>
    </div>
  );
}

export function PaperDetails({ rows, bold }: { rows: Array<[label: string, value: ReactNode]>; bold?: number }) {
  return (
    <dl className="grid grid-cols-[auto_auto_1fr] content-start gap-x-2 gap-y-[1mm] p-[1.5mm]">
      {rows.map(([label, value], i) => (
        <Fragment key={label}>
          <dt className="font-bold">{label}</dt>
          <span>:</span>
          <dd className={i < (bold ?? 0) ? 'font-bold' : undefined}>{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

export interface PaperColumn<T> {
  header: ReactNode;
  /** Share of the page width, e.g. '12%'. */
  width?: string;
  align?: 'left' | 'center' | 'right';
  cell: (row: T, index: number) => ReactNode;
  total?: ReactNode;
  /** Joins this many cells of the total row into one. */
  totalSpan?: number;
  headerLeft?: boolean;
}

const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' };

/** Items without lines between them. The column rules run down to the total, however few items there are. */
export function PaperItems<T>({ columns, rows, height }: { columns: PaperColumn<T>[]; rows: T[]; height: string }) {
  return (
    <table className="paper-items" style={{ height }}>
      <colgroup>
        {columns.map((c, i) => (
          <col key={i} style={{ width: c.width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={i} style={c.headerLeft ? { textAlign: 'left', paddingLeft: '3mm' } : undefined}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={n}>
            {columns.map((c, i) => (
              <td key={i} className={ALIGN[c.align ?? 'left']}>
                {c.cell(r, n)}
              </td>
            ))}
          </tr>
        ))}
        <tr className="paper-fill" aria-hidden="true">
          {columns.map((_c, i) => (
            <td key={i} />
          ))}
        </tr>
        <tr className="paper-total">
          {columns.map((c, i) =>
            i > 0 && i < (columns[0]!.totalSpan ?? 0) ? null : (
              <td key={i} colSpan={c.totalSpan} className={c.totalSpan ? undefined : ALIGN[c.align ?? 'left']}>
                {c.total}
              </td>
            ),
          )}
        </tr>
      </tbody>
    </table>
  );
}

export function PaperSign({ company, className = '' }: { company: CompanyProfile; className?: string }) {
  return (
    <div className={`flex flex-col justify-between p-[1.5mm] ${className}`}>
      <p className="font-bold">For, {company.name.toUpperCase()}</p>
      <p className="text-[10px]">(Authorised Signatory)</p>
    </div>
  );
}

/** "R04BA048-SS316L-Ø48 MM BLACK BAR" for bar, whose name holds the size, and anything without one; "C28SE065-65 MM Solid Ball~CF8" for the rest. */
export function materialText(
  l: { itemCode: string | null; description: string; size: string | null; metal: string },
  metalInName = true,
): { name: string; size: string | null; isBar: boolean } {
  const isBar = !l.size || l.description.includes(l.size);
  if (isBar) return { name: [l.itemCode, l.metal, l.description].filter(Boolean).join('-'), size: null, isBar };
  const name = [l.itemCode, l.description].filter(Boolean).join('-');
  return { name: metalInName ? `${name}~${l.metal}` : name, size: l.size, isBar };
}
