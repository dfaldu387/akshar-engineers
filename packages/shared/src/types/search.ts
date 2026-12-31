/** What the search of the top bar looks through, in the order it is shown. */
export const SEARCH_KINDS = [
  'work_orders',
  'sales_orders',
  'customers',
  'items',
  'materials',
  'purchase_orders',
  'suppliers',
  'invoices',
  'job_cards',
  'goods_receipts',
  'stock',
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export interface SearchHit {
  id: string;
  title: string;
  detail: string;
}

/** Only kinds with a match are sent, and only those the person may see. */
export interface SearchGroup {
  kind: SearchKind;
  /** All matches, of which `hits` are the first few. */
  total: number;
  hits: SearchHit[];
}
