import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { tvConnectSchema, type TvConnectInput, type TvScreen } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { Button } from '../../components/ui/button';
import { formatRelative } from '../../lib/format';
import { liveService } from '../../services/live.service';

const KEY = ['live-screens'];

/** Connects a television by the code it shows, and lists the connected ones. */
export function TvDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const screens = useQuery({ queryKey: KEY, queryFn: liveService.screens });
  const [removing, setRemoving] = useState<TvScreen | null>(null);
  const remove = useMutation({
    mutationFn: (s: TvScreen) => liveService.disconnect(s.id),
    onSuccess: () => toast.success('TV disconnected'),
    onError: (err) => toast.error(err.message),
    onSettled: () => {
      setRemoving(null);
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  return (
    <>
      <RecordDialog<TvConnectInput>
        schema={tvConnectSchema}
        defaults={{ code: '', name: '' }}
        title="Show on TV"
        description="The TV shows today's figures and keeps them up to date. It shows no prices and cannot change anything."
        submitLabel="Connect TV"
        onClose={onClose}
        onSave={async (input) => {
          await liveService.connect(input);
          toast.success(`${input.name} connected`);
        }}
      >
        {(form) => (
          <div className="space-y-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>
                On the TV, open the browser and go to{' '}
                <span className="break-all font-semibold">{window.location.host}/tv</span>
              </li>
              <li>The TV shows a code of 6 digits. Type it here.</li>
            </ol>
            <FieldGrid
              form={form}
              fields={[
                { name: 'code', label: 'Code on the TV', required: true, wide: true, placeholder: '123 456' },
                { name: 'name', label: 'Name', required: true, wide: true, placeholder: 'Office TV' },
              ]}
            />
            {screens.isError ? (
              <p className="text-sm text-destructive">{screens.error.message}</p>
            ) : screens.data?.length ? (
              <div>
                <h3 className="text-xs font-semibold text-muted-foreground">Connected TVs</h3>
                <ul className="mt-1 divide-y divide-border rounded-md border border-border">
                  {screens.data.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{s.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {s.lastSeenAt ? `Seen ${formatRelative(s.lastSeenAt)}` : 'Not seen yet'}
                          {s.connectedBy ? ` · connected by ${s.connectedBy}` : ''}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Disconnect ${s.name}`}
                        onClick={() => setRemoving(s)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </RecordDialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Disconnect ${removing?.name ?? 'this TV'}?`}
        description="It stops showing the dashboard at once. To use it again, connect it with a new code."
        confirmLabel="Disconnect TV"
        tone="destructive"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}
