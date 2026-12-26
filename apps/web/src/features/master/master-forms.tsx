import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import {
  DEFAULT_GRACE_DAYS,
  GST_STATES,
  PAYMENT_METHODS,
  companyAccessSchema,
  companyCreateSchema,
  companyOwnerSchema,
  companyUpdateSchema,
  nextPeriodStart,
  ownerPasswordSchema,
  paymentSchema,
  periodEnd,
  recordCancelSchema,
  subscriptionChangeSchema,
  type CompanyAccessInput,
  type CompanyCreateInput,
  type CompanyDetail,
  type CompanyOwner,
  type CompanyOwnerInput,
  type CompanyUpdateInput,
  type MasterRecord,
  type PaymentInput,
  type Plan,
  type SubscriptionChangeInput,
} from '@akshar/shared';
import { FormField } from '../../components/common/form-field';
import { PasswordInput } from '../../components/common/password-input';
import { FieldGrid, RecordDialog, errorAt, type FieldDef } from '../../components/common/record-dialog';
import { planPrice, subscriptionText } from '../../components/common/subscription';
import { formatDay, formatMoney, shopToday } from '../../lib/format';
import { masterService } from '../../services/master.service';

type Close = { onClose: () => void };
type OfCompany = Close & { company: CompanyDetail };

const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const STATES = Object.entries(GST_STATES)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([value, label]) => ({ value, label: `${value} · ${label}` }));

export const usePlans = () => useQuery({ queryKey: ['master', 'plans'], queryFn: masterService.plans });

/** Plans on sale, plus the one the company already has. */
function planOptions(plans: Plan[] | undefined, current?: string | null) {
  return (plans ?? [])
    .filter((p) => p.isActive || p.id === current)
    .map((p) => ({ value: p.id, label: [p.name, planPrice(p)].filter(Boolean).join(' · ') }));
}

function PasswordField({ form, name, label }: { form: UseFormReturn<FieldValues>; name: string; label: string }) {
  return (
    <FormField
      label={label}
      required
      className="col-span-2"
      hint="At least 12 characters with capital and small letters, a number and a symbol"
      error={errorAt(form.formState.errors, name)}
    >
      <PasswordInput autoComplete="new-password" {...form.register(name)} />
    </FormField>
  );
}

const DETAIL_FIELDS: FieldDef[] = [
  { name: 'phone', label: 'Phone' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'website', label: 'Website' },
  {
    name: 'graceDays',
    label: 'Grace days',
    type: 'number',
    hint: 'Days the ERP keeps working after the end date',
  },
  { name: 'address', label: 'Address (printed on documents)', type: 'textarea' },
  { name: 'notes', label: 'Internal notes (not shown to the company)', type: 'textarea' },
];
const ownerFields = (prefix = ''): FieldDef[] => [
  { name: `${prefix}fullName`, label: 'Owner name', required: true, wide: true },
  { name: `${prefix}phone`, label: 'Owner phone', wide: true },
  { name: `${prefix}email`, label: 'Login email', type: 'email', required: true, wide: true },
];
const Heading = ({ children }: { children: string }) => (
  <h3 className="text-sm font-semibold text-primary">{children}</h3>
);

export function CreateCompanyDialog({ onClose, onCreated }: Close & { onCreated: (id: string) => void }) {
  const plans = usePlans();
  return (
    <RecordDialog<CompanyCreateInput>
      schema={companyCreateSchema}
      defaults={{
        ...Object.fromEntries(DETAIL_FIELDS.map((f) => [f.name, ''])),
        name: '',
        gstin: '',
        stateCode: '24',
        graceDays: DEFAULT_GRACE_DAYS,
        planId: '',
        endsOn: '',
        owner: { fullName: '', phone: '', email: '', password: '' },
      }}
      title="New company"
      description="Creates a separate, empty ERP for the company. It cannot see the data of any other company."
      submitLabel="Create company"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        const company = await masterService.createCompany(input);
        toast.success(`${company.name} created`);
        onCreated(company.id);
      }}
    >
      {(form) => (
        <div className="space-y-4">
          <Heading>Company</Heading>
          <FieldGrid
            form={form}
            fields={[
              { name: 'name', label: 'Company name', required: true, wide: true },
              { name: 'gstin', label: 'GSTIN' },
              {
                name: 'stateCode',
                label: 'State',
                type: 'select',
                options: STATES,
                required: true,
                hint: 'Decides CGST/SGST or IGST. Cannot be changed later',
              },
              ...DETAIL_FIELDS,
            ]}
          />
          <Heading>Subscription</Heading>
          <FieldGrid
            form={form}
            fields={[
              {
                name: 'planId',
                label: 'Plan',
                type: 'select',
                placeholder: 'No plan yet',
                options: planOptions(plans.data),
                wide: true,
              },
              {
                name: 'endsOn',
                label: 'Access until',
                type: 'date',
                wide: true,
                hint: 'For example the end of a free trial. Blank = no end date',
              },
            ]}
          />
          <Heading>Owner login</Heading>
          <FieldGrid form={form} fields={ownerFields('owner.')} />
          <div className="grid grid-cols-2">
            <PasswordField form={form} name="owner.password" label="Password" />
          </div>
        </div>
      )}
    </RecordDialog>
  );
}

export function EditCompanyDialog({ company, onClose }: OfCompany) {
  return (
    <RecordDialog<CompanyUpdateInput>
      schema={companyUpdateSchema}
      defaults={company}
      title={`Edit ${company.name}`}
      submitLabel="Save changes"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.updateCompany(company.id, input);
        toast.success('Company details saved');
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid
            form={form}
            fields={[
              { name: 'name', label: 'Company name', required: true, wide: true },
              { name: 'gstin', label: 'GSTIN', wide: true },
              ...DETAIL_FIELDS,
            ]}
          />
          <label className="flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" {...form.register('showFormNumbers')} />
            Print form numbers on documents (Akshar&apos;s own, such as F/MKT/08)
          </label>
        </div>
      )}
    </RecordDialog>
  );
}

function PaymentFields({ form, plans }: { form: UseFormReturn<FieldValues>; plans: Plan[] }) {
  const planId: string = form.watch('planId');
  const from: string = form.watch('periodFrom');
  const plan = plans.find((p) => p.id === planId);
  // The usual amount and end date follow the plan; both can still be typed over.
  useEffect(() => {
    if (plan?.price != null) form.setValue('amount', String(plan.price));
  }, [form, plan]);
  useEffect(() => {
    if (plan && from) form.setValue('periodTo', periodEnd(from, plan.months));
  }, [form, plan, from]);
  return (
    <FieldGrid
      form={form}
      fields={[
        {
          name: 'planId',
          label: 'Plan',
          type: 'select',
          placeholder: 'Choose the plan',
          options: planOptions(plans, planId),
          required: true,
          wide: true,
        },
        { name: 'amount', label: 'Amount received (₹)', type: 'number', step: '0.01', required: true },
        { name: 'paidOn', label: 'Received on', type: 'date', required: true },
        { name: 'method', label: 'Paid by', type: 'select', options: options(PAYMENT_METHODS), required: true },
        { name: 'reference', label: 'UTR / cheque No.' },
        { name: 'periodFrom', label: 'Period from', type: 'date', required: true },
        { name: 'periodTo', label: 'Valid until', type: 'date', required: true },
        { name: 'note', label: 'Internal note (not shown to the company)', type: 'textarea' },
      ]}
    />
  );
}

export function PaymentDialog({ company, onClose }: OfCompany) {
  const plans = usePlans();
  const seller = useQuery({ queryKey: ['master', 'invoice-settings'], queryFn: masterService.invoiceSettings });
  const today = shopToday();
  if (!plans.data || seller.isPending) return null;
  const invoice = seller.data?.businessName
    ? 'An invoice is made for the amount received.'
    : 'No invoice is made until you add your business details under Settings.';
  return (
    <RecordDialog<PaymentInput>
      schema={paymentSchema}
      defaults={{
        planId: company.planId ?? '',
        amount: '',
        paidOn: today,
        method: 'bank_transfer',
        reference: '',
        periodFrom: nextPeriodStart(company.subscription.endsOn, today),
        periodTo: '',
        note: '',
      }}
      title={`Record payment from ${company.name}`}
      description={`${subscriptionText(company.subscription)}. Saving moves the date to the new "Valid until". ${invoice}`}
      submitLabel="Record payment"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.addPayment(company.id, input);
        toast.success(`Payment recorded. Valid until ${formatDay(input.periodTo)}`);
      }}
    >
      {(form) => <PaymentFields form={form} plans={plans.data} />}
    </RecordDialog>
  );
}

export function ChangeSubscriptionDialog({ company, onClose }: OfCompany) {
  const plans = usePlans();
  return (
    <RecordDialog<SubscriptionChangeInput>
      schema={subscriptionChangeSchema}
      defaults={{ planId: company.planId, endsOn: company.subscription.endsOn, note: '' }}
      title="Change plan or date"
      description="For a free trial, an extension or a correction. Use Record payment when money was received."
      submitLabel="Save change"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.changeSubscription(company.id, input);
        toast.success('Subscription changed');
      }}
    >
      {(form) => (
        <FieldGrid
          form={form}
          fields={[
            {
              name: 'planId',
              label: 'Plan',
              type: 'select',
              placeholder: 'No plan',
              options: planOptions(plans.data, company.planId),
              wide: true,
            },
            { name: 'endsOn', label: 'Valid until', type: 'date', wide: true, hint: 'Blank = no end date' },
            { name: 'note', label: 'Reason *', type: 'textarea' },
          ]}
        />
      )}
    </RecordDialog>
  );
}

const REASON: FieldDef[] = [{ name: 'reason', label: 'Reason *', type: 'textarea' }];

export function CancelRecordDialog({ company, record, onClose }: OfCompany & { record: MasterRecord }) {
  const what = record.kind === 'payment' ? `payment of ₹ ${formatMoney(record.amount ?? 0)}` : 'change';
  return (
    <RecordDialog<{ reason: string }>
      schema={recordCancelSchema}
      defaults={{ reason: '' }}
      title={`Cancel this ${what}?`}
      description="The plan and date go back to what they were before it. The entry stays in the history as cancelled."
      submitLabel={`Cancel ${record.kind}`}
      size="sm"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.cancelRecord(company.id, record.id, input);
        toast.success('Entry cancelled');
      }}
    >
      {(form) => <FieldGrid form={form} fields={REASON} />}
    </RecordDialog>
  );
}

export function StopAccessDialog({ company, onClose }: OfCompany) {
  return (
    <RecordDialog<CompanyAccessInput>
      schema={companyAccessSchema}
      defaults={{ status: 'suspended', reason: '' }}
      title={`Stop access for ${company.name}?`}
      description="Everyone in the company is signed out at once and cannot sign in. No data is deleted, and access can be restored at any time."
      submitLabel="Stop access"
      size="sm"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.setAccess(company.id, input);
        toast.success('Access stopped');
      }}
    >
      {(form) => <FieldGrid form={form} fields={REASON} />}
    </RecordDialog>
  );
}

export function AddOwnerDialog({ company, onClose }: OfCompany) {
  return (
    <RecordDialog<CompanyOwnerInput>
      schema={companyOwnerSchema}
      defaults={{ fullName: '', phone: '', email: '', password: '' }}
      title="Add owner"
      description="An owner is a Super Admin of this company, with every permission in its ERP."
      submitLabel="Add owner"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.addOwner(company.id, input);
        toast.success(`${input.fullName} can now sign in`);
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid form={form} fields={ownerFields()} />
          <PasswordField form={form} name="password" label="Password" />
        </div>
      )}
    </RecordDialog>
  );
}

export function OwnerPasswordDialog({ company, owner, onClose }: OfCompany & { owner: CompanyOwner }) {
  return (
    <RecordDialog<{ password: string }>
      schema={ownerPasswordSchema}
      defaults={{ password: '' }}
      title={`New password for ${owner.fullName}`}
      description="The old password stops working and the owner is signed out everywhere."
      submitLabel="Set password"
      size="sm"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.setOwnerPassword(company.id, owner.id, input);
        toast.success('Password changed');
      }}
    >
      {(form) => <PasswordField form={form} name="password" label="New password" />}
    </RecordDialog>
  );
}
