import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { ChatMessage } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { chatService } from '../../services/chat.service';
import { useChat } from './chat-context';
import { ForwardDialog, ProfileCard, RemindDialog } from './chat-dialogs';

interface ChatActions {
  showProfile: (userId: string) => void;
  openDirect: (userIds: string[]) => Promise<void>;
  forward: (message: ChatMessage) => void;
  remind: (message: ChatMessage) => void;
  askDelete: (message: ChatMessage) => void;
}
const ActionsContext = createContext<ChatActions | null>(null);

export function useChatActions(): ChatActions {
  const value = useContext(ActionsContext);
  if (!value) throw new Error('useChatActions must be used within ChatActionsProvider');
  return value;
}

/** Runs a chat request and shows why it failed. Resolves to false then. */
export async function attempt(request: Promise<unknown>, done?: string): Promise<boolean> {
  try {
    await request;
    if (done) toast.success(done);
    return true;
  } catch (err) {
    toast.error((err as Error).message);
    return false;
  }
}

/** Dialogs any message can open. One of each serves the whole page. */
export function ChatActionsProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { receive } = useChat();
  const [profile, setProfile] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [reminding, setReminding] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [busy, setBusy] = useState(false);

  const openDirect = useCallback(
    async (userIds: string[]) => {
      try {
        const c = await chatService.openDirect(userIds);
        navigate(`/chat/${c.id}`);
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [navigate],
  );
  const value = useMemo<ChatActions>(
    () => ({
      showProfile: setProfile,
      openDirect,
      forward: setForwarding,
      remind: setReminding,
      askDelete: setDeleting,
    }),
    [openDirect],
  );
  return (
    <ActionsContext.Provider value={value}>
      {children}
      {profile ? <ProfileCard userId={profile} onClose={() => setProfile(null)} /> : null}
      {forwarding ? <ForwardDialog message={forwarding} onClose={() => setForwarding(null)} /> : null}
      {reminding ? <RemindDialog message={reminding} onClose={() => setReminding(null)} /> : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this message?"
        description="The text and its files are erased for everyone. This cannot be undone."
        confirmLabel="Delete message"
        tone="destructive"
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          const gone = { body: '', files: [], reactions: [], pinnedBy: null, deletedAt: new Date().toISOString() };
          if (await attempt(chatService.remove(deleting!.id))) {
            receive({ ...deleting!, ...gone });
            setDeleting(null);
          }
          setBusy(false);
        }}
      />
    </ActionsContext.Provider>
  );
}
