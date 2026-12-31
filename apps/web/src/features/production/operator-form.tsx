import { operatorSchema, type OperatorInput } from '@akshar/shared';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';

/** Asks for the name of an operator who is not in the drop-down yet. */
export function OperatorForm({ onSaved, onClose }: { onSaved: (name: string) => void; onClose: () => void }) {
  return (
    <RecordDialog<OperatorInput>
      schema={operatorSchema}
      defaults={{ name: '' }}
      title="New operator"
      description="The name stays in the list once this entry is saved."
      submitLabel="Add operator"
      size="sm"
      onClose={onClose}
      onSave={async ({ name }) => onSaved(name)}
    >
      {(form) => (
        <FieldGrid form={form} fields={[{ name: 'name', label: 'Operator name', required: true, wide: true }]} />
      )}
    </RecordDialog>
  );
}
