import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CompanyProfile } from '@akshar/shared';
import { useAuth } from '../../hooks/use-auth';

export type Letterhead = Pick<CompanyProfile, 'name' | 'address' | 'phone' | 'email' | 'gstin'> &
  Partial<Pick<CompanyProfile, 'website' | 'logoUrl' | 'showFormNumbers'>>;

/**
 * The paper version of what is on screen, on the letterhead of the signed-in user's company unless `from` names
 * another sender. It is only visible when
 * printing (or saving as PDF), when it replaces the whole page: see `.print-document` in index.css.
 */
export function PrintDocument({
  title,
  formNo,
  landscape = false,
  signature = true,
  from,
  children,
}: {
  title: string;
  /** The company's document control number, e.g. F/PUR/01(00/01.01.16). */
  formNo?: string;
  landscape?: boolean;
  signature?: boolean;
  from?: Letterhead;
  children: ReactNode;
}) {
  const own = useAuth().admin?.company;
  const company: Letterhead | undefined = from ?? own;
  if (!company) return null;
  const contact = [company.phone, company.email, company.website].filter(Boolean).join(' | ');
  return createPortal(
    <div className="print-document">
      <style>{`@media print { @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; } }`}</style>
      <header className="flex items-end justify-between border-b-2 border-[#0058A0] pb-2">
        {company.logoUrl ? (
          <img src={company.logoUrl} alt={company.name} className="h-12 w-auto max-w-[260px] object-contain" />
        ) : (
          <p className="text-[20px] font-bold text-[#0058A0]">{company.name}</p>
        )}
        <div className="text-right text-[9px] leading-snug">
          {from ? null : <p className="font-semibold">Works &amp; Office</p>}
          <p className="whitespace-pre-line">{company.address}</p>
          {contact ? <p>Contact: {contact}</p> : null}
        </div>
      </header>
      <div className="relative my-2 text-center">
        <h1 className="text-[15px] font-bold uppercase tracking-wide">{title}</h1>
        {formNo && company.showFormNumbers ? (
          <span className="absolute right-0 top-1 text-[9px] font-semibold">{formNo}</span>
        ) : null}
      </div>
      {children}
      {signature ? (
        <div className="mt-6 flex break-inside-avoid justify-end text-[10px]">
          <div className="text-center">
            <p className="font-semibold">For, {company.name.toUpperCase()}</p>
            <p className="mt-12">(Authorised Signatory)</p>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}

export interface PrintColumn<T> {
  header: string;
  cell: (row: T, index: number) => ReactNode;
  numeric?: boolean;
}

export function PrintTable<T>({
  columns,
  rows,
  footer,
}: {
  columns: PrintColumn<T>[];
  rows: T[];
  footer?: ReactNode[];
}) {
  const align = (c: PrintColumn<T>) => (c.numeric ? 'text-right tabular-nums' : 'text-left');
  return (
    <table>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.header} className={align(c)}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {columns.map((c) => (
              <td key={c.header} className={align(c)}>
                {c.cell(r, i) ?? '-'}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {footer ? (
        <tfoot>
          <tr>
            {columns.map((c, i) => (
              <td key={c.header} className={`${align(c)} font-bold`}>
                {footer[i]}
              </td>
            ))}
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

/** Party on the left, document particulars on the right, as on every company document. */
export function PrintHeading({
  party,
  details,
}: {
  party: { name: string; address: string | null; gstin: string | null; phone?: string | null };
  details: Array<[label: string, value: ReactNode]>;
}) {
  return (
    <div className="mb-2 grid grid-cols-[3fr_2fr] border border-black text-[10px]">
      <div className="border-r border-black p-2">
        <p className="text-[12px] font-bold">M/s. {party.name}</p>
        <p className="whitespace-pre-line">{party.address}</p>
        {party.phone ? <p>Contact No.: {party.phone}</p> : null}
        <p className="mt-1">
          <b>GSTIN No.:</b> {party.gstin ?? '-'}
        </p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] content-start gap-x-3 gap-y-0.5 p-2">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-bold">{label}</dt>
            <dd>: {value || '-'}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function PrintTotals({
  words,
  totals,
  notes,
  from,
}: {
  words: string;
  from?: Letterhead;
  totals: ReactNode;
  notes: Array<[label: string, value: string | null]>;
}) {
  const { admin } = useAuth();
  return (
    <div className="mt-2 grid break-inside-avoid grid-cols-[3fr_2fr] border border-black text-[10px]">
      <div className="space-y-1 border-r border-black p-2">
        <p>
          <b>GSTIN No.:</b> {(from ?? admin?.company)?.gstin ?? '-'}
        </p>
        <p>
          <b>Bill Amount:</b> <i>{words}</i>
        </p>
        {notes.map(([label, value]) =>
          value ? (
            <p key={label} className="whitespace-pre-line">
              <b>{label}:</b> {value}
            </p>
          ) : null,
        )}
      </div>
      <div className="p-2">{totals}</div>
    </div>
  );
}
