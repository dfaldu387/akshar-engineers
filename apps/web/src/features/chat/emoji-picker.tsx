import { useState, type ReactNode } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { EMOJI_GROUPS, findEmoji, type Emoji } from './emoji-data';

/** `children` is the button that opens it. */
export function EmojiPicker({
  children,
  onPick,
  onOpenChange,
}: {
  children: ReactNode;
  onPick: (emoji: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const change = (next: boolean) => {
    setOpen(next);
    setTerm('');
    onOpenChange?.(next);
  };
  const pick = (e: Emoji) => {
    change(false);
    onPick(e.char);
  };
  const grid = (list: Emoji[]) => (
    <div className="grid grid-cols-8 gap-0.5">
      {list.map((e) => (
        <button
          key={e.char}
          type="button"
          title={`:${e.code}:`}
          aria-label={e.code.replace(/_/g, ' ')}
          onClick={() => pick(e)}
          className="flex size-8 items-center justify-center rounded-md text-lg hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {e.char}
        </button>
      ))}
    </div>
  );
  const found = term.trim() ? findEmoji(term.trim()) : null;
  return (
    <DropdownMenu open={open} onOpenChange={change} modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-[17.5rem] p-2" onCloseAutoFocus={(e) => e.preventDefault()}>
        <Input
          autoFocus
          type="search"
          aria-label="Search emoji"
          placeholder="Search emoji"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            // The menu would take letters as a jump to an item.
            if (e.key !== 'Escape') e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              if (found?.[0]) pick(found[0]);
            }
          }}
        />
        <div className="mt-2 h-60 overflow-y-auto pr-1">
          {found ? (
            found.length > 0 ? (
              grid(found)
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">No emoji found</p>
            )
          ) : (
            EMOJI_GROUPS.map((g) => (
              <section key={g.title} className="mb-2">
                <h3 className="px-1 pb-1 font-sans text-xs font-medium text-muted-foreground">{g.title}</h3>
                {grid(g.emoji)}
              </section>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
