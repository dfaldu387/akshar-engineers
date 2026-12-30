import { useContext } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, MessagesSquare } from 'lucide-react';
import { CHAT_RECORD_PERMISSIONS, type ChatOrderType } from '@akshar/shared';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../hooks/use-auth';
import { chatService } from '../../services/chat.service';
import { ChatActionsProvider } from './chat-actions';
import { ChatContext, useChat } from './chat-context';
import { Conversation } from './conversation';

interface Props {
  type: ChatOrderType;
  id: string;
}

/** The button on an order that opens its channel beside the page. Not there for people without the chat. */
export function OrderChat(props: Props) {
  const { can } = useAuth();
  const hasChat = useContext(ChatContext) !== null;
  return hasChat && can('chat.view') && can(CHAT_RECORD_PERMISSIONS[props.type]) ? <ChatButton {...props} /> : null;
}

function ChatButton({ type, id }: Props) {
  const [params, setParams] = useSearchParams();
  const open = params.get('chat') === '1';
  // Under "list" it is loaded again whenever something happens in the reader's conversations.
  const status = useQuery({
    queryKey: ['chat', 'list', 'order', type, id],
    queryFn: () => chatService.order(type, id),
    refetchInterval: 60_000,
  });
  const toggle = (on: boolean) =>
    setParams(
      (p) => {
        for (const name of ['chat', 'thread', 'info', 'm']) p.delete(name);
        if (on) p.set('chat', '1');
        return p;
      },
      { replace: true },
    );
  const { messages = 0, unread = 0 } = status.data ?? {};
  return (
    <>
      <Button
        variant={open ? 'secondary' : 'outline'}
        aria-expanded={open}
        aria-label={`Chat, ${messages} ${messages === 1 ? 'message' : 'messages'}${unread ? `, ${unread} unread` : ''}`}
        onClick={() => toggle(!open)}
      >
        <MessagesSquare aria-hidden="true" /> Chat
        {unread > 0 ? (
          <span className="rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground">
            {unread}
          </span>
        ) : messages > 0 ? (
          <span className="text-xs text-muted-foreground">{messages}</span>
        ) : null}
      </Button>
      {open ? <ChatDrawer type={type} id={id} onClose={() => toggle(false)} /> : null}
    </>
  );
}

/** Stays open while the page is used. On a wide screen the page makes room for it (see index.css). */
function ChatDrawer({ type, id, onClose }: Props & { onClose: () => void }) {
  const chat = useChat();
  // Makes the channel for an order that has none yet; asking again gives the same one.
  const channel = useQuery({
    queryKey: ['chat', 'order-channel', type, id],
    queryFn: () => chatService.openOrder(type, id),
    staleTime: Infinity,
  });
  const error = channel.error ?? chat.error;
  return (
    <aside
      aria-label="Order chat"
      className="order-chat fixed bottom-0 right-0 top-[calc(var(--notice-height)+3.5rem)] z-20 flex w-full flex-col border-l border-border bg-card text-sm shadow-overlay sm:w-[26rem] print:hidden"
    >
      {error ? (
        <>
          <ErrorState message={error.message} onRetry={() => (channel.error ? void channel.refetch() : chat.retry())} />
          <Button variant="link" onClick={onClose}>
            Close
          </Button>
        </>
      ) : !channel.data || !chat.home ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <ChatActionsProvider>
          <div className="flex min-h-0 flex-1 [&>aside]:w-full [&>aside]:border-l-0">
            <Conversation channelId={channel.data.channelId} onClose={onClose} />
          </div>
          <Link
            to={`/chat/${channel.data.channelId}`}
            className="flex shrink-0 items-center justify-center gap-1.5 border-t border-border py-1.5 text-xs font-medium text-muted-foreground hover:text-primary"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" /> Open in Team Chat
          </Link>
        </ChatActionsProvider>
      )}
    </aside>
  );
}
