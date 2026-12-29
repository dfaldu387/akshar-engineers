import type { Machine, WorkOrderChoice } from '@akshar/shared';
import type { FieldDef } from '../../components/common/record-dialog';

export const PROCESS_LABELS = { cutting: 'Cutting', turning: 'Turning', milling: 'Milling', slotting: 'Slotting' };

/** Drop-down of machines. `onAdd` puts "Add machine" at its end, for people who may add one. */
export function machineField(machines: Machine[], onAdd?: () => void): FieldDef {
  return {
    name: 'machineId',
    label: 'Machine',
    type: 'select',
    required: true,
    placeholder: 'Choose',
    options: machines.map((m) => ({ value: m.id, label: `${m.code} · ${PROCESS_LABELS[m.process]}` })),
    addNew: onAdd && { label: '+ Add machine', onPick: onAdd },
  };
}

/**
 * Drop-down of work orders. `current` is the one already on the record: it stays selectable even when it is not
 * offered any more, so that an old entry can be corrected.
 */
export function workOrderField(
  jobs: WorkOrderChoice[] | undefined,
  current = '',
  none = 'No open work order',
): FieldDef {
  const options = (jobs ?? []).map((w) => ({
    value: w.woNo,
    label: `${w.woNo} · ${w.partName} · ${w.metal}${w.isOpen ? '' : ' (finished)'}`,
  }));
  if (current && !options.some((o) => o.value === current)) options.unshift({ value: current, label: current });
  return {
    name: 'woNo',
    label: 'Work order',
    type: 'select',
    required: true,
    wide: true,
    placeholder: !jobs ? 'Loading…' : options.length ? 'Choose a work order' : none,
    options,
  };
}
