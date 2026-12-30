import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, X } from 'lucide-react';
import type { ChatConversationDetail } from '@akshar/shared';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { chatService } from '../../services/chat.service';
import { attempt } from './chat-actions';
import { canWriteIn, conversationTitle, useChat } from './chat-context';
import { PanelHeader } from './chat-parts';
import { Composer } from './composer';
import { isGrouped, OUTSIDE_MS, warnOutsiders } from './conversation';
import { MessageItem } from './message-item';
import { TypingLine } from './typing-line';

export function ThreadPanel({
  rootId,
  detail,
  onClose,
}: {
  rootId: string;
  detail: ChatConversationDetail;
  onClose: () => void;
}) {
  const chat = useChat();
  const queryClient = useQueryClient();
  const key = ['chat', 'thread', rootId];
  const thread = useQuery({
    queryKey: key,
    queryFn: () => chatService.thread(rootId),
    staleTime: 0,
    refetchInterval: detail.isMember ? false : OUTSIDE_MS,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [broadcast, setBroadcast] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const canWrite = canWriteIn(detail);
  const last = thread.data?.replies.at(-1);
  const lastSeq = last?.seq ?? 0;
  const lastId = last?.id;

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastId]);

  const reported = useRef(0);
  const following = thread.data?.following ?? false;
  const readSeq = thread.data?.lastReadSeq ?? 0;
  useEffect(() => {
    const read = () => {
      if (!following || lastSeq <= Math.max(readSeq, reported.current)) return;
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      reported.current = lastSeq;
      chatService.readThread(rootId, lastSeq).catch(() => undefined);
    };
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [following, lastSeq, readSeq, rootId]);

  const reload = () => queryClient.invalidateQueries({ queryKey: key });
  const editLast = () => {
    const own = thread.data?.replies.findLast((m) => m.authorId === chat.meId);
    if (own) setEditing(own.id);
  };
  return (
    <aside aria-label="Thread" className="flex w-full shrink-0 flex-col border-l border-border bg-card lg:w-[24rem]">
      <PanelHeader
        actions={
          <>
            {canWrite && thread.data ? (
              <Button
                variant="ghost"
                size="sm"
                title={following ? 'Stop notifications for new replies' : 'Be notified of new replies'}
                onClick={async () => {
                  if (await attempt(chatService.followThread(rootId, !following))) void reload();
                }}
              >
                {following ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
                {following ? 'Unfollow' : 'Follow'}
              </Button>
            ) : null}
            <Button variant="ghost" size="icon" aria-label="Close thread" onClick={onClose}>
              <X aria-hidden="true" />
            </Button>
          </>
        }
      >
        <h2 className="font-sans text-base font-semibold">Thread</h2>
        <span className="truncate text-xs text-muted-foreground">
          {detail.name ? `#${detail.name}` : conversationTitle(chat, detail)}
        </span>
      </PanelHeader>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto pb-2 pt-1">
        {thread.isPending ? <LoadingSkeleton rows={4} /> : null}
        {thread.isError ? <ErrorState message={thread.error.message} onRetry={reload} /> : null}
        {thread.data ? (
          <>
            {[thread.data.root, ...thread.data.replies].map((m, i, all) => (
              <div key={m.id}>
                <MessageItem
                  message={m}
                  inThread
                  grouped={i > 1 && isGrouped({ ...m, parentId: null }, all[i - 1])}
                  canWrite={canWrite}
                  memberIds={detail.memberIds}
                  editing={editing === m.id}
                  onEdit={setEditing}
                />
                {i === 0 ? (
                  <div className="my-1.5 flex items-center gap-2 px-4 text-xs text-muted-foreground">
                    {all.length - 1} {all.length === 2 ? 'reply' : 'replies'}
                    <span className="h-px flex-1 bg-border" />
                  </div>
                ) : null}
              </div>
            ))}
          </>
        ) : null}
      </div>
      {canWrite && thread.data ? (
        <div className="shrink-0 px-3 pb-1">
          <Composer
            channelId={detail.id}
            parentId={rootId}
            label="Reply in thread"
            placeholder="Reply…"
            memberIds={detail.memberIds}
            onEditLast={editLast}
            onSend={async (message) => {
              const sent = await chatService.send(detail.id, { ...message, parentId: rootId, broadcast });
              if (message.sendAt) return;
              chat.receive(sent);
              warnOutsiders(chat, sent.body, [...detail.memberIds, ...sent.mentions]);
              setBroadcast(false);
              if (!following) void reload();
            }}
            extra={
              <label className="flex w-fit items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="size-3.5 accent-primary"
                  checked={broadcast}
                  onChange={(e) => setBroadcast(e.target.checked)}
                />
                {detail.name ? `Also send to #${detail.name}` : 'Also send as a direct message'}
              </label>
            }
          />
          <TypingLine place={rootId} />
        </div>
      ) : null}
    </aside>
  );
}
