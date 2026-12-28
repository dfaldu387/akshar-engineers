import type { ChatUser } from '@akshar/shared';

/** Message formatting, written the way Slack does: *bold*, _italic_, ~struck~, `code`, > quote and lists. */
export type Inline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'link'; href: string }
  | { type: 'mention'; userId: string }
  | { type: 'group'; group: string }
  | { type: 'bold' | 'italic' | 'strike'; children: Inline[] };
export type Block =
  | { type: 'code'; text: string }
  | { type: 'text' | 'quote'; lines: Inline[][] }
  | { type: 'list'; ordered: boolean; start: number; items: Inline[][] };

const styled = (mark: string) =>
  // Not inside a word or a size such as 25*30*40.
  `(?<![\\p{L}\\p{N}${mark}])${mark}(?=[^\\s${mark}])[^${mark}\\n]*(?<=\\S)${mark}(?![\\p{L}\\p{N}${mark}])`;
const INLINE = new RegExp(
  [
    '`[^`\\n]+`',
    '<@[0-9a-f-]{36}>',
    '<!(?:channel|here)>',
    'https?://[^\\s<>]+',
    ...['\\*', '_', '~'].map(styled),
  ].join('|'),
  'gu',
);
const STYLES = { '*': 'bold', _: 'italic', '~': 'strike' } as const;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const add = (value: string) => {
    if (value) out.push({ type: 'text', text: value });
  };
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    let token = match[0];
    if (match.index < at) continue;
    add(text.slice(at, match.index));
    const style = STYLES[token[0] as keyof typeof STYLES];
    if (token.startsWith('`')) out.push({ type: 'code', text: token.slice(1, -1) });
    else if (token.startsWith('<@')) out.push({ type: 'mention', userId: token.slice(2, -1) });
    else if (token.startsWith('<!')) out.push({ type: 'group', group: token.slice(2, -1) });
    else if (style) out.push({ type: style, children: parseInline(token.slice(1, -1)) });
    else {
      // Punctuation after an address belongs to the sentence.
      token = token.replace(/[.,;:!?'"*_~]+$/, '');
      if (token.endsWith(')') && !token.includes('(')) token = token.slice(0, -1);
      out.push({ type: 'link', href: token });
    }
    at = match.index + token.length;
  }
  add(text.slice(at));
  return out;
}

const LIST_ITEM = /^\s*(?:[-•]|(\d{1,3})[.)])\s+(.*)$/;

export function parseMessage(body: string): Block[] {
  const blocks: Block[] = [];
  body.split(/```/).forEach((part, i, parts) => {
    // An opening ``` without a closing one is just text.
    if (i % 2 === 1 && i < parts.length - 1) {
      blocks.push({ type: 'code', text: part.replace(/^\n|\n$/g, '') });
      return;
    }
    const text = i % 2 === 1 ? '```' + part : part;
    const trimmed = i > 0 || i < parts.length - 1 ? text.replace(/^\n|\n$/g, '') : text;
    if (!trimmed) return;
    // Only join lines within this part, never across a code block.
    const first = blocks.length;
    for (const line of trimmed.split('\n')) {
      const last = blocks.length > first ? blocks.at(-1) : undefined;
      const item = LIST_ITEM.exec(line);
      const quote = /^>\s?(.*)$/.exec(line);
      if (item) {
        const ordered = item[1] !== undefined;
        if (last?.type === 'list' && last.ordered === ordered) last.items.push(parseInline(item[2]!));
        else blocks.push({ type: 'list', ordered, start: Number(item[1] ?? 1), items: [parseInline(item[2]!)] });
      } else {
        const type = quote ? 'quote' : 'text';
        const content = parseInline(quote ? quote[1]! : line);
        if (last?.type === type) last.lines.push(content);
        else blocks.push({ type, lines: [content] });
      }
    }
  });
  return blocks;
}

/** What to write after @ for each person. Two people with one name are told apart by their email. */
export function mentionLabels(users: ChatUser[]): Map<string, string> {
  const seen = new Map<string, number>();
  for (const u of users) seen.set(u.fullName, (seen.get(u.fullName) ?? 0) + 1);
  return new Map(users.map((u) => [u.id, seen.get(u.fullName)! > 1 ? `${u.fullName} (${u.email})` : u.fullName]));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Turns "@Asha Patel" into the stored `<@id>`. */
export function encodeMentions(text: string, labels: Map<string, string>): string {
  const byLabel = new Map([...labels].map(([id, label]) => [label.toLowerCase(), `<@${id}>`]));
  byLabel.set('channel', '<!channel>').set('here', '<!here>');
  // Longest first, so that "Asha Patel" wins over "Asha".
  const names = [...byLabel.keys()].sort((a, b) => b.length - a.length).map(escape);
  return text.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])@(${names.join('|')})(?![\\p{L}\\p{N}])`, 'giu'),
    (_, name: string) => byLabel.get(name.toLowerCase())!,
  );
}

export function decodeMentions(body: string, labels: Map<string, string>): string {
  return body
    .replace(/<@([0-9a-f-]{36})>/g, (_, id: string) => `@${labels.get(id) ?? 'unknown'}`)
    .replace(/<!(channel|here)>/g, '@$1');
}

/** One line without formatting, for notifications and lists. */
export function plainText(body: string, labels: Map<string, string>): string {
  const flat = (nodes: Inline[]): string =>
    nodes
      .map((n) => {
        if ('children' in n) return flat(n.children);
        if (n.type === 'link') return n.href;
        if (n.type === 'mention') return `@${labels.get(n.userId) ?? 'unknown'}`;
        return n.type === 'group' ? `@${n.group}` : n.text;
      })
      .join('');
  return parseMessage(body)
    .flatMap((b) => (b.type === 'code' ? [b.text] : (b.type === 'list' ? b.items : b.lines).map(flat)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
