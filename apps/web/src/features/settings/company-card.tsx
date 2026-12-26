import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { GST_STATES, companyDetailsSchema, type CompanyDetailsInput, type CompanyProfile } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { ME_QUERY_KEY } from '../../contexts/auth-context';
import { useAuth } from '../../hooks/use-auth';
import { settingsService } from '../../services/settings.service';

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const stateName = (code: string) => `${code} · ${GST_STATES[code] ?? ''}`;

function EditDialog({ company, onClose }: { company: CompanyProfile; onClose: () => void }) {
  return (
    <RecordDialog<CompanyDetailsInput>
      schema={companyDetailsSchema}
      defaults={company}
      title="Edit company details"
      description="Printed on every document, including older ones when they are printed again."
      submitLabel="Save changes"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await settingsService.updateCompany(input);
        toast.success('Company details saved');
      }}
    >
      {(form) => (
        <FieldGrid
          form={form}
          fields={[
            { name: 'name', label: 'Company name', required: true, wide: true },
            {
              name: 'gstin',
              label: 'GSTIN',
              wide: true,
              hint: `Must start with ${company.stateCode}, the state of the company`,
            },
            { name: 'phone', label: 'Phone' },
            { name: 'email', label: 'Email', type: 'email' },
            { name: 'website', label: 'Website', wide: true },
            { name: 'address', label: 'Address', type: 'textarea' },
          ]}
        />
      )}
    </RecordDialog>
  );
}

function Logo({ company, canEdit }: { company: CompanyProfile; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const save = useMutation({
    mutationFn: (file: File | null) => (file ? settingsService.uploadLogo(file) : settingsService.removeLogo()),
    onSuccess: (_res, file) => {
      toast.success(file ? 'Logo updated' : 'Logo removed');
      return queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    },
    onError: (err) => setError(err.message),
    onSettled: () => setRemoving(false),
  });
  const pick = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) return setError('Use a PNG, JPEG or WebP image.');
    if (file.size > MAX_LOGO_BYTES) return setError('The image must be 2 MB or smaller.');
    save.mutate(file);
  };
  return (
    <div className="space-y-3">
      {/* White in dark mode too, because this is how it looks on paper. */}
      <div className="flex h-28 items-center justify-center rounded-lg border border-border bg-white p-4">
        {company.logoUrl ? (
          <img src={company.logoUrl} alt={`${company.name} logo`} className="max-h-full max-w-full object-contain" />
        ) : (
          <p className="text-center text-lg font-bold text-[#0058A0]">{company.name}</p>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {canEdit ? (
        <>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium shadow-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              <Upload className="size-4" aria-hidden="true" />
              {save.isPending ? 'Saving…' : company.logoUrl ? 'Change logo' : 'Upload logo'}
              <input
                type="file"
                accept={LOGO_TYPES.join(',')}
                className="sr-only"
                disabled={save.isPending}
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {company.logoUrl ? (
              <Button variant="ghost" onClick={() => setRemoving(true)} disabled={save.isPending}>
                <Trash2 aria-hidden="true" /> Remove
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 2 MB. A wide logo prints best.</p>
        </>
      ) : null}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove the logo?"
        description="Documents and the menu will show the company name instead. To get the logo back, upload it again."
        confirmLabel="Remove logo"
        tone="destructive"
        loading={save.isPending}
        onConfirm={() => save.mutate(null)}
      />
    </div>
  );
}

/** The company as it appears on its own documents. */
export function CompanyCard() {
  const { admin, can } = useAuth();
  const [editing, setEditing] = useState(false);
  const company = admin?.company;
  if (!company) return null;
  const canEdit = can('settings.edit');
  const rows: Array<[string, string | null]> = [
    ['Company name', company.name],
    ['GSTIN', company.gstin],
    ['State', stateName(company.stateCode)],
    ['Phone', company.phone],
    ['Email', company.email],
    ['Website', company.website],
    ['Address', company.address],
  ];
  return (
    <Card>
      <div className="flex items-start justify-between gap-3 pr-4 pt-4">
        <CardHeader className="pt-0">
          <CardTitle>Company details</CardTitle>
          <CardDescription>Printed on orders, invoices, slips and reports</CardDescription>
        </CardHeader>
        {canEdit ? (
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" /> Edit details
          </Button>
        ) : null}
      </div>
      <CardContent className="grid gap-6 md:grid-cols-[280px_1fr]">
        <Logo company={company} canEdit={canEdit} />
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-8 gap-y-3 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 whitespace-pre-line break-words font-medium">{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
      {editing ? <EditDialog company={company} onClose={() => setEditing(false)} /> : null}
    </Card>
  );
}
