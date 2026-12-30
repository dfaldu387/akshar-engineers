import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import type { DayEndSettings } from '@akshar/shared';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { useAuth } from '../../hooks/use-auth';
import { formatDay } from '../../lib/format';
import { settingsService } from '../../services/settings.service';

const KEY = ['settings', 'day-end'];

export function DayEndCard() {
  const query = useQuery({ queryKey: KEY, queryFn: settingsService.dayEnd });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Day-end report</CardTitle>
        <CardDescription>
          Production, dispatches, new orders and stuck jobs of the day, sent to the #day-end channel in Team Chat.
          Everyone who may see the reports gets it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <LoadingSkeleton rows={2} />
        ) : query.isError ? (
          <ErrorState message={query.error.message} onRetry={() => query.refetch()} />
        ) : (
          <Form key={`${query.data.isEnabled}${query.data.sendAt}`} saved={query.data} />
        )}
      </CardContent>
    </Card>
  );
}

function Form({ saved }: { saved: DayEndSettings }) {
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const canEdit = can('settings.edit');
  const [isEnabled, setEnabled] = useState(saved.isEnabled);
  const [sendAt, setSendAt] = useState(saved.sendAt);
  const save = useMutation({
    mutationFn: () => settingsService.saveDayEnd({ isEnabled, sendAt }),
    onSuccess: (now) => {
      queryClient.setQueryData(KEY, now);
      toast.success('Day-end report saved');
    },
    onError: (err) => toast.error(err.message),
  });
  const send = useMutation({
    mutationFn: settingsService.sendDayEnd,
    onSuccess: () => toast.success('Report sent to #day-end'),
    onError: (err) => toast.error(err.message),
  });
  const changed = isEnabled !== saved.isEnabled || sendAt !== saved.sendAt;
  return (
    <form
      className="space-y-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 font-medium">
          <Switch checked={isEnabled} disabled={!canEdit} onChange={(e) => setEnabled(e.target.checked)} />
          Send every day
        </label>
        <div className="flex items-center gap-2">
          <Label htmlFor="day-end-time">at</Label>
          <Input
            id="day-end-time"
            type="time"
            required
            className="w-32"
            disabled={!canEdit || !isEnabled}
            value={sendAt}
            onChange={(e) => setSendAt(e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Indian time. {saved.lastSentOn ? `Last sent on ${formatDay(saved.lastSentOn)}.` : 'Not sent yet.'}
      </p>
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!changed || !sendAt} loading={save.isPending}>
            Save
          </Button>
          {can('reports.view') ? (
            <Button type="button" variant="outline" loading={send.isPending} onClick={() => send.mutate()}>
              <Send aria-hidden="true" /> Send today&apos;s report now
            </Button>
          ) : null}
          {send.data && can('chat.view') ? (
            <Button asChild variant="link">
              <Link to={`/chat/${send.data.channelId}`}>Open #day-end</Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
