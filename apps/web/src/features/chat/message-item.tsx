import { memo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlarmClock,
  Bookmark,
  Copy,
  Download,
  FileBarChart,
  FileText,
  Forward,
  Headphones,
  Link2,
  MailOpen,
  MessageSquareReply,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import type { ChatFile, ChatMessage } from '@akshar/shared';
import { UserAvatar } from '../../components/common/user-avatar';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader } from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { useAuth } from '../../hooks/use-auth';
import { formatDateTime, formatRelative } from '../../lib/format';
import { cn } from '../../lib/utils';
import { chatFileUrl, chatService } from '../../services/chat.service';
import { attempt, useChatActions } from './chat-actions';
import { authorOf, conversationTitle, messagePath, useChat, type ChatContextValue } from './chat-context';
import { clock, ConversationIcon, dayAndTime, fileSize } from './chat-parts';
import { decodeMentions } from './chat-text';
import { Composer } from './composer';
import { QUICK_REACTIONS } from './emoji-data';
import { EmojiPicker } from './emoji-picker';
import { MessageText } from './message-text';

/** The answer is shown at once; the others get it over the live connection. */
const react = (m: ChatMessage, emoji: string, chat: ChatContextValue) =>
  attempt(
    chatService
      .react(m.id, emoji, !m.reactions.find((r) => r.emoji === emoji)?.userIds.includes(chat.meId))
      .then(chat.receive),
  );

export function FileView({ file }: { file: ChatFile }) {
  const [open, setOpen] = useState(false);
  if (!file.isImage) {
    return (
      <a
        href={chatFileUrl(file.id, true)}
        className="flex w-fit max-w-full items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2 hover:border-primary/40 hover:bg-accent/50"
      >
        <FileText className="size-6 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{file.name}</span>
          <span className="block text-xs text-muted-foreground">{fileSize(file.size)}</span>
        </span>
        <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open ${file.name}`}
        className="block max-w-[min(100%,24rem)] overflow-hidden rounded-lg border border-border bg-muted hover:border-primary/40"
      >
        <img src={chatFileUrl(file.id)} alt={file.name} className="max-h-64 max-w-full object-contain" />
      </button>
      {open ? (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent size="xl" className="w-fit min-w-72">
            <DialogHeader title={file.name} />
            <DialogBody>
              <img
                src={chatFileUrl(file.id)}
                alt={file.name}
                className="mx-auto max-h-[70vh] max-w-full object-contain"
              />
              <Button asChild variant="outline" className="mt-3">
                <a href={chatFileUrl(file.id, true)}>
                  <Download aria-hidden="true" /> Download ({fileSize(file.size)})
                </a>
              </Button>
            </DialogBody>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

function Reactions({ message: m, canWrite }: { message: ChatMessage; canWrite: boolean }) {
  const chat = useChat();
  if (m.reactions.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {m.reactions.map((r) => {
        const mine = r.userIds.includes(chat.meId);
        const names = r.userIds.map((id) => (id === chat.meId ? 'You' : chat.nameOf(id))).join(', ');
        return (
          <button
            key={r.emoji}
            type="button"
            title={names}
            aria-label={`${r.emoji} ${r.userIds.length}, ${names}`}
            aria-pressed={mine}
            disabled={!canWrite}
            onClick={() => void react(m, r.emoji, chat)}
            className={cn(
              'flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums enabled:hover:border-primary/60',
              mine ? 'border-primary/50 bg-accent font-medium text-accent-foreground' : 'border-border bg-muted/60',
            )}
          >
            <span className="text-sm leading-none">{r.emoji}</span> {r.userIds.length}
          </button>
        );
      })}
      {canWrite ? (
        <EmojiPicker onPick={(e) => void react(m, e, chat)}>
          <button
            type="button"
            aria-label="Add another reaction"
            className="flex h-6 items-center rounded-full border border-border bg-muted/60 px-2 text-muted-foreground hover:border-primary/60"
          >
            <SmilePlus className="size-3.5" aria-hidden="true" />
          </button>
        </EmojiPicker>
      ) : null}
    </div>
  );
}

export interface MessageItemProps {
  message: ChatMessage;
  /** Follows a message of the same person closely, so the name is not repeated. */
  grouped?: boolean;
  highlighted?: boolean;
  /** False in archived channels and before joining. */
  canWrite: boolean;
  memberIds: string[];
  inThread?: boolean;
  editing?: boolean;
  onEdit?: (id: string | null) => void;
  onOpenThread?: (rootId: string) => void;
  onMarkUnread?: (message: ChatMessage) => void;
}

function Toolbar({
  message: m,
  canWrite,
  inThread,
  onEdit,
  onOpenThread,
  onMarkUnread,
}: Omit<MessageItemProps, 'grouped' | 'highlighted' | 'memberIds' | 'editing'>) {
  const chat = useChat();
  const { can } = useAuth();
  const actions = useChatActions();
  const [held, setHeld] = useState(0);
  const hold = (open: boolean) => setHeld((n) => Math.max(0, n + (open ? 1 : -1)));
  const own = m.authorId === chat.meId;
  const saved = chat.home?.savedIds.includes(m.id) ?? false;
  const button = 'size-7 text-muted-foreground';
  return (
    <div
      className={cn(
        'absolute -top-3 right-3 z-10 flex rounded-md border border-border bg-card p-0.5 opacity-0 shadow-lift focus-within:opacity-100 group-hover/message:opacity-100 [@media(hover:none)]:top-0.5 [@media(hover:none)]:border-transparent [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none',
        held > 0 && 'opacity-100',
      )}
    >
      {/* On a touch screen these would cover the text; the menu has them too. */}
      <div className="contents [@media(hover:none)]:hidden">
        {canWrite
          ? QUICK_REACTIONS.map((e) => (
              <Button
                key={e}
                variant="ghost"
                size="icon"
                className={cn(button, 'text-base')}
                aria-label={`React with ${e}`}
                onClick={() => void react(m, e, chat)}
              >
                {e}
              </Button>
            ))
          : null}
        {canWrite ? (
          <EmojiPicker onPick={(e) => void react(m, e, chat)} onOpenChange={hold}>
            <Button variant="ghost" size="icon" className={button} aria-label="Add reaction" title="Add reaction">
              <SmilePlus aria-hidden="true" />
            </Button>
          </EmojiPicker>
        ) : null}
        {!inThread && onOpenThread ? (
          <Button
            variant="ghost"
            size="icon"
            className={button}
            aria-label="Reply in thread"
            title="Reply in thread"
            onClick={() => onOpenThread(m.parentId ?? m.id)}
          >
            <MessageSquareReply aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon"
          className={cn(button, saved && 'text-primary')}
          aria-label={saved ? 'Remove from saved' : 'Save for later'}
          aria-pressed={saved}
          title={saved ? 'Remove from saved' : 'Save for later'}
          onClick={() => void attempt(chatService.save(m.id, !saved), saved ? undefined : 'Saved for later')}
        >
          <Bookmark className={saved ? 'fill-current' : ''} aria-hidden="true" />
        </Button>
      </div>
      <DropdownMenu onOpenChange={hold}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className={button} aria-label="More actions" title="More actions">
            <MoreVertical aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent onCloseAutoFocus={(e) => e.preventDefault()}>
          <div className="hidden [@media(hover:none)]:block">
            {canWrite ? (
              <div className="flex">
                {['👍', '✅', '❤️', '😂', '🙏'].map((e) => (
                  <DropdownMenuItem key={e} className="text-lg" onSelect={() => void react(m, e, chat)}>
                    {e}
                  </DropdownMenuItem>
                ))}
              </div>
            ) : null}
            {!inThread && onOpenThread ? (
              <DropdownMenuItem onSelect={() => onOpenThread(m.parentId ?? m.id)}>
                <MessageSquareReply className="size-4" aria-hidden="true" /> Reply in thread
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => void attempt(chatService.save(m.id, !saved))}>
              <Bookmark className="size-4" aria-hidden="true" /> {saved ? 'Remove from saved' : 'Save for later'}
            </DropdownMenuItem>
          </div>
          {own && canWrite && onEdit ? (
            <DropdownMenuItem onSelect={() => onEdit(m.id)}>
              <Pencil className="size-4" aria-hidden="true" /> Edit message
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() =>
              void attempt(navigator.clipboard.writeText(decodeMentions(m.body, chat.labels)), 'Text copied')
            }
          >
            <Copy className="size-4" aria-hidden="true" /> Copy text
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              void attempt(
                navigator.clipboard.writeText(`${window.location.origin}${messagePath(m)}`),
                'Link copied. It opens for people in this conversation.',
              )
            }
          >
            <Link2 className="size-4" aria-hidden="true" /> Copy link
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => actions.forward(m)}>
            <Forward className="size-4" aria-hidden="true" /> Forward
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => actions.remind(m)}>
            <AlarmClock className="size-4" aria-hidden="true" /> Remind me
          </DropdownMenuItem>
          {onMarkUnread && !inThread ? (
            <DropdownMenuItem onSelect={() => onMarkUnread(m)}>
              <MailOpen className="size-4" aria-hidden="true" /> Mark unread from here
            </DropdownMenuItem>
          ) : null}
          {canWrite ? (
            <DropdownMenuItem
              onSelect={() =>
                void attempt(
                  chatService.pin(m.id, m.pinnedBy === null).then(chat.receive),
                  m.pinnedBy === null ? 'Pinned' : 'Unpinned',
                )
              }
            >
              {m.pinnedBy === null ? (
                <Pin className="size-4" aria-hidden="true" />
              ) : (
                <PinOff className="size-4" aria-hidden="true" />
              )}
              {m.pinnedBy === null ? 'Pin to conversation' : 'Unpin'}
            </DropdownMenuItem>
          ) : null}
          {own || can('chat.delete') ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onSelect={() => actions.askDelete(m)}>
                <Trash2 className="size-4" aria-hidden="true" /> Delete message
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export const MessageItem = memo(function MessageItem(props: MessageItemProps) {
  const {
    message: m,
    grouped = false,
    highlighted,
    canWrite,
    memberIds,
    inThread,
    editing,
    onEdit,
    onOpenThread,
  } = props;
  const chat = useChat();
  const { showProfile } = useChatActions();
  const author = m.authorId ? chat.users.get(m.authorId) : undefined;
  const name = authorOf(chat, m);

  if (m.kind !== 'user' && m.kind !== 'report') {
    return (
      <div data-message={m.id} className="flex gap-3 px-4 py-1 text-xs text-muted-foreground">
        <span className="flex w-9 shrink-0 justify-end">
          {m.kind === 'huddle' ? <Headphones className="size-3.5" aria-hidden="true" /> : null}
        </span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1">
          <span className="font-medium">{name}</span> <MessageText body={m.body} />
          <time dateTime={m.createdAt} className="ml-1">
            {clock(m.createdAt)}
          </time>
        </div>
      </div>
    );
  }

  const time = (
    <time dateTime={m.createdAt} title={formatDateTime(m.createdAt)} className="text-xs text-muted-foreground">
      {clock(m.createdAt)}
    </time>
  );
  return (
    <article
      data-message={m.id}
      aria-label={`${name}, ${clock(m.createdAt)}`}
      className={cn(
        'group/message relative flex gap-3 px-4 hover:bg-muted/50',
        grouped ? 'py-0.5' : 'pb-0.5 pt-2',
        m.pinnedBy !== null && 'bg-amber-50/70 dark:bg-amber-950/25',
        highlighted && 'bg-accent',
      )}
    >
      <div className="w-9 shrink-0 text-right">
        {grouped ? (
          <span className="invisible whitespace-nowrap text-[0.625rem] leading-5 group-hover/message:visible">
            {clock(m.createdAt).replace(/\s?[ap]m$/i, '')}
          </span>
        ) : m.kind === 'report' ? (
          <span className="flex size-9 items-center justify-center rounded-full bg-accent text-primary">
            <FileBarChart className="size-4" aria-hidden="true" />
          </span>
        ) : (
          <button type="button" onClick={() => m.authorId && showProfile(m.authorId)} aria-label={`Profile of ${name}`}>
            <UserAvatar name={name} src={author?.avatarUrl} />
          </button>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {m.pinnedBy !== null ? (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Pin className="size-3" aria-hidden="true" /> Pinned{m.pinnedBy ? ` by ${chat.nameOf(m.pinnedBy)}` : ''}
          </p>
        ) : null}
        {grouped ? null : (
          <div className="flex items-baseline gap-2">
            <button
              type="button"
              className="truncate font-semibold hover:underline"
              onClick={() => m.authorId && showProfile(m.authorId)}
            >
              {name}
            </button>
            {author?.statusEmoji ? <span title={author.statusText ?? undefined}>{author.statusEmoji}</span> : null}
            {time}
          </div>
        )}
        {m.parentId && !inThread ? (
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-primary hover:underline"
            onClick={() => onOpenThread?.(m.parentId!)}
          >
            Replied in a thread
          </button>
        ) : null}
        {m.deletedAt ? (
          <p className="italic text-muted-foreground">This message was deleted.</p>
        ) : editing ? (
          <div className="py-1">
            <Composer
              channelId={m.channelId}
              label="Edit message"
              placeholder="Message"
              memberIds={memberIds}
              editing={{ body: m.body, onCancel: () => onEdit?.(null) }}
              onSend={async ({ body }) => {
                chat.receive(await chatService.edit(m.id, body ?? ''));
                onEdit?.(null);
              }}
            />
          </div>
        ) : m.body ? (
          <MessageText
            body={m.body}
            after={
              m.editedAt ? (
                <span className="ml-1 text-xs text-muted-foreground" title={formatDateTime(m.editedAt)}>
                  (edited)
                </span>
              ) : null
            }
          />
        ) : null}
        {m.files.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-2">
            {m.files.map((f) => (
              <FileView key={f.id} file={f} />
            ))}
          </div>
        ) : null}
        <Reactions message={m} canWrite={canWrite} />
        {m.replyCount > 0 && !inThread ? (
          <button
            type="button"
            onClick={() => onOpenThread?.(m.id)}
            className="-ml-1 mt-1 flex items-center gap-2 rounded-md border border-transparent px-1 py-0.5 text-xs hover:border-border hover:bg-card"
          >
            <span className="flex -space-x-1">
              {m.replyUserIds.map((id) => (
                <UserAvatar
                  key={id}
                  name={chat.nameOf(id)}
                  src={chat.users.get(id)?.avatarUrl}
                  size="sm"
                  className="size-5 text-[0.5625rem]"
                />
              ))}
            </span>
            <span className="font-semibold text-primary">
              {m.replyCount} {m.replyCount === 1 ? 'reply' : 'replies'}
            </span>
            <span className="text-muted-foreground">Last reply {formatRelative(m.lastReplyAt)}</span>
          </button>
        ) : null}
      </div>
      {m.deletedAt || editing ? null : <Toolbar {...props} />}
    </article>
  );
});

/** A message outside its conversation, as a link to it: search results, saved messages, pins. */
export function MessageCard({
  message: m,
  note,
  actions,
}: {
  message: ChatMessage;
  note?: ReactNode;
  actions?: ReactNode;
}) {
  const chat = useChat();
  const c = chat.conversation(m.channelId);
  return (
    <article className="border-b border-border px-4 py-3">
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {note}
        {c ? (
          <span className="flex items-center gap-1">
            <ConversationIcon conversation={c} /> {conversationTitle(chat, c)}
          </span>
        ) : null}
        <span>{dayAndTime(m.createdAt)}</span>
      </div>
      <div className="flex gap-3">
        <UserAvatar name={authorOf(chat, m)} src={m.authorId ? chat.users.get(m.authorId)?.avatarUrl : null} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{authorOf(chat, m)}</p>
          {m.deletedAt ? <p className="italic text-muted-foreground">This message was deleted.</p> : null}
          <MessageText body={m.body} />
          {m.files.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-2">
              {m.files.map((f) => (
                <FileView key={f.id} file={f} />
              ))}
            </div>
          ) : null}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Button asChild size="sm" variant="outline">
              <Link to={messagePath(m)}>{m.parentId ? 'Open thread' : 'Show in conversation'}</Link>
            </Button>
            {actions}
          </div>
        </div>
      </div>
    </article>
  );
}
