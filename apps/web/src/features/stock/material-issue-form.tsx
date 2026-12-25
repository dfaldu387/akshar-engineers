import { useEffect, useRef, useState } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { materialIssueSchema, type MaterialIssueInput, type StockLot } from '@akshar/shared';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { SearchInput } from '../../components/common/search-input';
import { useAuth } from '../../hooks/use-auth';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { formatNumber, shopToday } from '../../lib/format';
import { productionService, stockService } from '../../services/erp.service';
import { LineItems, type LineColumn } from '../orders/line-items';

type Kind = 'issue' | 'return';
const blankLine = () => ({ lotId: '', qtyKg: '', qtyNos: '' });
const quantity = (kg: number | null, nos: number | null) =>
  [kg ? `${formatNumber(kg)} kg` : '', nos ? `${formatNumber(nos)} nos` : ''].filter(Boolean).join(' / ');
const lotLabel = (l: StockLot) =>
  [
    l.description,
    l.size,
    l.metal,
    l.batchNo && `batch ${l.batchNo}`,
    l.heatNo && `heat ${l.heatNo}`,
    `${quantity(l.balanceKg, l.balanceNos)} left`,
  ]
    .filter(Boolean)
    .join(' · ');

/** Gives material to a work order, or takes surplus back from it. */
export function MaterialIssueForm({ kind, woNo = '', onClose }: { kind: Kind; woNo?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const issuing = kind === 'issue';
  return (
    <RecordDialog<MaterialIssueInput>
      schema={materialIssueSchema}
      defaults={{ kind, issueNo: '', issuedOn: shopToday(), woNo, issuedTo: '', note: '', lines: [blankLine()] }}
      title={issuing ? 'Issue material' : 'Return material'}
      description={
        issuing
          ? 'Takes material out of stock and fills in the issued material on the route card.'
          : 'Puts unused material from a work order back into the same batch and heat.'
      }
      submitLabel={issuing ? 'Issue material' : 'Return to stock'}
      size="xl"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await stockService.saveIssue(input);
        toast.success(`${data.issueNo} saved`);
        // From a work order the person stays there; otherwise the slip opens for printing.
        if (!woNo) navigate(`/material-issues/${data.id}`);
      }}
    >
      {(form) => <IssueFields form={form} kind={kind} fixedJob={woNo !== ''} />}
    </RecordDialog>
  );
}

function IssueFields({ form, kind, fixedJob }: { form: UseFormReturn<FieldValues>; kind: Kind; fixedJob: boolean }) {
  const { can } = useAuth();
  const issuing = kind === 'issue';
  const woNo = useDebouncedValue(String(form.watch('woNo') ?? '').trim(), 300).toUpperCase();
  const job = useQuery({
    queryKey: ['material-issues', 'job', woNo],
    queryFn: () => stockService.job(woNo),
    enabled: woNo !== '',
    retry: false,
  });
  const options = useQuery({
    queryKey: ['production', 'options'],
    queryFn: productionService.options,
    enabled: !fixedJob && can('production.view'),
  });

  // The list starts with the job's own metal; the search box widens it.
  const [search, setSearch] = useState('');
  const metal = job.data?.metal;
  useEffect(() => {
    if (metal) setSearch(metal);
  }, [metal]);
  const term = useDebouncedValue(search.trim(), 300);
  const params = { page: 1, pageSize: 100, search: term };
  const stock = useQuery({ queryKey: ['stock', params], queryFn: () => stockService.list(params), enabled: issuing });
  // Lots already chosen stay in the list when the search changes.
  const known = useRef(new Map<string, StockLot>());
  for (const l of stock.data?.data.items ?? []) known.current.set(l.id, l);
  const chosen = ((form.watch('lines') ?? []) as FieldValues[]).map((l) => String(l.lotId ?? ''));
  const found = stock.data?.data.items ?? [];
  const lots = [
    ...found,
    ...[...new Set(chosen)].flatMap((id) => {
      const lot = known.current.get(id);
      return lot && !found.some((l) => l.id === id) ? [lot] : [];
    }),
  ];
  const choices = issuing
    ? lots.map((l) => ({ value: l.id, label: lotLabel(l) }))
    : (job.data?.out ?? []).map((o) => ({ value: o.lotId, label: `${o.label} · ${quantity(o.kg, o.nos)} out` }));

  const fields: FieldDef[] = [
    {
      name: 'woNo',
      label: 'Work order',
      required: true,
      suggestions: options.data?.workOrders.map((w) => ({ value: w.woNo, label: `${w.partName}, ${w.metal}` })),
    },
    { name: 'issuedOn', label: issuing ? 'Issue date' : 'Return date', type: 'date', required: true },
    { name: 'issuedTo', label: issuing ? 'Issued to' : 'Returned by' },
    { name: 'issueNo', label: 'Slip No.', placeholder: 'Automatic' },
  ];
  const columns: LineColumn[] = [
    {
      name: 'lotId',
      label: 'Material',
      type: 'select',
      width: 'w-[36rem]',
      required: true,
      placeholder: choices.length ? 'Choose material' : issuing ? 'No stock matches the search' : 'Nothing to return',
      options: choices,
    },
    { name: 'qtyKg', label: 'Weight (kg)', type: 'number', step: '0.001', width: 'w-28' },
    { name: 'qtyNos', label: 'Nos', type: 'number', width: 'w-24' },
  ];
  const j = job.data;
  return (
    <div className="space-y-4">
      <FieldGrid fields={fields} form={form} />
      {woNo && (j || job.isError) ? (
        <p role="status" className="rounded-md border border-border bg-muted/60 px-3 py-2 text-sm">
          {j ? (
            <>
              <span className="font-semibold">
                {[j.partName, j.metal, j.size, `job of ${formatNumber(j.jobQty)}`].filter(Boolean).join(' · ')}
              </span>
              . {j.requiredKg ? `Needs about ${formatNumber(j.requiredKg)} kg. ` : ''}
              {j.issuedKg ? `${formatNumber(j.issuedKg)} kg issued so far.` : 'Nothing issued by weight yet.'}
              {issuing && !j.canIssue ? (
                <span className="font-semibold text-destructive"> This job is finished or cancelled.</span>
              ) : null}
            </>
          ) : (
            job.error?.message
          )}
        </p>
      ) : null}
      {issuing ? (
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Metal, size, heat, batch"
          label="Find material in stock"
        />
      ) : null}
      <LineItems
        form={form}
        columns={columns}
        blank={blankLine}
        title={issuing ? 'Material' : 'Material coming back'}
      />
      <FieldGrid fields={[{ name: 'note', label: 'Note', type: 'textarea' }]} form={form} />
    </div>
  );
}
