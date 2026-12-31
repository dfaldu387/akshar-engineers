import { useId } from 'react';
import { useFieldArray, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { Plus, Trash2 } from 'lucide-react';
import { orderTotals, type Item, type ItemGroup } from '@akshar/shared';
import { FieldInput, errorAt, type FieldDef } from '../../components/common/record-dialog';
import { ItemPicker } from '../../components/common/item-picker';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../hooks/use-auth';
import { formatMoney } from '../../lib/format';
import { cn } from '../../lib/utils';

export interface LineColumn extends FieldDef {
  /** Tailwind width of the column. */
  width: string;
}

/** Editable item rows of an order or receipt. */
export function LineItems({
  form,
  columns,
  blank,
  amountOf,
  title = 'Items',
  fromItem,
  itemGroup = 'product',
}: {
  form: UseFormReturn<FieldValues>;
  columns: LineColumn[];
  blank: () => FieldValues;
  /** Adds an Amount column when given. */
  amountOf?: (line: FieldValues) => number;
  title?: string;
  /** Offers the saved items of `itemGroup`; the values fill a new row. */
  fromItem?: (item: Item) => FieldValues;
  itemGroup?: ItemGroup;
}) {
  const titleId = useId();
  // `id` is the saved line's own id, so the array's React key goes under another name.
  const { fields, append, remove, update } = useFieldArray({ control: form.control, name: 'lines', keyName: 'key' });
  const lines = (form.watch('lines') ?? []) as FieldValues[];
  const errors = form.formState.errors;
  const addSaved = (item: Item) => {
    const row = { ...blank(), ...fromItem?.(item) };
    // An untouched last row is used up first, rather than left behind empty.
    const last = lines.length - 1;
    if (last >= 0 && JSON.stringify(lines[last]) === JSON.stringify(blank())) update(last, row);
    else append(row, { shouldFocus: false });
  };
  const listError = errorAt(errors, 'lines') ?? errorAt(errors, 'lines.root');
  return (
    <fieldset className="min-w-0" aria-labelledby={titleId}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h3 id={titleId} className="font-heading text-sm font-semibold text-primary">
          {title}
        </h3>
        <Button type="button" variant="outline" size="sm" onClick={() => append(blank(), { shouldFocus: false })}>
          <Plus aria-hidden="true" /> Add item
        </Button>
        {fromItem ? <ItemPicker group={itemGroup} onPick={addSaved} /> : null}
      </div>
      <div className="relative overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/70 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-8 px-2 py-1.5 font-semibold">
                #
              </th>
              {columns.map((c) => (
                <th key={c.name} scope="col" className="whitespace-nowrap px-1 py-1.5 font-semibold">
                  {c.label}
                  {c.required ? <span className="text-destructive"> *</span> : null}
                </th>
              ))}
              {amountOf ? (
                <th scope="col" className="px-2 py-1.5 text-right font-semibold">
                  Amount
                </th>
              ) : null}
              <th scope="col" className="w-9">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {fields.map((field, i) => (
              <tr key={field.key} className="align-top">
                <td className="px-2 py-2.5 text-xs tabular-nums text-muted-foreground">{i + 1}</td>
                {columns.map((c) => {
                  const name = `lines.${i}.${c.name}`;
                  const error = errorAt(errors, name);
                  return (
                    <td key={c.name} className="px-1 py-1.5">
                      <div className={c.width}>
                        <FieldInput def={c} form={form} name={name} aria-label={`${c.label}, item ${i + 1}`} />
                        {error ? (
                          <p role="alert" className="mt-0.5 text-xs text-destructive">
                            {error}
                          </p>
                        ) : null}
                      </div>
                    </td>
                  );
                })}
                {amountOf ? (
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                    {formatMoney(amountOf(lines[i] ?? {}) || 0)}
                  </td>
                ) : null}
                <td className="py-1.5 pr-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove item ${i + 1}`}
                    onClick={() => remove(i)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {listError ? (
        <p role="alert" className="mt-2 text-xs font-medium text-destructive">
          {listError}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Tax and total as they will be printed, worked out while typing. */
export function TotalsPreview({
  amounts,
  gstRate,
  stateCode,
}: {
  amounts: number[];
  gstRate: number;
  stateCode?: string;
}) {
  const homeState = useAuth().admin?.company.stateCode;
  if (!stateCode || !homeState) return null;
  const t = orderTotals(
    amounts.map((a) => a || 0),
    gstRate || 0,
    stateCode,
    homeState,
  );
  return <TotalsList totals={t} gstRate={gstRate || 0} className="ml-auto w-64" />;
}

export function TotalsList({
  totals: t,
  gstRate,
  className,
}: {
  totals: ReturnType<typeof orderTotals>;
  gstRate: number;
  className?: string;
}) {
  const rows: Array<[string, number]> = [
    ['Sub total', t.subTotal],
    ...(t.igst
      ? ([[`IGST ${gstRate}%`, t.igst]] as Array<[string, number]>)
      : ([
          [`CGST ${gstRate / 2}%`, t.cgst],
          [`SGST ${gstRate / 2}%`, t.sgst],
        ] as Array<[string, number]>)),
    ['Round off', t.roundOff],
  ];
  return (
    <dl className={cn('space-y-1 text-sm', className)}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-6">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">{formatMoney(value)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-6 border-t border-border pt-1 font-semibold">
        <dt>Grand total</dt>
        <dd className="tabular-nums">₹ {formatMoney(t.grandTotal)}</dd>
      </div>
    </dl>
  );
}
