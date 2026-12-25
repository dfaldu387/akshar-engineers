import { toast } from 'sonner';
import { externalInvoiceSchema, type ExternalInvoiceInput } from '@akshar/shared';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { invoiceService } from '../../services/erp.service';

/** Notes the number of an invoice made outside this system, so the dispatch is not billed again. */
export function ExternalInvoiceDialog({
  dispatchId,
  invoiceNo,
  what,
  onClose,
}: {
  dispatchId: string;
  invoiceNo: string | null;
  what: string;
  onClose: () => void;
}) {
  return (
    <RecordDialog<ExternalInvoiceInput>
      schema={externalInvoiceSchema}
      defaults={{ invoiceNo }}
      title="Invoiced elsewhere"
      description={`${what}. For goods already billed outside this system.`}
      submitLabel="Save"
      size="sm"
      onClose={onClose}
      onSave={async (input) => {
        await invoiceService.setExternal(dispatchId, input);
        toast.success(input.invoiceNo ? 'Marked as invoiced' : 'Back on the list to be invoiced');
      }}
    >
      {(form) => (
        <FieldGrid
          form={form}
          fields={[
            {
              name: 'invoiceNo',
              label: 'Invoice No.',
              type: 'text',
              wide: true,
              hint: invoiceNo ? 'Clear it to invoice this dispatch here.' : undefined,
            },
          ]}
        />
      )}
    </RecordDialog>
  );
}
