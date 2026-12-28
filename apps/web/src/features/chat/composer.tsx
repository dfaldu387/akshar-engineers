import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AtSign,
  Bold,
  Clock,
  Code,
  FileText,
  Italic,
  List,
  LoaderCircle,
  Paperclip,
  Quote,
  SendHorizontal,
  Smile,
  Strikethrough,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { CHAT_MAX_FILES, CHAT_MAX_MESSAGE, type ChatFile, type ChatMessageInput } from '@akshar/shared';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { chatFileUrl, chatService } from '../../services/chat.service';
import { useChat } from './chat-context';
import { ScheduleDialog } from './chat-dialogs';
import { fileSize, Person } from './chat-parts';
import { decodeMentions, encodeMentions } from './chat-text';
import { EmojiPicker } from './emoji-picker';
import { findEmoji, replaceShortcodes } from './emoji-data';

interface Suggestion {
  key: string;
  insert: string;
  row: ReactNode;
}
type Attachment = { key: number; name: string; size: number; file: ChatFile | null };
type Outgoing = Pick<ChatMessageInput, 'body' | 'fileIds' | 'sendAt'>;

interface ComposerProps {
  channelId: string;
  /** Set while writing in a thread. */
  parentId?: string | null;
  placeholder: string;
  label: string;
  memberIds: string[];
  /** Given when changing a message that was already sent. */
  editing?: { body: string; onCancel: () => void };
  onSend: (message: Outgoing) => Promise<unknown>;
  onEditLast?: () => void;
  /** More choices beside the buttons, such as "also send to the channel". */
  extra?: ReactNode;
}

let nextKey = 0;

/** Unsent text is kept for this browser tab, per conversation, and is gone when the tab is closed. */
function useDraft(key: string | null, initial: string) {
  const [text, setText] = useState(() => (key ? (window.sessionStorage.getItem(key) ?? '') : initial));
  const change = (value: string) => {
    setText(value);
    if (!key) return;
    if (value) window.sessionStorage.setItem(key, value);
    else window.sessionStorage.removeItem(key);
  };
  return [text, change] as const;
}

export function Composer({
  channelId,
  parentId = null,
  placeholder,
  label,
  memberIds,
  editing,
  onSend,
  onEditLast,
  extra,
}: ComposerProps) {
  const chat = useChat();
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [text, setText] = useDraft(
    editing ? null : `akshar.chat.draft.${chat.meId}.${parentId ?? channelId}`,
    editing ? decodeMentions(editing.body, chat.labels) : '',
  );
  const [caret, setCaret] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [dragging, setDragging] = useState(false);
  const lastTyping = useRef(0);
  const nextCaret = useRef<[number, number] | null>(null);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    if (nextCaret.current) {
      el.focus();
      el.setSelectionRange(...nextCaret.current);
      setCaret(nextCaret.current[1]);
      nextCaret.current = null;
    }
  }, [text]);

  // A phone would open its keyboard over the messages.
  useEffect(() => {
    if (!editing && !window.matchMedia?.('(hover: hover)').matches) return;
    const el = area.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  /** Replaces a range and puts the caret after it, or selects part of what was written. */
  const write = (from: number, to: number, value: string, select?: [number, number]) => {
    nextCaret.current = select ?? [from + value.length, from + value.length];
    setText(text.slice(0, from) + value + text.slice(to));
  };
  const selection = () =>
    [area.current?.selectionStart ?? text.length, area.current?.selectionEnd ?? text.length] as const;
  const insert = (value: string) => write(...selection(), value);
  const wrap = (mark: string) => {
    const [from, to] = selection();
    write(from, to, `${mark}${text.slice(from, to)}${mark}`, [from + mark.length, to + mark.length]);
  };
  const prefixLines = (prefix: string) => {
    const [from, to] = selection();
    const start = text.lastIndexOf('\n', from - 1) + 1;
    const lines = text.slice(start, to).split('\n');
    write(start, to, lines.map((l) => prefix + l).join('\n'));
  };

  /* Suggestions for the word being typed: @person or :emoji. */
  const word = useMemo(() => {
    if (caret === null) return null;
    const match = /(?:^|[\s(])(@[^@\n]{0,40}|:[a-z_]{2,20})$/iu.exec(text.slice(0, caret));
    return match
      ? { start: caret - match[1]!.length, kind: match[1]![0]!, term: match[1]!.slice(1).toLowerCase() }
      : null;
  }, [text, caret]);
  const suggestions = useMemo<Suggestion[]>(() => {
    if (!word) return [];
    if (word.kind === ':') {
      return findEmoji(word.term, 7).map((e) => ({
        key: e.char,
        insert: `${e.char} `,
        row: (
          <>
            <span className="text-lg">{e.char}</span> :{e.code}:
          </>
        ),
      }));
    }
    const groups = [
      { name: 'channel', about: 'Everyone in this conversation' },
      { name: 'here', about: 'Everyone here who is online' },
    ].filter((g) => g.name.startsWith(word.term) && memberIds.length > 2);
    const people = chat.colleagues
      .filter((u) => ` ${u.fullName.toLowerCase()}`.includes(` ${word.term}`))
      .sort((a, b) => Number(memberIds.includes(b.id)) - Number(memberIds.includes(a.id)))
      .slice(0, 7);
    return [
      ...people.map((u) => ({
        key: u.id,
        insert: `@${chat.labels.get(u.id)} `,
        row: (
          <>
            <Person user={u} />
            {memberIds.includes(u.id) ? null : (
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">Not in this conversation</span>
            )}
          </>
        ),
      })),
      ...groups.map((g) => ({
        key: g.name,
        insert: `@${g.name} `,
        row: (
          <>
            <span className="font-medium">@{g.name}</span>
            <span className="text-xs text-muted-foreground">{g.about}</span>
          </>
        ),
      })),
    ];
  }, [word, chat.colleagues, chat.labels, memberIds]);
  useEffect(() => setActive(0), [word?.term, word?.kind]);
  const pickSuggestion = (s: Suggestion) => write(word!.start, caret!, s.insert);

  const addFiles = (list: Iterable<File>) => {
    for (const file of [...list]) {
      const max = chat.home?.maxFileBytes ?? 0;
      if (file.size > max) {
        toast.error(`${file.name} is larger than ${fileSize(max)}`);
        continue;
      }
      if (files.length >= CHAT_MAX_FILES) {
        toast.error(`A message can carry ${CHAT_MAX_FILES} files`);
        break;
      }
      const key = nextKey++;
      setFiles((all) => [...all, { key, name: file.name, size: file.size, file: null }]);
      chatService
        .upload(channelId, file)
        .then((saved) => setFiles((all) => all.map((a) => (a.key === key ? { ...a, file: saved } : a))))
        .catch((err: Error) => {
          setFiles((all) => all.filter((a) => a.key !== key));
          toast.error(`${file.name}: ${err.message}`);
        });
    }
  };
  const removeFile = (a: Attachment) => {
    setFiles((all) => all.filter((x) => x.key !== a.key));
    if (a.file) chatService.discardFile(a.file.id).catch(() => undefined);
  };

  const uploading = files.some((f) => !f.file);
  const hasFiles = files.length > 0;
  const canSend = (text.trim() !== '' || hasFiles) && !uploading && !sending;
  const send = async (sendAt: string | null = null) => {
    if (!canSend) return;
    const body = encodeMentions(replaceShortcodes(text), chat.labels).trim();
    if (body.length > CHAT_MAX_MESSAGE) {
      toast.error(`This message is too long. The limit is ${CHAT_MAX_MESSAGE} characters.`);
      return;
    }
    setSending(true);
    try {
      await onSend({ body, fileIds: files.map((f) => f.file!.id), sendAt });
      setText('');
      setFiles([]);
      lastTyping.current = 0;
    } finally {
      setSending(false);
      area.current?.focus();
    }
  };
  const trySend = () => void send().catch((err: Error) => toast.error(err.message));

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // While writing Gujarati or Hindi, Enter accepts the word.
    if (e.nativeEvent.isComposing) return;
    if (suggestions.length > 0) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) {
        e.preventDefault();
        setActive((active + step + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickSuggestion(suggestions[active] ?? suggestions[0]!);
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        setCaret(null);
        return;
      }
    }
    const style = (e.ctrlKey || e.metaKey) && !e.altKey ? { b: '*', i: '_', e: '`' }[e.key.toLowerCase()] : undefined;
    if (style) {
      e.preventDefault();
      wrap(style);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      trySend();
    } else if (e.key === 'Escape' && editing) {
      e.stopPropagation();
      editing.onCancel();
    } else if (e.key === 'ArrowUp' && !text && onEditLast) {
      e.preventDefault();
      onEditLast();
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    if (e.clipboardData.files.length === 0 || editing) return;
    e.preventDefault();
    addFiles(e.clipboardData.files);
  };
  const drop = editing
    ? {}
    : {
        onDragOver: (e: DragEvent) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        },
        onDragLeave: () => setDragging(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        },
      };

  const tool = (name: string, Icon: typeof Bold, act: () => void, hideOnPhone = true) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('size-7 text-muted-foreground', hideOnPhone && 'hidden sm:inline-flex')}
      title={name}
      aria-label={name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={act}
    >
      <Icon aria-hidden="true" />
    </Button>
  );

  return (
    <div
      {...drop}
      className={cn(
        'relative rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30',
        dragging && 'border-primary bg-accent',
      )}
    >
      {suggestions.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          className="absolute bottom-full left-0 z-20 mb-1 w-full max-w-md overflow-hidden rounded-md border border-border bg-popover p-1 shadow-overlay"
        >
          {suggestions.map((s, i) => (
            <li key={s.key} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pickSuggestion(s)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm',
                  i === active && 'bg-accent',
                )}
              >
                {s.row}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <textarea
        ref={area}
        rows={1}
        value={text}
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={suggestions.length > 0 ? listId : undefined}
        aria-activedescendant={suggestions.length > 0 ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart);
          if (!editing && e.target.value && Date.now() - lastTyping.current > 3000) {
            lastTyping.current = Date.now();
            chatService.typing(channelId, parentId).catch(() => undefined);
          }
        }}
        onKeyDown={onKeyDown}
        onClick={(e) => setCaret(e.currentTarget.selectionStart)}
        onBlur={() => setCaret(null)}
        onPaste={onPaste}
        className="block max-h-60 w-full resize-none bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none"
      />
      {hasFiles ? (
        <ul className="flex flex-wrap gap-2 px-3 pb-2">
          {files.map((a) => (
            <li
              key={a.key}
              className="flex max-w-60 items-center gap-2 rounded-md border border-border bg-muted/50 p-1.5 text-xs"
            >
              {!a.file ? (
                <LoaderCircle className="size-5 shrink-0 animate-spin text-primary" aria-label="Uploading" />
              ) : a.file.isImage ? (
                <img src={chatFileUrl(a.file.id)} alt="" className="size-8 shrink-0 rounded object-cover" />
              ) : (
                <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="block truncate font-medium">{a.name}</span>
                <span className="text-muted-foreground">{fileSize(a.size)}</span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${a.name}`}
                onClick={() => removeFile(a)}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
        {editing ? null : (
          <>
            {tool('Attach files', Paperclip, () => picker.current?.click(), false)}
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              aria-label="Files to attach"
              onChange={(e) => {
                addFiles(e.target.files ?? []);
                e.target.value = '';
              }}
            />
          </>
        )}
        <EmojiPicker onPick={insert}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            title="Emoji"
            aria-label="Emoji"
          >
            <Smile aria-hidden="true" />
          </Button>
        </EmojiPicker>
        {tool('Mention someone', AtSign, () => insert('@'), false)}
        <span className="mx-1 hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
        {tool('Bold (Ctrl+B)', Bold, () => wrap('*'))}
        {tool('Italic (Ctrl+I)', Italic, () => wrap('_'))}
        {tool('Strike through', Strikethrough, () => wrap('~'))}
        {tool('Code (Ctrl+E)', Code, () => wrap('`'))}
        {tool('List', List, () => prefixLines('- '))}
        {tool('Quote', Quote, () => prefixLines('> '))}
        <div className="ml-auto flex items-center gap-1">
          {editing ? (
            <>
              <Button type="button" size="sm" variant="ghost" onClick={editing.onCancel}>
                Cancel
              </Button>
              <Button type="button" size="sm" loading={sending} disabled={!canSend} onClick={trySend}>
                Save
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                title={hasFiles ? 'A message with files cannot be sent later' : 'Send later'}
                aria-label="Send later"
                disabled={!canSend || hasFiles}
                onClick={() => setScheduling(true)}
              >
                <Clock aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon"
                className="size-7"
                aria-label="Send message"
                loading={sending}
                disabled={!canSend}
                onClick={trySend}
              >
                <SendHorizontal aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>
      {extra ? <div className="border-t border-border px-3 py-1.5">{extra}</div> : null}
      {scheduling ? (
        <ScheduleDialog
          onClose={() => setScheduling(false)}
          onPick={async (at) => {
            await send(at);
            toast.success('Message scheduled');
          }}
        />
      ) : null}
    </div>
  );
}
