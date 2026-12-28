import { useEffect, useState, type ComponentType } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { ChatActionsProvider } from './chat-actions';
import { useChat } from './chat-context';
import { QuickSwitcher } from './chat-dialogs';
import { ChatSidebar } from './chat-sidebar';
import { ActivityView, ChannelsView, LaterView, ScheduledView, SearchView, ThreadsView } from './chat-views';
import { Conversation } from './conversation';

const VIEWS: Record<string, ComponentType> = {
  threads: ThreadsView,
  activity: ActivityView,
  later: LaterView,
  scheduled: ScheduledView,
  channels: ChannelsView,
  search: SearchView,
};
const LAST_KEY = 'akshar.chat.last';
const UUID = /^[0-9a-f-]{36}$/;

export function ChatPage() {
  const chat = useChat();
  const navigate = useNavigate();
  const { view } = useParams();
  const [jumping, setJumping] = useState(false);
  const general = chat.home?.conversations.find((c) => c.isGeneral)?.id;
  const known = view !== undefined && chat.conversation(view) !== undefined;

  useEffect(() => {
    if (view && known) window.sessionStorage.setItem(LAST_KEY, view);
  }, [view, known]);

  // On a phone the list comes first; on a wider screen there is room for a conversation beside it.
  useEffect(() => {
    if (view || !general || !window.matchMedia?.('(min-width: 768px)').matches) return;
    const last = window.sessionStorage.getItem(LAST_KEY);
    const shown = last && chat.conversation(last) && !chat.conversation(last)!.hidden;
    navigate(`/chat/${shown ? last : general}`, { replace: true });
  }, [view, general, chat, navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setJumping(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (chat.error) return <ErrorState message={chat.error.message} onRetry={chat.retry} />;
  if (!chat.home) return <LoadingSkeleton rows={8} />;
  const View = view ? VIEWS[view] : undefined;
  if (view && !View && !UUID.test(view)) return <Navigate to="/chat" replace />;
  return (
    <ChatActionsProvider>
      <div className="flex h-full bg-card">
        <ChatSidebar className={view ? 'hidden w-60 md:flex' : 'w-full md:flex md:w-60'} />
        {View ? <View /> : view ? <Conversation key={view} channelId={view} /> : null}
      </div>
      {jumping ? <QuickSwitcher onClose={() => setJumping(false)} /> : null}
    </ChatActionsProvider>
  );
}
