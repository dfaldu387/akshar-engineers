import type {
  DispatchInput,
  ExternalInvoiceInput,
  GoodsReceiptDetail,
  GoodsReceiptInput,
  GoodsReceiptListItem,
  InvoiceDetail,
  InvoiceInput,
  InvoiceListItem,
  IssueJob,
  JobCardDetail,
  JobCardInput,
  JobCardJob,
  JobCardListItem,
  Machine,
  MachineInput,
  MachinePlanInput,
  MachinePlanItem,
  Item,
  ItemGroup,
  ItemInput,
  MaterialIssueDetail,
  MaterialIssueInput,
  MaterialIssueListItem,
  OpenPurchaseLine,
  OpeningStockInput,
  OrderListItem,
  PaginationMeta,
  Party,
  PartyInput,
  ProductionLogEntry,
  ProductionLogInput,
  ProductionOptions,
  PurchaseOrderDetail,
  PurchaseOrderInput,
  ReportKey,
  SalesOrderDetail,
  SalesOrderInput,
  StockCountInput,
  StockList,
  StockLotDetail,
  UnbilledDispatch,
  WorkOrderChoice,
} from '@akshar/shared';
import { api } from '../lib/api';

type Page<T> = Promise<{ data: T[]; meta: PaginationMeta }>;
export interface ListParams {
  page: number;
  pageSize: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  search?: string;
  status?: string;
  overdue?: boolean;
  includeInactive?: boolean;
  includeEmpty?: boolean;
  machineId?: string;
  workOrderId?: string;
}

export type PartyPath = 'customers' | 'suppliers';
export const partyService = {
  list: (path: PartyPath, params: ListParams) => api.get<Party[]>(`/${path}`, params) as Page<Party>,
  options: async (path: PartyPath) => (await api.get<Party[]>(`/${path}/options`)).data,
  save: (path: PartyPath, id: string | null, input: PartyInput) =>
    id ? api.put<Party>(`/${path}/${id}`, input) : api.post<Party>(`/${path}`, input),
};

export const itemService = {
  list: (params: ListParams & { group: ItemGroup; type?: string; materialKind?: string }) =>
    api.get<Item[]>('/items', params) as Page<Item>,
  options: async () => (await api.get<Item[]>('/items/options')).data,
  save: (id: string | null, input: ItemInput) =>
    id ? api.put<Item>(`/items/${id}`, input) : api.post<Item>('/items', input),
};

export type OrderPath = 'sales-orders' | 'purchase-orders';
export type OrderAction = 'cancel' | 'close' | 'reopen';
export const orderService = {
  list: (path: OrderPath, params: ListParams) => api.get<OrderListItem[]>(`/${path}`, params) as Page<OrderListItem>,
  setState: (path: OrderPath, id: string, action: OrderAction) => api.post<unknown>(`/${path}/${id}/${action}`),
};

export const salesService = {
  get: async (id: string) => (await api.get<SalesOrderDetail>(`/sales-orders/${id}`)).data,
  save: (id: string | null, input: SalesOrderInput) =>
    id ? api.put<SalesOrderDetail>(`/sales-orders/${id}`, input) : api.post<SalesOrderDetail>('/sales-orders', input),
  dispatch: (id: string, input: DispatchInput) => api.post<SalesOrderDetail>(`/sales-orders/${id}/dispatches`, input),
  setRemark: (id: string, lineId: string, remark: string) =>
    api.patch<SalesOrderDetail>(`/sales-orders/${id}/lines/${lineId}`, { remark }),
  removeDispatch: (id: string, dispatchId: string) =>
    api.delete<SalesOrderDetail>(`/sales-orders/${id}/dispatches/${dispatchId}`),
};

export const purchaseService = {
  get: async (id: string) => (await api.get<PurchaseOrderDetail>(`/purchase-orders/${id}`)).data,
  save: (id: string | null, input: PurchaseOrderInput) =>
    id
      ? api.put<PurchaseOrderDetail>(`/purchase-orders/${id}`, input)
      : api.post<PurchaseOrderDetail>('/purchase-orders', input),
  openLines: async (supplierId: string) =>
    (await api.get<OpenPurchaseLine[]>('/purchase-orders/open-lines', { supplierId })).data,
  receipts: (params: ListParams) =>
    api.get<GoodsReceiptListItem[]>('/goods-receipts', params) as Page<GoodsReceiptListItem>,
  receipt: async (id: string) => (await api.get<GoodsReceiptDetail>(`/goods-receipts/${id}`)).data,
  receive: (input: GoodsReceiptInput) => api.post<GoodsReceiptDetail>('/goods-receipts', input),
  cancelReceipt: (id: string) => api.post<GoodsReceiptDetail>(`/goods-receipts/${id}/cancel`),
};

export const stockService = {
  list: (params: ListParams) =>
    api.get<StockList>('/stock', params) as Promise<{ data: StockList; meta: PaginationMeta }>,
  get: async (id: string) => (await api.get<StockLotDetail>(`/stock/${id}`)).data,
  addOpening: (input: OpeningStockInput) => api.post<StockLotDetail>('/stock', input),
  count: (id: string, input: StockCountInput) => api.post<StockLotDetail>(`/stock/${id}/counts`, input),
  issues: (params: ListParams) =>
    api.get<MaterialIssueListItem[]>('/material-issues', params) as Page<MaterialIssueListItem>,
  issue: async (id: string) => (await api.get<MaterialIssueDetail>(`/material-issues/${id}`)).data,
  jobs: async (kind: 'issue' | 'return') => (await api.get<WorkOrderChoice[]>('/material-issues/jobs', { kind })).data,
  job: async (woNo: string) => (await api.get<IssueJob>('/material-issues/job', { woNo })).data,
  saveIssue: (input: MaterialIssueInput) => api.post<MaterialIssueDetail>('/material-issues', input),
  cancelIssue: (id: string) => api.post<MaterialIssueDetail>(`/material-issues/${id}/cancel`),
};

export const invoiceService = {
  list: (params: ListParams) => api.get<InvoiceListItem[]>('/invoices', params) as Page<InvoiceListItem>,
  unbilled: async () => (await api.get<UnbilledDispatch[]>('/invoices/unbilled')).data,
  get: async (id: string) => (await api.get<InvoiceDetail>(`/invoices/${id}`)).data,
  create: (input: InvoiceInput) => api.post<InvoiceDetail>('/invoices', input),
  cancel: (id: string) => api.post<InvoiceDetail>(`/invoices/${id}/cancel`),
  setExternal: (dispatchId: string, input: ExternalInvoiceInput) =>
    api.put<null>(`/invoices/dispatches/${dispatchId}`, input),
};

export type JobCardAction = 'close' | 'reopen' | 'cancel';

export const productionService = {
  options: async () => (await api.get<ProductionOptions>('/production/options')).data,
  saveMachine: (id: string | null, input: MachineInput) =>
    id ? api.put<Machine>(`/production/machines/${id}`, input) : api.post<Machine>('/production/machines', input),
  logs: async (params: { from: string; to: string; machineId?: string }) =>
    (await api.get<ProductionLogEntry[]>('/production/logs', params)).data,
  saveLog: (id: string | null, input: ProductionLogInput) =>
    id
      ? api.put<ProductionLogEntry>(`/production/logs/${id}`, input)
      : api.post<ProductionLogEntry>('/production/logs', input),
  deleteLog: (id: string) => api.delete<unknown>(`/production/logs/${id}`),
  jobCards: (params: ListParams) =>
    api.get<JobCardListItem[]>('/production/job-cards', params) as Page<JobCardListItem>,
  jobCard: async (id: string) => (await api.get<JobCardDetail>(`/production/job-cards/${id}`)).data,
  jobCardJob: async (woNo: string) => (await api.get<JobCardJob>('/production/job-cards/job', { woNo })).data,
  saveJobCard: (id: string | null, input: JobCardInput) =>
    id
      ? api.put<JobCardDetail>(`/production/job-cards/${id}`, input)
      : api.post<JobCardDetail>('/production/job-cards', input),
  setJobCard: (id: string, action: JobCardAction) => api.post<JobCardDetail>(`/production/job-cards/${id}/${action}`),
  plan: async (includeDone: boolean) => (await api.get<MachinePlanItem[]>('/production/plan', { includeDone })).data,
  savePlan: (id: string | null, input: MachinePlanInput) =>
    id ? api.put<unknown>(`/production/plan/${id}`, input) : api.post<unknown>('/production/plan', input),
  deletePlan: (id: string) => api.delete<unknown>(`/production/plan/${id}`),
};

export const reportService = {
  get: async <T>(report: ReportKey, params: { from: string; to: string; pendingOnly?: boolean }) =>
    (await api.get<T>(`/reports/${report}`, params)).data,
};
