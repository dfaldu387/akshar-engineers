import type { Request } from 'express';
import {
  ITEM_TYPE_LABELS,
  SEARCH_KINDS,
  type ItemGroup,
  type PermissionKey,
  type SearchGroup,
  type SearchHit,
  type SearchKind,
} from '@akshar/shared';
import { actorHas } from '../../middleware/authorize.js';
import { invoicesService } from '../invoices/invoices.service.js';
import { itemsService } from '../items/items.service.js';
import { partiesService } from '../parties/parties.service.js';
import { planningService } from '../planning/planning.service.js';
import { jobCardsService } from '../production/job-cards.service.js';
import { purchaseService } from '../purchase/purchase.service.js';
import { salesService } from '../sales/sales.service.js';
import { stockService } from '../stock/stock.service.js';

const SHOWN = 4;
/** Enough to bring an exact number to the top when many longer ones contain it. */
const LOOKED_AT = 50;

interface Query {
  search: string;
  page: number;
  pageSize: number;
}
interface Source {
  needs: PermissionKey;
  find: (q: Query, req: Request) => Promise<{ total: number; hits: Hit[] }>;
}
/** `code`: another short name people type. */
type Hit = SearchHit & { code?: string | null };

const text = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(' · ');
const hits = <T extends { id: string }>(
  list: { items: T[]; meta: { total: number } },
  hit: (row: T) => Omit<Hit, 'id'>,
) => ({ total: list.meta.total, hits: list.items.map((row) => ({ id: row.id, ...hit(row) })) });

const itemsIn = (group: ItemGroup): Source => ({
  needs: 'stock.view',
  find: async (q) =>
    hits(await itemsService.list({ ...q, group, includeInactive: false }), (i) => ({
      title: i.name,
      detail: text(group === 'product' && ITEM_TYPE_LABELS[i.type], i.metal, i.size, i.code),
      code: i.code,
    })),
});

/** The lists of the pages do the searching, so "see all" always shows the same records. */
const SOURCES: Record<SearchKind, Source> = {
  work_orders: {
    needs: 'planning.view',
    find: async (q) =>
      hits(await planningService.list(q), (w) => ({
        title: w.woNo,
        detail: text(w.customerCode, w.partName, w.metal, w.poNo && `PO ${w.poNo}`),
      })),
  },
  sales_orders: {
    needs: 'sales.view',
    find: async (q) =>
      hits(await salesService.list({ ...q, overdue: false }), (o) => ({
        title: o.number,
        detail: text(o.partyName, o.reference && `PO ${o.reference}`),
        code: o.reference,
      })),
  },
  customers: {
    needs: 'sales.view',
    find: async (q) =>
      hits(await partiesService.list('customer', { ...q, includeInactive: false }), (p) => ({
        title: p.name,
        detail: text(p.code, p.city),
        code: p.code,
      })),
  },
  items: itemsIn('product'),
  materials: itemsIn('material'),
  purchase_orders: {
    needs: 'purchase.view',
    find: async (q) =>
      hits(await purchaseService.list({ ...q, overdue: false }), (o) => ({
        title: o.number,
        detail: text(o.partyName, o.reference),
      })),
  },
  suppliers: {
    needs: 'purchase.view',
    find: async (q) =>
      hits(await partiesService.list('supplier', { ...q, includeInactive: false }), (p) => ({
        title: p.name,
        detail: text(p.code, p.gstin),
        code: p.code,
      })),
  },
  invoices: {
    needs: 'invoices.view',
    find: async (q) =>
      hits(await invoicesService.list(q), (i) => ({
        title: i.invoiceNo,
        detail: text(i.customerName, i.isCancelled && 'Cancelled'),
      })),
  },
  job_cards: {
    needs: 'production.view',
    find: async (q) =>
      hits(await jobCardsService.list(q), (c) => ({
        title: c.cardNo,
        detail: text(c.woNo, c.partName, c.stageName, c.machineCode),
      })),
  },
  goods_receipts: {
    needs: 'purchase.view',
    find: async (q) =>
      hits(await purchaseService.listReceipts(q), (r) => ({ title: r.grnNo, detail: text(r.supplierName) })),
  },
  stock: {
    needs: 'stock.view',
    find: async (q, req) => {
      const { data, meta } = await stockService.list({ ...q, includeEmpty: false }, req);
      return hits({ items: data.items, meta }, (s) => ({
        title: s.description,
        detail: text(
          s.metal,
          s.size,
          s.heatNo && `Heat ${s.heatNo}`,
          s.receipt?.grnNo,
          s.balanceKg ? `${s.balanceKg} kg` : !!s.balanceNos && `${s.balanceNos} nos`,
        ),
        code: s.heatNo,
      }));
    },
  },
};

/** 0 the very thing that was typed, 1 starts with it, 2 contains it. */
function distance({ title, code }: Hit, typed: string): number {
  const names = [title, code ?? ''].map((n) => n.toLowerCase());
  if (names.includes(typed)) return 0;
  return names.some((n) => n.startsWith(typed)) ? 1 : 2;
}

export const searchService = {
  async find(search: string, req: Request): Promise<SearchGroup[]> {
    const typed = search.toLowerCase();
    const groups = await Promise.all(
      SEARCH_KINDS.filter((kind) => actorHas(req, SOURCES[kind].needs)).map(async (kind) => {
        const found = await SOURCES[kind].find({ search, page: 1, pageSize: LOOKED_AT }, req);
        const near = found.hits.map((hit) => ({ hit, d: distance(hit, typed) })).sort((a, b) => a.d - b.d);
        return {
          kind,
          total: found.total,
          best: near[0]?.d ?? 3,
          hits: near.slice(0, SHOWN).map(({ hit: { id, title, detail } }) => ({ id, title, detail })),
        };
      }),
    );
    // An exact match comes first, whatever kind of record it is.
    return groups
      .filter((g) => g.total > 0)
      .sort((a, b) => Number(a.best > 0) - Number(b.best > 0))
      .map(({ best: _best, ...g }) => g);
  },
};
