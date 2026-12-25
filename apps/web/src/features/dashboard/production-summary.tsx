import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { ErrorState } from '../../components/common/state-views';
import { Card } from '../../components/ui/card';
import { PLANNING_KEY, planningService } from '../../services/planning.service';
import { BoardKpis, JobsTable } from '../planning/planning-parts';

/** The production position at a glance, with the worst jobs named. */
export function ProductionSummary() {
  const board = useQuery({
    queryKey: [...PLANNING_KEY, 'board'],
    queryFn: async () => (await planningService.board()).data,
    refetchInterval: 60_000,
  });
  if (board.isError) return <ErrorState message={board.error.message} onRetry={() => board.refetch()} />;
  const attention = (board.data?.jobs ?? []).filter((j) => j.state === 'stuck' || j.state === 'on_hold').slice(0, 5);
  return (
    <section aria-labelledby="production-heading" className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 id="production-heading" className="text-base font-semibold text-foreground">
          Production
        </h2>
        <Link
          to="/planning"
          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          Open planning board <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
      <BoardKpis summary={board.data?.summary} />
      {board.isPending || attention.length > 0 ? (
        <Card className="overflow-hidden">
          <JobsTable jobs={attention} isLoading={board.isPending} caption="Jobs needing attention" />
        </Card>
      ) : null}
    </section>
  );
}
