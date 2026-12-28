import { Fragment, memo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';
import { useChat } from './chat-context';
import { useChatActions } from './chat-actions';
import { parseMessage, type Inline } from './chat-text';

function Mention({ children, isMe }: { children: ReactNode; isMe: boolean }) {
  return (
    <span
      className={cn(
        'rounded px-0.5 font-medium',
        isMe ? 'bg-amber-200 text-amber-950 dark:bg-amber-800 dark:text-amber-50' : 'bg-accent text-accent-foreground',
      )}
    >
      {children}
    </span>
  );
}

function Nodes({ nodes }: { nodes: Inline[] }): ReactNode {
  const chat = useChat();
  const { showProfile } = useChatActions();
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'text':
        return <Fragment key={i}>{n.text}</Fragment>;
      case 'code':
        return (
          <code key={i} className="rounded border border-border bg-muted px-1 py-px font-mono text-xs text-destructive">
            {n.text}
          </code>
        );
      case 'mention':
        return (
          <button key={i} type="button" onClick={() => showProfile(n.userId)} className="rounded hover:underline">
            <Mention isMe={n.userId === chat.meId}>@{chat.nameOf(n.userId)}</Mention>
          </button>
        );
      case 'group':
        return (
          <Mention key={i} isMe>
            @{n.group}
          </Mention>
        );
      case 'link': {
        const style = 'break-all text-primary underline-offset-2 hover:underline';
        // Addresses of this ERP open in place, others in a new tab.
        const inside = n.href.startsWith(`${window.location.origin}/`);
        return inside ? (
          <Link key={i} to={n.href.slice(window.location.origin.length)} className={style}>
            {n.href}
          </Link>
        ) : (
          <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className={style}>
            {n.href}
          </a>
        );
      }
      case 'bold':
        return (
          <strong key={i} className="font-semibold">
            <Nodes nodes={n.children} />
          </strong>
        );
      case 'italic':
        return (
          <em key={i}>
            <Nodes nodes={n.children} />
          </em>
        );
      case 'strike':
        return (
          <s key={i}>
            <Nodes nodes={n.children} />
          </s>
        );
    }
  });
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200d|\ufe0f|\s){1,24}$/u;

export const MessageText = memo(function MessageText({ body, after }: { body: string; after?: ReactNode }) {
  const blocks = parseMessage(body);
  const large = EMOJI_ONLY.test(body);
  return (
    <div className={cn('space-y-1 break-words [overflow-wrap:anywhere]', large && 'text-2xl leading-9')}>
      {blocks.map((b, i) => {
        const end = i === blocks.length - 1 ? after : null;
        if (b.type === 'code') {
          return (
            <Fragment key={i}>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted p-2 font-mono text-xs leading-relaxed">
                {b.text}
              </pre>
              {end}
            </Fragment>
          );
        }
        if (b.type === 'list') {
          const List = b.ordered ? 'ol' : 'ul';
          return (
            <Fragment key={i}>
              <List
                start={b.ordered ? b.start : undefined}
                className={cn('space-y-0.5 pl-6', b.ordered ? 'list-decimal' : 'list-disc')}
              >
                {b.items.map((item, k) => (
                  <li key={k}>
                    <Nodes nodes={item} />
                  </li>
                ))}
              </List>
              {end}
            </Fragment>
          );
        }
        const lines = b.lines.map((line, k) => (
          <Fragment key={k}>
            {k > 0 ? <br /> : null}
            <Nodes nodes={line} />
          </Fragment>
        ));
        return b.type === 'quote' ? (
          <Fragment key={i}>
            <blockquote className="border-l-4 border-border pl-3 text-muted-foreground">{lines}</blockquote>
            {end}
          </Fragment>
        ) : (
          <p key={i}>
            {lines}
            {end}
          </p>
        );
      })}
    </div>
  );
});
