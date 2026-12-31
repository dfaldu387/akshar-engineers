import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { SalesOrderLine } from '@akshar/shared';
import { Input } from '../../components/ui/input';
import { salesService } from '../../services/erp.service';

/** The remark of one item, typed on the order page. Saved with Enter or on leaving the box; Escape undoes. */
export function RemarkBox({ orderId, line }: { orderId: string; line: SalesOrderLine }) {
  const queryClient = useQueryClient();
  const saved = line.remark ?? '';
  const [text, setText] = useState(saved);
  /** What the server has or is being sent, so that Enter and then leaving the box save once. */
  const sent = useRef(saved);
  useEffect(() => {
    setText(saved);
    sent.current = saved;
  }, [saved]);
  const save = useMutation({
    mutationFn: (remark: string) => salesService.setRemark(orderId, line.id, remark),
    onSuccess: ({ data }) => {
      queryClient.setQueryData(['sales-orders', orderId], data);
      toast.success('Remark saved');
    },
    onError: (err: Error) => {
      sent.current = saved;
      toast.error(err.message);
    },
  });
  const commit = () => {
    const remark = text.trim();
    if (remark === sent.current) return;
    sent.current = remark;
    save.mutate(remark);
  };
  return (
    <Input
      className="w-32"
      maxLength={500}
      placeholder="Add a remark"
      aria-label={`Remark for ${line.partName}`}
      title={text}
      value={text}
      readOnly={save.isPending}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setText(saved);
      }}
    />
  );
}
