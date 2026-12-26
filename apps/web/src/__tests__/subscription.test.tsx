import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import {
  inclusiveTotals,
  nextPeriodStart,
  periodEnd,
  subscriptionState,
  type CompanyDetail,
  type Plan,
  type SubscriptionOverview,
  type SubscriptionRecord,
} from '@akshar/shared';
import { InvoiceButton } from '../components/common/subscription-invoice';
import { SubscriptionEnded, SubscriptionNotice } from '../components/layout/subscription-notice';
import { AuthContext, type AuthContextValue } from '../contexts/auth-context';
import { PaymentDialog } from '../features/master/master-forms';
import { ProfilePage } from '../features/profile/profile-page';
import { SubscriptionTab } from '../features/profile/subscription-tab';
import { shopToday } from '../lib/format';
import { masterService } from '../services/master.service';
import { settingsService } from '../services/settings.service';

const PLAN: Plan = {
  id: '0b9d3f0e-6b2c-4b55-9a57-6f0d9c1f2a11',
  name: 'Yearly',
  description: null,
  price: 12000,
  months: 12,
  maxUsers: 10,
  features: 'Planning\nInvoices',
  isActive: true,
};

function show(ui: ReactNode, permissions: string[] = [], endsOn: string | null = null, today = '2026-12-26') {
  const auth = {
    admin: { company: { name: 'Akshar Engineers', subscription: subscriptionState(endsOn, 7, today) } },
    can: (p: string) => permissions.includes(p),
  } as unknown as AuthContextValue;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('subscription reminders', () => {
  it('reminds only those who look after billing, and only near the end', () => {
    const { unmount } = show(<SubscriptionNotice />, ['subscription.view'], '2027-01-05');
    expect(screen.getByRole('status')).toHaveTextContent('10 days left');
    unmount();
    const other = show(<SubscriptionNotice />, [], '2027-01-05');
    expect(screen.queryByRole('status')).toBeNull();
    other.unmount();
    show(<SubscriptionNotice />, ['subscription.view'], '2027-06-01');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('tells staff whom to ask once it has ended', () => {
    show(<SubscriptionEnded />, [], '2026-12-01');
    expect(screen.getByText(/ask your ERP administrator/i)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

it('shows the plan, users and payments of the company', async () => {
  vi.spyOn(settingsService, 'subscription').mockResolvedValue({
    plan: PLAN,
    subscription: subscriptionState('2027-12-25', 7, '2026-12-26'),
    users: { active: 6, max: 10 },
    payments: [],
    plans: [PLAN],
    contact: { name: 'Accounts', phone: null, email: null, instructions: 'Pay by UPI' },
  } satisfies SubscriptionOverview);
  show(<SubscriptionTab />);
  expect(await screen.findByText('Valid until 25-12-2027 (364 days left)')).toBeInTheDocument();
  expect(screen.getByText('6 of 10')).toBeInTheDocument();
  expect(screen.getByText('Your plan')).toBeInTheDocument();
  expect(screen.getByText('Up to 10 users')).toBeInTheDocument();
  expect(screen.getByText('Pay by UPI')).toBeInTheDocument();
});

it('mentions no price for a plan without one', async () => {
  const launch = { ...PLAN, name: 'Launch Offer', price: null, maxUsers: null };
  vi.spyOn(settingsService, 'subscription').mockResolvedValue({
    plan: launch,
    subscription: subscriptionState(null, 7, '2026-12-26'),
    users: { active: 5, max: null },
    payments: [],
    plans: [launch],
    contact: { name: null, phone: null, email: null, instructions: null },
  } satisfies SubscriptionOverview);
  show(<SubscriptionTab />);
  expect(await screen.findAllByText('Launch Offer')).toHaveLength(2);
  expect(screen.queryByText('Price')).toBeNull();
  expect(screen.queryByText(/₹ /)).toBeNull();
});

it('offers the billing tab on the profile only to those who look after billing', () => {
  const { unmount } = show(<ProfilePage />, ['profile.view', 'subscription.view']);
  expect(screen.getByRole('tab', { name: 'Subscription & Billing' })).toBeInTheDocument();
  unmount();
  show(<ProfilePage />, ['profile.view']);
  expect(screen.getAllByRole('tab')).toHaveLength(4);
});

it('fills amount and dates from the plan when a payment is recorded', async () => {
  const today = shopToday();
  const endsOn = periodEnd(today, 1);
  vi.spyOn(masterService, 'plans').mockResolvedValue([PLAN]);
  vi.spyOn(masterService, 'invoiceSettings').mockResolvedValue({
    businessName: null,
    address: null,
    gstin: null,
    gstRate: null,
    sacCode: null,
  });
  const save = vi.spyOn(masterService, 'addPayment').mockResolvedValue({} as never);
  const company = { id: 'c1', name: 'Sample', planId: null, subscription: subscriptionState(endsOn, 7, today) };
  show(<PaymentDialog company={company as CompanyDetail} onClose={() => undefined} />);
  await userEvent.selectOptions(await screen.findByLabelText(/^Plan/), PLAN.id);
  expect(screen.getByText(/No invoice is made until you add your business details/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  const from = nextPeriodStart(endsOn, today);
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ amount: 12000, paidOn: today, periodFrom: from, periodTo: periodEnd(from, 12) }),
    ),
  );
});

describe('subscription invoice', () => {
  const record = (gstin: string | null): SubscriptionRecord => ({
    id: 'r1',
    kind: 'payment',
    planName: 'Yearly',
    amount: 11800,
    paidOn: '2026-12-26',
    method: 'upi',
    reference: 'UTR 9',
    periodFrom: '2026-12-26',
    periodTo: '2027-12-25',
    createdAt: '2026-12-26T05:00:00.000Z',
    cancelledAt: null,
    invoice: {
      invoiceNo: 'SUB/26-27/001',
      invoiceDate: '2026-12-26',
      seller: { name: 'Provider', address: 'Rajkot', phone: null, email: null, gstin },
      billTo: { name: 'Akshar Engineers', address: null, gstin: null, stateCode: '24' },
      gstRate: gstin ? 18 : 0,
      sacCode: null,
      totals: inclusiveTotals(11800, gstin ? 18 : 0, '24', '24'),
    },
  });
  const paper = () => document.querySelector('.print-document')!;

  it('opens from its number and prints on the letterhead of the provider', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    show(<InvoiceButton record={record('24ABIFA8867G1Z5')} />);
    await userEvent.click(screen.getByRole('button', { name: 'SUB/26-27/001' }));
    expect(screen.getByRole('dialog', { name: 'Tax Invoice SUB/26-27/001' })).toHaveTextContent('CGST 9%900.00');
    expect(paper().querySelector('header')).toHaveTextContent('Provider');
    expect(paper()).toHaveTextContent('Eleven Thousand Eight Hundred Only');
    expect(paper()).toHaveTextContent('For, PROVIDER');
    await userEvent.click(screen.getByRole('button', { name: /Print or save as PDF/ }));
    expect(print).toHaveBeenCalledOnce();
  });

  it('is a plain invoice without tax when the provider has no GSTIN', async () => {
    show(<InvoiceButton record={record(null)} />);
    await userEvent.click(screen.getByRole('button', { name: 'SUB/26-27/001' }));
    expect(screen.getByRole('dialog', { name: 'Invoice SUB/26-27/001' })).toBeInTheDocument();
    expect(screen.queryByText(/CGST|IGST/)).toBeNull();
    expect(paper()).not.toHaveTextContent('Tax Invoice');
  });
});
