import { useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartColumn, Table2 } from 'lucide-react';
import { EmptyState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { useTheme } from '../../contexts/theme-context';
import { formatNumber } from '../../lib/format';

/** Checked for colour-blind readers and contrast on the card of each theme. Red is kept for what is late or stuck. */
const COLOURS = {
  light: {
    main: '#0058A0',
    second: '#f47230',
    bad: '#B83228',
    grid: '#E6EBF0',
    axis: '#CBD5DF',
    text: '#56657a',
    ink: '#1d2935',
    cursor: '#F1F6FB',
    card: '#ffffff',
  },
  dark: {
    main: '#5BA6DE',
    second: '#e76624',
    bad: '#EB6263',
    grid: '#263241',
    axis: '#354456',
    text: '#9FB0C2',
    ink: '#E8EEF5',
    cursor: '#1C2734',
    card: '#17212C',
  },
};

export interface Series<T> {
  key: keyof T & string;
  label: string;
  colour: 'main' | 'second' | 'bad';
}

interface Props<T> {
  title: string;
  description: string;
  rows: T[];
  /** The field that names a row, and what it is called above the table. */
  nameKey: keyof T & string;
  nameLabel: string;
  series: Array<Series<T>>;
  /** `across` draws horizontal bars, for rows with long names. */
  layout?: 'up' | 'across';
  stacked?: boolean;
  unit?: string;
  /** A limit or target, drawn as a named line. */
  target?: { value: number; label: string };
  empty: string;
  action?: ReactNode;
}

/** A card with a bar chart that can also be read as a table. */
export function KpiChart<T extends object>(props: Props<T>) {
  const {
    title,
    description,
    rows,
    nameKey,
    nameLabel,
    series,
    layout = 'up',
    stacked,
    unit = '',
    target,
    empty,
  } = props;
  const [asTable, setAsTable] = useState(false);
  const c = COLOURS[useTheme().resolved];
  const across = layout === 'across';
  const show = (n: unknown) => (typeof n === 'number' ? `${formatNumber(n)}${unit}` : '—');
  // One style along the whole axis.
  const inThousands = rows.some((r) => series.reduce((n, s) => Math.max(n, Number(r[s.key]) || 0), 0) >= 10_000);
  const tick = { fontSize: 12, fill: c.text };
  const names = { dataKey: nameKey as string, tick, stroke: c.axis, tickLine: false, interval: 0 as const };
  const numbers = {
    tick,
    stroke: c.axis,
    axisLine: false,
    tickLine: false,
    allowDecimals: false,
    tickFormatter: (n: number) => (inThousands && n > 0 ? `${formatNumber(n / 1000)}K` : show(n)),
  };
  return (
    <Card className="flex min-w-0 flex-col">
      <CardHeader className="flex-row items-start justify-between gap-2 pb-2">
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {rows.length > 0 ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={asTable ? `${title}: show as chart` : `${title}: show as table`}
            title={asTable ? 'Show as chart' : 'Show as table'}
            onClick={() => setAsTable(!asTable)}
          >
            {asTable ? <ChartColumn aria-hidden="true" /> : <Table2 aria-hidden="true" />}
          </Button>
        ) : null}
      </CardHeader>
      <div className="flex flex-1 flex-col px-4 pb-3">
        {rows.length === 0 ? (
          <EmptyState title={empty} />
        ) : asTable ? (
          <table className="w-full text-sm">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="py-1.5 text-left font-medium">
                  {nameLabel}
                </th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="py-1.5 pl-3 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={String(r[nameKey])} className="border-b border-border last:border-0">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {String(r[nameKey])}
                  </th>
                  {series.map((s) => (
                    <td key={s.key} className="py-1.5 pl-3 text-right tabular-nums">
                      {show(r[s.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="relative flex-1" style={{ minHeight: across ? Math.max(150, rows.length * 34 + 60) : 240 }}>
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={rows}
                  layout={across ? 'vertical' : 'horizontal'}
                  margin={{ top: target && !across ? 18 : 8, right: across ? 48 : 8, bottom: 0, left: 0 }}
                  barGap={2}
                  accessibilityLayer
                >
                  <CartesianGrid vertical={across} horizontal={!across} stroke={c.grid} />
                  {across ? <XAxis type="number" {...numbers} /> : <XAxis type="category" {...names} />}
                  {across ? (
                    <YAxis type="category" width={128} {...names} />
                  ) : (
                    <YAxis type="number" width={52} {...numbers} />
                  )}
                  <Tooltip
                    cursor={{ fill: c.cursor }}
                    formatter={(value, name) => [show(value), name]}
                    contentStyle={{ borderRadius: 6, border: `1px solid ${c.axis}`, background: c.card, fontSize: 12 }}
                    labelStyle={{ color: c.text }}
                    itemStyle={{ color: c.ink, fontWeight: 600 }}
                  />
                  {series.length > 1 ? (
                    <Legend
                      verticalAlign="top"
                      align="left"
                      height={34}
                      itemSorter={null}
                      iconType="square"
                      iconSize={9}
                      formatter={(label) => <span style={{ color: c.text, fontSize: 12 }}>{label}</span>}
                    />
                  ) : null}
                  {target ? (
                    <ReferenceLine
                      {...(across ? { x: target.value } : { y: target.value })}
                      stroke={c.text}
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                      label={{
                        value: target.label,
                        position: across ? 'top' : 'insideTopRight',
                        fill: c.text,
                        fontSize: 11,
                      }}
                    />
                  ) : null}
                  {series.map((s) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key as string}
                      name={s.label}
                      fill={c[s.colour]}
                      maxBarSize={across ? 16 : 24}
                      stackId={stacked ? 'all' : undefined}
                      stroke={stacked ? c.card : undefined}
                      strokeWidth={stacked ? 1 : 0}
                      radius={stacked ? 0 : across ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {series.length === 1 ? (
                        <LabelList
                          dataKey={s.key as string}
                          position={across ? 'right' : 'top'}
                          formatter={show}
                          fill={c.ink}
                          fontSize={12}
                        />
                      ) : null}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
        {props.action}
      </div>
    </Card>
  );
}
