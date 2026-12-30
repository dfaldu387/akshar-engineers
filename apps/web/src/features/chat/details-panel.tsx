import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { UserPlus, X } from 'lucide-react';
import type { ChatConversationDetail, ChatNotifyLevel, ChatRecordType } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Select } from '../../components/ui/input';
import { useAuth } from '../../hooks/use-auth';
import { formatDate } from '../../lib/format';
import { cn } from '../../lib/utils';
import { chatService } from '../../services/chat.service';
import { attempt, useChatActions } from './chat-actions';
import { conversationTitle, useChat } from './chat-context';
import { AddPeopleDialog, EditChannelDialog } from './chat-dialogs';
import { PanelHeader, Person } from './chat-parts';
import { MessageCard } from './message-item';

const TABS = { about: 'About', members: 'Members', pins: 'Pinned', files: 'Files' } as const;
const NOTIFY: Record<ChatNotifyLevel, string> = {
  all: 'Every new message',
  mentions: 'Only when I am mentioned',
  none: 'Nothing (muted)',
};

const WHO_READS: Record<ChatRecordType, string> = {
  sales_order: 'Everyone who may see sales orders',
  work_order: 'Everyone who may see work orders',
  day_end: 'Everyone who may see the reports',
};

type Asking = { title: string; text: string; label: string; act: () => Promise<unknown>; leaves?: boolean };

export function DetailsPanel({
  detail,
  tab,
  onTab,
}: {
  detail: ChatConversationDetail;
  tab: string;
  onTab: (tab: string | null) => void;
}) {
  const chat = useChat();
  const current = tab in TABS ? (tab as keyof typeof TABS) : 'about';
  return (
    <aside
      aria-label="Conversation details"
      className="flex w-full shrink-0 flex-col border-l border-border bg-card lg:w-[24rem]"
    >
      <PanelHeader
        actions={
          <Button variant="ghost" size="icon" aria-label="Close details" onClick={() => onTab(null)}>
            <X aria-hidden="true" />
          </Button>
        }
      >
        <h2 className="truncate font-sans text-base font-semibold">
          {detail.name ? `#${detail.name}` : conversationTitle(chat, detail)}
        </h2>
      </PanelHeader>
      <div role="tablist" aria-label="Details" className="flex gap-1 border-b border-border px-2">
        {Object.entries(TABS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === current}
            onClick={() => onTab(id)}
            className={cn(
              '-mb-px border-b-2 px-2.5 py-2 text-sm font-medium',
              id === current
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TABS[current]} className="min-h-0 flex-1 overflow-y-auto">
        {current === 'about' ? <About detail={detail} /> : null}
        {current === 'members' ? <Members detail={detail} /> : null}
        {current === 'pins' ? <Cards kind="pins" id={detail.id} empty="Nothing is pinned here yet" /> : null}
        {current === 'files' ? <Cards kind="files" id={detail.id} empty="No files have been shared here yet" /> : null}
      </div>
    </aside>
  );
}

function Cards({ kind, id, empty }: { kind: 'pins' | 'files'; id: string; empty: string }) {
  const list = useQuery({ queryKey: ['chat', 'list', kind, id], queryFn: () => chatService[kind](id), staleTime: 0 });
  if (list.isPending) return <LoadingSkeleton rows={3} />;
  if (list.isError) return <ErrorState message={list.error.message} onRetry={() => list.refetch()} />;
  if (list.data.length === 0) return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{empty}</p>;
  return list.data.map((m) => <MessageCard key={m.id} message={m} />);
}

function useManages(detail: ChatConversationDetail): boolean {
  const chat = useChat();
  const { can } = useAuth();
  // The system names the channels it keeps, and everyone who may see the order stays in them.
  if (detail.isGeneral || detail.record) return false;
  return detail.kind === 'channel' && (detail.createdBy === chat.meId || can('chat.edit'));
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words">{children}</dd>
    </div>
  );
}

function About({ detail }: { detail: ChatConversationDetail }) {
  const chat = useChat();
  const navigate = useNavigate();
  const manages = useManages(detail);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const conversation = chat.conversation(detail.id);
  const isChannel = detail.kind === 'channel';
  return (
    <div className="space-y-5 p-4 text-sm">
      {isChannel ? (
        <dl className="space-y-3">
          <Row label="Topic">{detail.topic ?? 'No topic'}</Row>
          <Row label="Description">{detail.description ?? 'No description'}</Row>
          <Row label="Who can read it">
            {detail.isPrivate
              ? 'Only its members, whatever the role of others'
              : detail.record
                ? WHO_READS[detail.record.type]
                : 'Everyone who uses the chat'}
          </Row>
          <Row label="Created">
            {formatDate(detail.createdAt)}
            {detail.createdBy ? ` by ${chat.nameOf(detail.createdBy)}` : ''}
          </Row>
        </dl>
      ) : null}
      {detail.isMember && isChannel && !detail.isArchived ? (
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          {manages ? 'Edit details' : 'Edit topic and description'}
        </Button>
      ) : null}
      {conversation ? (
        <div className="space-y-1 border-t border-border pt-4">
          <label htmlFor="chat-notify" className="font-medium">
            Notify me about
          </label>
          <Select
            id="chat-notify"
            value={conversation.notify}
            onChange={(e) =>
              void attempt(chatService.setPrefs(detail.id, { notify: e.target.value as ChatNotifyLevel }))
            }
          >
            {Object.entries(NOTIFY).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        {isChannel && detail.isMember && !detail.isGeneral && !detail.record ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setAsking({
                title: `Leave #${detail.name}?`,
                text: detail.isPrivate
                  ? 'You can only come back when a member adds you again.'
                  : 'You can join again at any time.',
                label: 'Leave channel',
                act: () => chatService.removeMember(detail.id, chat.meId),
                leaves: true,
              })
            }
          >
            Leave channel
          </Button>
        ) : null}
        {manages && detail.isArchived ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void attempt(chatService.updateChannel(detail.id, { isArchived: false }), 'Channel reopened')
            }
          >
            Reopen channel
          </Button>
        ) : null}
        {manages && !detail.isArchived ? (
          <Button
            variant="outline"
            size="sm"
            className="text-destructive"
            onClick={() =>
              setAsking({
                title: `Archive #${detail.name}?`,
                text: 'Nobody can write in it any more. It stays readable and can be reopened.',
                label: 'Archive channel',
                act: () => chatService.updateChannel(detail.id, { isArchived: true }),
              })
            }
          >
            Archive channel
          </Button>
        ) : null}
        {!isChannel ? (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              if (await attempt(chatService.setPrefs(detail.id, { hidden: true }))) navigate('/chat');
            }}
          >
            Remove from my list
          </Button>
        ) : null}
      </div>
      {editing ? <EditChannelDialog channel={detail} canRename={manages} onClose={() => setEditing(false)} /> : null}
      {asking ? (
        <ConfirmDialog
          open
          onOpenChange={() => setAsking(null)}
          title={asking.title}
          description={asking.text}
          confirmLabel={asking.label}
          loading={busy}
          onConfirm={async () => {
            setBusy(true);
            const done = await attempt(asking.act());
            setBusy(false);
            setAsking(null);
            if (done && asking.leaves) navigate('/chat');
          }}
        />
      ) : null}
    </div>
  );
}

function Members({ detail }: { detail: ChatConversationDetail }) {
  const chat = useChat();
  const { showProfile } = useChatActions();
  const manages = useManages(detail);
  const [adding, setAdding] = useState(false);
  const people = detail.memberIds
    .map((id) => chat.users.get(id))
    .filter((u) => u !== undefined)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  return (
    <div className="p-2">
      {detail.kind === 'channel' && detail.isMember && !detail.isArchived && !detail.record ? (
        <Button variant="outline" size="sm" className="mb-2 ml-2 mt-1" onClick={() => setAdding(true)}>
          <UserPlus aria-hidden="true" /> Add people
        </Button>
      ) : null}
      <ul>
        {people.map((u) => (
          <li key={u.id} className="flex items-center gap-1 rounded-md hover:bg-muted">
            <button
              type="button"
              className="min-w-0 flex-1 px-2 py-1.5 text-left text-sm"
              onClick={() => showProfile(u.id)}
            >
              <Person user={u} />
            </button>
            {manages && u.id !== chat.meId && !detail.isArchived ? (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove ${u.fullName} from the channel`}
                onClick={() => void attempt(chatService.removeMember(detail.id, u.id), `${u.fullName} was removed`)}
              >
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {adding ? <AddPeopleDialog channel={detail} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}
