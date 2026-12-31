import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import type { PermissionKey, SearchHit, SearchKind } from '@akshar/shared';
import { useAuth } from '../../hooks/use-auth';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { cn } from '../../lib/utils';
import { searchService } from '../../services/search.service';
import { Button } from '../ui/button';

const MIN_LENGTH = 2;
const NEEDS: PermissionKey[] = [
  'planning.view',
  'sales.view',
  'purchase.view',
  'stock.view',
  'invoices.view',
  'production.view',
];

/** `page`: records without a page of their own are opened as a filtered list. */
const KINDS: Record<SearchKind, { label: string; list: string; page: boolean }> = {
  work_orders: { label: 'Work orders', list: '/work-orders', page: true },
  sales_orders: { label: 'Sales orders', list: '/sales-orders', page: true },
  customers: { label: 'Customers', list: '/customers', page: false },
  items: { label: 'Finish products', list: '/items', page: false },
  materials: { label: 'Raw materials', list: '/item-master', page: false },
  purchase_orders: { label: 'Purchase orders', list: '/purchase-orders', page: true },
  suppliers: { label: 'Suppliers', list: '/suppliers', page: false },
  invoices: { label: 'Tax invoices', list: '/invoices', page: true },
  job_cards: { label: 'Job cards', list: '/job-cards', page: true },
  goods_receipts: { label: 'Goods receipts', list: '/goods-receipts', page: true },
  stock: { label: 'Material stock', list: '/stock', page: true },
};
const listOf = (kind: SearchKind, q: string) =>
  `${KINDS[kind].list}?${new URLSearchParams({ ...(kind === 'invoices' ? { view: 'issued' } : {}), q })}`;
const urlOf = (kind: SearchKind, hit: SearchHit) =>
  KINDS[kind].page ? `${KINDS[kind].list}/${hit.id}` : listOf(kind, hit.title);

/** Finds any record from any page. Arrow keys move through the results, Enter opens one. */
export function GlobalSearch() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [isOpen, setOpen] = useState(false);
  /** Phones show a button, which opens the box over the bar. */
  const [onPhone, setOnPhone] = useState(false);
  const [active, setActive] = useState(0);
  /** Enter was pressed before the results were there. */
  const [openFirst, setOpenFirst] = useState(false);

  const term = text.trim();
  const debounced = useDebouncedValue(term, 250);
  const isLongEnough = term.length >= MIN_LENGTH;
  const results = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => searchService.find(debounced),
    enabled: isOpen && debounced.length >= MIN_LENGTH,
  });
  const isCurrent = debounced === term && !results.isFetching;
  const groups = isLongEnough ? (results.data ?? []) : [];
  const options = groups.flatMap((g) => [
    ...g.hits.map((hit) => ({ key: hit.id, kind: g.kind, hit, to: urlOf(g.kind, hit) })),
    ...(g.total > g.hits.length ? [{ key: g.kind, kind: g.kind, hit: null, to: listOf(g.kind, debounced) }] : []),
  ]);

  const close = () => {
    setOpen(false);
    setOnPhone(false);
    setOpenFirst(false);
  };
  const leave = () => {
    close();
    setText('');
    input.current?.blur();
  };
  const first = options[0]?.to;

  useEffect(() => setActive(0), [debounced]);
  useEffect(() => {
    if (!openFirst || !isCurrent) return;
    setOpenFirst(false);
    if (!first) return;
    navigate(first);
    leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `leave` and `navigate` only act, they decide nothing here
  }, [openFirst, isCurrent, first]);
  useEffect(() => {
    if (onPhone) input.current?.focus();
  }, [onPhone]);
  useEffect(() => {
    if (isOpen) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, active, id]);

  if (!NEEDS.some((p) => can(p))) return null;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (text) setText('');
      else leave();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (options.length > 0) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Enter' && isLongEnough) {
      e.preventDefault();
      setOpen(true);
      const chosen = options[active];
      if (!isCurrent) setOpenFirst(true);
      else if (chosen) {
        navigate(chosen.to);
        leave();
      }
    }
  };
  const onBlur = (e: FocusEvent) => {
    if (!box.current?.contains(e.relatedTarget)) close();
  };

  const showPanel = isOpen && isLongEnough;
  const message = !isCurrent
    ? 'Searching…'
    : results.isError
      ? 'The search did not work. Try again.'
      : options.length === 0
        ? `Nothing found for “${term}”`
        : '';

  return (
    <>
      <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Search" onClick={() => setOnPhone(true)}>
        <Search aria-hidden="true" />
      </Button>
      <div
        ref={box}
        role="search"
        onBlur={onBlur}
        className={cn(
          'sm:relative sm:block sm:w-full sm:max-w-xs lg:max-w-sm',
          onPhone ? 'absolute inset-x-0 top-0 z-10 flex h-14 items-center bg-card px-3 sm:h-auto sm:px-0' : 'hidden',
        )}
      >
        <div className="relative w-full">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            ref={input}
            type="text"
            role="combobox"
            autoComplete="off"
            maxLength={100}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
              setOpenFirst(false);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Find a work order, part, customer or PO"
            aria-label="Search the ERP"
            aria-expanded={showPanel}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={showPanel && options.length > 0 ? `${id}-${active}` : undefined}
            className="h-8 w-full rounded-lg border border-input bg-card pl-8 pr-8 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
          />
          {text || onPhone ? (
            <button
              type="button"
              aria-label={text ? 'Clear search' : 'Close search'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!text) return leave();
                setText('');
                input.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {showPanel ? (
          <div
            // Keeps the focus in the box while the mouse scrolls or picks.
            onMouseDown={(e) => e.preventDefault()}
            className="absolute inset-x-2 top-full z-50 mt-1 max-h-[min(70vh,32rem)] overflow-y-auto rounded-lg border border-border bg-card py-1 shadow-lg sm:left-auto sm:right-0 sm:w-[28rem]"
          >
            <p role="status" className={message ? 'px-3 py-2 text-sm text-muted-foreground' : 'sr-only'}>
              {message || `${groups.reduce((n, g) => n + g.total, 0)} results`}
            </p>
            <div id={`${id}-list`} role="listbox" aria-label="Search results" className={isCurrent ? '' : 'opacity-60'}>
              {groups.map((g) => (
                <div key={g.kind} role="group" aria-label={KINDS[g.kind].label}>
                  <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground" aria-hidden="true">
                    {KINDS[g.kind].label}
                  </p>
                  {options.map((o, i) =>
                    o.kind === g.kind ? (
                      <Link
                        key={o.key}
                        id={`${id}-${i}`}
                        role="option"
                        aria-selected={i === active}
                        tabIndex={-1}
                        to={o.to}
                        onClick={(e) => {
                          // Opened in another tab, the results stay for the next one.
                          if (!e.ctrlKey && !e.metaKey && !e.shiftKey) leave();
                        }}
                        onMouseMove={() => setActive(i)}
                        className={cn('block px-3 py-1.5', i === active && 'bg-muted')}
                      >
                        {o.hit ? (
                          <>
                            <span className="block truncate text-sm font-medium text-foreground">{o.hit.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">{o.hit.detail}</span>
                          </>
                        ) : (
                          <span className="text-xs font-medium text-primary">See all {g.total}</span>
                        )}
                      </Link>
                    ) : null,
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
