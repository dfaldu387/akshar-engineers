import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search } from 'lucide-react';
import { ITEM_TYPE_LABELS, MATERIAL_KINDS, itemGroupOf, type Item, type ItemGroup } from '@akshar/shared';
import { itemService } from '../../services/erp.service';
import { cn } from '../../lib/utils';
import { Input } from '../ui/input';

const GAP = 4;
const MAX_HEIGHT = 300;
const kindOf = (i: Item) => (i.materialKind ? MATERIAL_KINDS[i.materialKind] : ITEM_TYPE_LABELS[i.type]);
const detailsOf = (i: Item) => [i.metal, i.size, i.code].filter(Boolean).join(' · ');

const TEXT = {
  product: { label: 'Pick a finish product', none: 'No saved product matches. You can type it by hand.' },
  material: { label: 'Pick from Item Master', none: 'No raw material matches.' },
};

/** Finds a saved product or raw material and hands it to the form, which fills in its own fields. */
export function ItemPicker({ group, onPick }: { group: ItemGroup; onPick: (item: Item) => void }) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const query = useQuery({ queryKey: ['items', 'options'], queryFn: itemService.options });
  const items = (query.data ?? []).filter((i) => itemGroupOf(i.type) === group);
  // Every word must appear, in any order: "gland ss410" finds the gland in that metal.
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = items.filter((i) => {
    const all = `${i.name} ${detailsOf(i)} ${kindOf(i)}`.toLowerCase();
    return words.every((w) => all.includes(w));
  });

  // Placed in the popover's top layer, so the dialog around the form cannot cut it off.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const at = box.current!.getBoundingClientRect();
    const below = window.innerHeight - at.bottom - 2 * GAP;
    const above = at.top - 2 * GAP;
    const under = below >= MAX_HEIGHT || below >= above;
    el.style.top = under ? `${at.bottom + GAP}px` : 'auto';
    el.style.bottom = under ? 'auto' : `${window.innerHeight - at.top + GAP}px`;
    el.style.left = `${at.left}px`;
    el.style.width = `${at.width}px`;
    el.style.maxHeight = `${Math.min(MAX_HEIGHT, under ? below : above)}px`;
    // Older browsers show it as an ordinary panel.
    if (el.showPopover) el.showPopover();
    else el.removeAttribute('popover');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onMove = (e: Event) => {
      if (!(e.target instanceof Node && panel.current?.contains(e.target))) setOpen(false);
    };
    // On `window`, ahead of the dialog, which would otherwise close with the list.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) panel.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  // Nothing saved yet, or no access: the form works by typing, as before.
  if (!items.length) return null;

  const show = () => {
    setActive(0);
    setOpen(true);
  };
  const pick = (item: Item) => {
    onPick(item);
    setText('');
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((active + step + found.length) % Math.max(1, found.length));
    } else if (e.key === 'Enter') {
      // Enter would otherwise submit the form around it.
      e.preventDefault();
      if (open && found[active]) pick(found[active]);
    }
  };
  return (
    <div ref={box} className="relative w-full sm:w-[28rem]">
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        role="combobox"
        aria-label={TEXT[group].label}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && found[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={`${TEXT[group].label}: search name, metal or size`}
        className="pl-8 pr-8"
        value={text}
        onClick={() => (open ? undefined : show())}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          setText(e.target.value);
          show();
        }}
      />
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      {open ? (
        <div
          ref={panel}
          id={listId}
          popover="manual"
          role="listbox"
          aria-label="Saved items"
          // Keeps the cursor in the box, so a click on the list or its scroll bar does not close it.
          onMouseDown={(e) => e.preventDefault()}
          className="fixed inset-auto m-0 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay"
        >
          {found.map((item, i) => (
            <div
              key={item.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => (i === active ? undefined : setActive(i))}
              onClick={() => pick(item)}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5',
                i === active && 'bg-muted',
              )}
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium">{item.name}</span>
                <span className="block text-xs text-muted-foreground">{detailsOf(item)}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{kindOf(item)}</span>
            </div>
          ))}
          {found.length ? null : <p className="px-2.5 py-2 text-sm text-muted-foreground">{TEXT[group].none}</p>}
        </div>
      ) : null}
    </div>
  );
}
