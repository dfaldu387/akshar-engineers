import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KpiChart } from '../features/dashboard/kpi-chart';
import { changeOf, KpiTile, shortMoney } from '../features/dashboard/kpi-tile';
import { ThemeProvider } from '../contexts/theme-context';

describe('key figures', () => {
  it('writes amounts in lakh and crore', () => {
    expect([18_500, 420_000, 13_500_000].map(shortMoney)).toEqual(['₹18,500', '₹4.2 lakh', '₹1.35 crore']);
  });

  it('compares shares by points and amounts by percent, and says nothing without a base', () => {
    expect(changeOf({ value: 82.5, previous: 80 }, 'percent')).toEqual({ text: '2.5 points', direction: 1 });
    expect(changeOf({ value: 50, previous: 200 }, 'count')).toEqual({ text: '75%', direction: -1 });
    expect(changeOf({ value: 31, previous: 1 }, 'count')).toEqual({ text: '30', direction: 1 });
    expect(changeOf({ value: null, previous: 3 }, 'days')).toBeNull();
  });

  it('marks a falling rejection as good', () => {
    render(<KpiTile label="Rejection" figure={{ value: 2, previous: 5 }} unit="percent" good="down" before="July" />);
    expect(screen.getByText('3 points').className).toContain('text-success');
  });

  it('shows every chart as a table too', async () => {
    const chart = (rows: Array<{ name: string; qty: number }>) => (
      <ThemeProvider>
        <KpiChart
          title="Causes"
          description=""
          rows={rows}
          nameKey="name"
          nameLabel="Cause"
          series={[{ key: 'qty', label: 'Pieces', colour: 'main' }]}
          empty="Nothing rejected"
        />
      </ThemeProvider>
    );
    const { rerender } = render(chart([{ name: 'Crack', qty: 1200 }]));
    await userEvent.click(screen.getByRole('button', { name: 'Causes: show as table' }));
    expect(screen.getByRole('row', { name: 'Crack 1,200' })).toBeInTheDocument();
    rerender(chart([]));
    expect(screen.getByText('Nothing rejected')).toBeInTheDocument();
  });
});
