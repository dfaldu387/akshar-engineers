import { Outlet, useLocation } from 'react-router-dom';
import { ChatProvider } from '../../features/chat/chat-provider';
import { HuddleProvider } from '../../features/chat/huddle-provider';
import { HuddleBar } from '../../features/chat/huddle-view';
import { useAuth } from '../../hooks/use-auth';
import { cn } from '../../lib/utils';
import { AppSidebar, MobileSidebar } from './app-sidebar';
import { SubscriptionEnded, SubscriptionNotice, useSubscriptionEnded } from './subscription-notice';
import { Breadcrumbs, TopNavbar } from './top-navbar';

/** The authenticated shell: sidebar, navbar, breadcrumbs for small screens, and the routed page. */
export function AppLayout() {
  const { pathname } = useLocation();
  const { can } = useAuth();
  const ended = useSubscriptionEnded(pathname);
  // The chat fills the window and scrolls inside, like a desktop program. Every other page scrolls as a whole.
  const fillsWindow = pathname.startsWith('/chat') && !ended && can('chat.view');
  const hasChat = can('chat.view') && !ended;
  const shell = (
    <div
      className={cn(
        'flex bg-background',
        fillsWindow ? 'h-[calc(100dvh-var(--notice-height))]' : 'min-h-[calc(100dvh-var(--notice-height))]',
      )}
    >
      <AppSidebar />
      <MobileSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopNavbar />
        <SubscriptionNotice />
        {hasChat ? <HuddleBar /> : null}
        {fillsWindow ? null : (
          <div className="border-b border-border bg-card px-4 py-2 md:hidden">
            <Breadcrumbs />
          </div>
        )}
        <main
          id="main"
          className={cn('w-full flex-1', fillsWindow ? 'min-h-0' : 'mx-auto max-w-[1680px] px-4 py-4 lg:px-5')}
          tabIndex={-1}
        >
          {ended ? <SubscriptionEnded /> : <Outlet />}
        </main>
      </div>
    </div>
  );
  if (!hasChat) return shell;
  return (
    <ChatProvider>
      <HuddleProvider>{shell}</HuddleProvider>
    </ChatProvider>
  );
}
