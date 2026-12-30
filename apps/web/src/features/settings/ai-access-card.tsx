import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { API_TOKEN_DAYS, apiTokenSchema, type ApiToken, type ApiTokenInput } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogBody, DialogContent, DialogHeader } from '../../components/ui/dialog';
import { API_BASE } from '../../lib/api';
import { formatDate, formatRelative } from '../../lib/format';
import { settingsService } from '../../services/settings.service';

const KEY = ['settings', 'ai-access'];
const address = () => `${window.location.origin}${API_BASE}/mcp`;

/** Keys that let an AI program read the ERP over MCP. */
export function AiAccessCard() {
  const queryClient = useQueryClient();
  const keys = useQuery({ queryKey: KEY, queryFn: settingsService.accessKeys });
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ApiToken | null>(null);
  const remove = useMutation({
    mutationFn: (key: ApiToken) => settingsService.removeAccessKey(key.id),
    onSuccess: () => toast.success('Access key removed'),
    onError: (err) => toast.error(err.message),
    onSettled: () => {
      setRemoving(null);
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  return (
    <Card>
      <div className="flex items-start justify-between gap-3 pr-4 pt-4">
        <CardHeader className="pt-0">
          <CardTitle>AI access (MCP)</CardTitle>
          <CardDescription>
            Lets an AI assistant such as Claude read the ERP and answer questions about it. It can never change
            anything, and it does not see Team Chat.
          </CardDescription>
        </CardHeader>
        <Button variant="outline" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" /> New key
        </Button>
      </div>
      <CardContent className="space-y-3 text-sm">
        <Copyable label="Server address" text={address()} />
        {keys.isPending ? (
          <LoadingSkeleton rows={2} />
        ) : keys.isError ? (
          <ErrorState message={keys.error.message} onRetry={() => keys.refetch()} />
        ) : keys.data.length === 0 ? (
          <p className="text-muted-foreground">No access keys yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {keys.data.map((k) => (
              <li key={k.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {k.name} <span className="font-normal text-muted-foreground">…{k.hint}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Reads what {k.ownerName} may see · {k.expiresAt ? validity(k.expiresAt) : 'no end date'} ·{' '}
                    {k.lastUsedAt ? `used ${formatRelative(k.lastUsedAt)}` : 'never used'}
                  </p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove ${k.name}`} onClick={() => setRemoving(k)}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {adding ? (
        <RecordDialog<ApiTokenInput>
          schema={apiTokenSchema}
          defaults={{ name: '', days: 90 }}
          title="New access key"
          description="Whoever has the key can read everything you may see in the ERP. Give it only to people you trust with that."
          submitLabel="Create key"
          onClose={() => setAdding(false)}
          onSave={async (input) => setMade(await settingsService.createAccessKey(input))}
        >
          {(form) => (
            <FieldGrid
              form={form}
              fields={[
                { name: 'name', label: 'Name', required: true, wide: true, hint: 'Who or what uses it' },
                {
                  name: 'days',
                  label: 'Valid for',
                  type: 'select',
                  options: [
                    ...API_TOKEN_DAYS.map((d) => ({ value: String(d), label: `${d} days` })),
                    { value: '', label: 'Until it is removed' },
                  ],
                },
              ]}
            />
          )}
        </RecordDialog>
      ) : null}
      {made ? <NewKey token={made} onClose={() => setMade(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.name ?? 'this key'}?`}
        description="Programs that use this key lose access at once. This cannot be undone."
        confirmLabel="Remove key"
        tone="destructive"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </Card>
  );
}

const validity = (iso: string) =>
  new Date(iso) < new Date() ? `expired on ${formatDate(iso)}` : `valid until ${formatDate(iso)}`;

function Copyable({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-start gap-1 rounded-md border border-border bg-muted px-2 py-1">
        <code className="min-w-0 flex-1 break-all py-1 text-xs">{text}</code>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => toast.success('Copied'),
              () => toast.error('Could not copy. Select the text instead.'),
            )
          }
        >
          <Copy aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function NewKey({ token, onClose }: { token: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="lg" keepOpen>
        <DialogHeader title="Your access key" description="Copy it now. For safety it is not shown again." />
        <DialogBody className="space-y-4 text-sm">
          <Copyable label="Access key" text={token} />
          <Copyable
            label="Command for Claude Code"
            text={`claude mcp add --transport http akshar-erp ${address()} --header "Authorization: Bearer ${token}"`}
          />
          <p className="text-muted-foreground">
            Other programs: add an MCP server of the type HTTP with the server address above, and a header named
            Authorization with the value Bearer, a space and the key.
          </p>
          <Button onClick={onClose}>I have copied it</Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
