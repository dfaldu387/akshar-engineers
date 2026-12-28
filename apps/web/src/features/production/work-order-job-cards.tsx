import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { WorkOrderDetail } from '@akshar/shared';
import { DataTable } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { usePermission } from '../../hooks/use-auth';
import { productionService } from '../../services/erp.service';
import { Section } from '../orders/order-parts';
import { JobCardForm } from './job-card-form';
import { JOB_CARD_COLUMNS } from './job-card-parts';

/** The job cards of one work order, on its own page. */
export function WorkOrderJobCards({ wo, canIssue }: { wo: WorkOrderDetail; canIssue: boolean }) {
  const navigate = useNavigate();
  const canView = usePermission('production.view');
  const [creating, setCreating] = useState(false);
  const params = { page: 1, pageSize: 100, workOrderId: wo.id };
  const cards = useQuery({
    queryKey: ['production', 'job-cards', params],
    queryFn: () => productionService.jobCards(params),
    enabled: canView,
  });
  if (!canView) return null;
  return (
    <Section
      title="Job cards"
      actions={
        canIssue ? (
          <PermissionGuard allOf={['production.edit']}>
            <Button variant="ghost" size="sm" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> New job card
            </Button>
          </PermissionGuard>
        ) : null
      }
    >
      {cards.isError ? (
        <ErrorState message={cards.error.message} onRetry={() => cards.refetch()} />
      ) : (
        <DataTable
          caption={`Job cards of ${wo.woNo}`}
          columns={JOB_CARD_COLUMNS.filter((c) => c.key !== 'job')}
          rows={cards.data?.data ?? []}
          rowKey={(c) => c.id}
          isLoading={cards.isPending}
          onRowClick={(c) => navigate(`/job-cards/${c.id}`)}
          emptyState={<EmptyState title="No job cards issued yet" />}
        />
      )}
      {creating ? <JobCardForm woNo={wo.woNo} onClose={() => setCreating(false)} /> : null}
    </Section>
  );
}
