import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { STAGE_TYPE_LABELS, stageLimitsSchema, type PlanningStageSummary, type StageLimitsInput } from '@akshar/shared';
import { FormDialog } from '../../components/common/form-dialog';
import { FormField } from '../../components/common/form-field';
import { Input } from '../../components/ui/input';
import { PLANNING_KEY, planningService } from '../../services/planning.service';

export function StageLimitsDialog({ stages, onClose }: { stages: PlanningStageSummary[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() =>
    stages.map((s) => ({ stageType: s.type, allowedDays: String(s.allowedDays) })),
  );
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: StageLimitsInput) => planningService.setLimits(input),
    onSuccess: () => {
      toast.success('Stage limits saved');
      void queryClient.invalidateQueries({ queryKey: PLANNING_KEY });
      onClose();
    },
    onError: (err: Error) => setError(err.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = stageLimitsSchema.safeParse({ limits: values });
    if (!parsed.success) return setError('Enter whole days between 0 and 365 for every stage.');
    save.mutate(parsed.data);
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Stage limits"
      description="A job is marked stuck when it has been in a stage for more days than this. Waiting to start counts."
      submitLabel="Save limits"
      isSubmitting={save.isPending}
      onSubmit={submit}
      formError={error}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {values.map((v, i) => (
          <FormField key={v.stageType} label={`${STAGE_TYPE_LABELS[v.stageType]} (days)`}>
            <Input
              type="number"
              min={0}
              max={365}
              value={v.allowedDays}
              onChange={(e) => setValues(values.map((x, n) => (n === i ? { ...x, allowedDays: e.target.value } : x)))}
            />
          </FormField>
        ))}
      </div>
    </FormDialog>
  );
}
