import { toast } from 'sonner';
import { MACHINE_PROCESSES, machineSchema, type Machine, type MachineInput, type MachineProcess } from '@akshar/shared';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { productionService } from '../../services/erp.service';
import { PROCESS_LABELS } from './production-fields';

/** Adds a machine, or changes one. */
export function MachineForm({
  machine = null,
  process = 'turning',
  onSaved,
  onClose,
}: {
  machine?: Machine | null;
  /** Offered first for a new machine. */
  process?: MachineProcess;
  onSaved?: (machine: Machine) => void;
  onClose: () => void;
}) {
  return (
    <RecordDialog<MachineInput>
      schema={machineSchema}
      defaults={machine ?? { code: '', process, isActive: true }}
      title={machine ? `Edit ${machine.code}` : 'New machine'}
      submitLabel="Save machine"
      size="sm"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await productionService.saveMachine(machine?.id ?? null, input);
        onSaved?.(data);
        toast.success(`${input.code} saved`);
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid
            form={form}
            fields={[
              { name: 'code', label: 'Machine No.', required: true, wide: true },
              {
                name: 'process',
                label: 'Process',
                type: 'select',
                required: true,
                wide: true,
                options: MACHINE_PROCESSES.map((p) => ({ value: p, label: PROCESS_LABELS[p] })),
              },
            ]}
          />
          <label className="flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" {...form.register('isActive')} /> In use
          </label>
        </div>
      )}
    </RecordDialog>
  );
}
