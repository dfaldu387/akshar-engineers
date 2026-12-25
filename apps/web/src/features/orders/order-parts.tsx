import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, Lock, LockOpen, Pencil, Printer } from 'lucide-react';
import { toast } from 'sonner';
import type { OrderStatus, PermissionKey } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { PermissionGuard } from '../../components/common/permission-guard';
import { Badge, type BadgeProps } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { orderService, type OrderAction, type OrderPath } from '../../services/erp.service';

const TONES: Record<OrderStatus, BadgeProps['tone']> = {
  open: 'primary',
  partial: 'warning',
  completed: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
};
export function statusLabel(status: OrderStatus, path: OrderPath): string {
  const [part, all] = path === 'sales-orders' ? ['Part dispatched', 'Dispatched'] : ['Part received', 'Received'];
  return { open: 'Open', partial: part!, completed: all!, closed: 'Closed', cancelled: 'Cancelled' }[status];
}
export function OrderStatusBadge({ status, path }: { status: OrderStatus; path: OrderPath }) {
  return <Badge tone={TONES[status]}>{statusLabel(status, path)}</Badge>;
}

/** Label and value pairs in the card style of the work order page. */
export function InfoGrid({ items }: { items: Array<[label: string, value: ReactNode]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 md:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="whitespace-pre-line break-words text-sm font-medium">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-center justify-between border-b border-border py-2">
        <CardTitle>{title}</CardTitle>
        {actions}
      </CardHeader>
      {children}
    </Card>
  );
}

const DONE = { cancel: 'cancelled', close: 'closed', reopen: 'reopened' };

/** Title bar of an order with the actions its status allows. */
export function OrderHeader({
  path,
  id,
  number,
  subtitle,
  status,
  onEdit,
  children,
}: {
  path: OrderPath;
  id: string;
  number: string;
  subtitle: string;
  status: OrderStatus;
  onEdit: () => void;
  children?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<OrderAction | null>(null);
  const module = path === 'sales-orders' ? 'sales' : 'purchase';
  const goods = module === 'sales' ? 'dispatched' : 'received';
  const change = useMutation({
    mutationFn: (action: OrderAction) => orderService.setState(path, id, action),
    onSuccess: (_res, action) => {
      toast.success(`${number} ${DONE[action]}`);
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setConfirm(null),
  });
  const pending = status === 'open' || status === 'partial';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          {number} <OrderStatusBadge status={status} path={path} />
        </h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {status === 'open' ? (
        <PermissionGuard allOf={[`${module}.delete` as PermissionKey]}>
          <Button variant="outline" onClick={() => setConfirm('cancel')}>
            <Ban aria-hidden="true" /> Cancel order
          </Button>
        </PermissionGuard>
      ) : null}
      <PermissionGuard allOf={[`${module}.edit` as PermissionKey]}>
        {pending ? (
          <Button variant="outline" onClick={() => setConfirm('close')}>
            <Lock aria-hidden="true" /> Close
          </Button>
        ) : null}
        {status === 'closed' ? (
          <Button variant="outline" onClick={() => change.mutate('reopen')} loading={change.isPending}>
            <LockOpen aria-hidden="true" /> Reopen
          </Button>
        ) : null}
        {status !== 'cancelled' && status !== 'closed' ? (
          <Button variant="outline" onClick={onEdit}>
            <Pencil aria-hidden="true" /> Edit
          </Button>
        ) : null}
      </PermissionGuard>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer aria-hidden="true" /> Print
      </Button>
      {children}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === 'cancel' ? `Cancel ${number}?` : `Close ${number}?`}
        description={
          confirm === 'cancel'
            ? 'The order stays on record but can no longer be used. This cannot be undone.'
            : `Use this when nothing more will be ${goods}. The balance stops showing as pending. You can reopen the order later.`
        }
        confirmLabel={confirm === 'cancel' ? 'Cancel this order' : 'Close order'}
        tone={confirm === 'cancel' ? 'destructive' : 'default'}
        loading={change.isPending}
        onConfirm={() => confirm && change.mutate(confirm)}
      />
    </div>
  );
}
