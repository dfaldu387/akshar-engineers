import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  billingContactSchema,
  changePasswordSchema,
  invoiceSettingsSchema,
  type BillingContact,
  type BillingContactInput,
  type ChangePasswordInput,
  type InvoiceSettings,
  type InvoiceSettingsInput,
} from '@akshar/shared';
import { FormField } from '../../components/common/form-field';
import { PageHeader } from '../../components/common/page-header';
import { PasswordInput } from '../../components/common/password-input';
import { FieldGrid, RecordDialog, errorAt } from '../../components/common/record-dialog';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { masterService } from '../../services/master.service';

function ContactDialog({ contact, onClose }: { contact: BillingContact; onClose: () => void }) {
  return (
    <RecordDialog<BillingContactInput>
      schema={billingContactSchema}
      defaults={contact}
      title="Payment details"
      description="Every company sees this on its billing page."
      submitLabel="Save"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.saveBillingContact(input);
        toast.success('Payment details saved');
      }}
    >
      {(form) => (
        <FieldGrid
          form={form}
          fields={[
            { name: 'name', label: 'Contact name', wide: true },
            { name: 'phone', label: 'Phone', wide: true },
            { name: 'email', label: 'Email', type: 'email', wide: true },
            {
              name: 'instructions',
              label: 'How to pay',
              type: 'textarea',
              hint: 'For example your UPI ID or bank account for receiving payments',
            },
          ]}
        />
      )}
    </RecordDialog>
  );
}

function BusinessDialog({ settings, onClose }: { settings: InvoiceSettings; onClose: () => void }) {
  return (
    <RecordDialog<InvoiceSettingsInput>
      schema={invoiceSettingsSchema}
      defaults={settings}
      title="Business details for invoices"
      description="Used on new invoices. Invoices already made do not change."
      submitLabel="Save"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.saveInvoiceSettings(input);
        toast.success('Business details saved');
      }}
    >
      {(form) => (
        <FieldGrid
          form={form}
          fields={[
            { name: 'businessName', label: 'Business name', required: true, wide: true },
            { name: 'gstin', label: 'GSTIN', wide: true, hint: 'Blank = not registered, so no tax is shown' },
            {
              name: 'gstRate',
              label: 'GST rate %',
              type: 'number',
              step: '0.01',
              wide: true,
              hint: 'Included in the amount received',
            },
            { name: 'sacCode', label: 'SAC code', wide: true, hint: 'Service code. Ask your accountant' },
            { name: 'address', label: 'Address *', type: 'textarea' },
          ]}
        />
      )}
    </RecordDialog>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const fields = [
    ['currentPassword', 'Current password', 'current-password'],
    ['newPassword', 'New password', 'new-password'],
    ['confirmPassword', 'Repeat new password', 'new-password'],
  ] as const;
  return (
    <RecordDialog<ChangePasswordInput>
      schema={changePasswordSchema}
      defaults={{ currentPassword: '', newPassword: '', confirmPassword: '' }}
      title="Change your password"
      description="You stay signed in here and are signed out everywhere else."
      submitLabel="Change password"
      size="sm"
      onClose={onClose}
      onSave={async (input) => {
        await masterService.changePassword(input);
        toast.success('Password changed');
      }}
    >
      {(form) => (
        <div className="space-y-3">
          {fields.map(([name, label, autoComplete]) => (
            <FormField key={name} label={label} required error={errorAt(form.formState.errors, name)}>
              <PasswordInput autoComplete={autoComplete} {...form.register(name)} />
            </FormField>
          ))}
        </div>
      )}
    </RecordDialog>
  );
}

export function MasterSettingsPage() {
  const contact = useQuery({ queryKey: ['master', 'billing-contact'], queryFn: masterService.billingContact });
  const business = useQuery({ queryKey: ['master', 'invoice-settings'], queryFn: masterService.invoiceSettings });
  const [open, setOpen] = useState<'contact' | 'business' | 'password' | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Payment details</CardTitle>
            <CardDescription>
              Payments are made to you directly, so tell companies whom to contact and how to pay.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {contact.isError ? (
              <ErrorState message={contact.error.message} onRetry={() => contact.refetch()} />
            ) : !contact.data ? (
              <LoadingSkeleton rows={2} />
            ) : (
              <>
                <p className="font-medium">
                  {[contact.data.name, contact.data.phone, contact.data.email].filter(Boolean).join(' · ') ||
                    'No contact set yet'}
                </p>
                {contact.data.instructions ? (
                  <p className="whitespace-pre-line text-muted-foreground">{contact.data.instructions}</p>
                ) : null}
                <Button variant="outline" onClick={() => setOpen('contact')}>
                  Edit payment details
                </Button>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Business details for invoices</CardTitle>
            <CardDescription>Every payment you record gets an invoice from this business.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {business.isError ? (
              <ErrorState message={business.error.message} onRetry={() => business.refetch()} />
            ) : !business.data ? (
              <LoadingSkeleton rows={2} />
            ) : (
              <>
                <p className="font-medium">
                  {business.data.businessName ?? 'Not filled in yet, so no invoices are made'}
                </p>
                {business.data.address ? (
                  <p className="whitespace-pre-line text-muted-foreground">{business.data.address}</p>
                ) : null}
                {business.data.businessName ? (
                  <p className="text-muted-foreground">
                    {business.data.gstin
                      ? `GSTIN ${business.data.gstin} · GST ${business.data.gstRate}% · SAC ${business.data.sacCode}`
                      : 'Not registered for GST'}
                  </p>
                ) : null}
                <Button variant="outline" onClick={() => setOpen('business')}>
                  Edit business details
                </Button>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Your password</CardTitle>
            <CardDescription>It opens every company&apos;s subscription, so keep it to yourself.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => setOpen('password')}>
              Change password
            </Button>
          </CardContent>
        </Card>
      </div>
      {open === 'contact' && contact.data ? <ContactDialog contact={contact.data} onClose={close} /> : null}
      {open === 'business' && business.data ? <BusinessDialog settings={business.data} onClose={close} /> : null}
      {open === 'password' ? <PasswordDialog onClose={close} /> : null}
    </div>
  );
}
