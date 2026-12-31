import type {
  JobState,
  PaginationMeta,
  PlanningBoard,
  StageActionInput,
  StageLimitsInput,
  StageType,
  WorkOrderCreateInput,
  WorkOrderDetail,
  WorkOrderListItem,
  WorkOrderUpdateInput,
} from '@akshar/shared';
import { api } from '../lib/api';

export const PLANNING_KEY = ['planning'] as const;

export interface WorkOrderListParams {
  page: number;
  pageSize: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  search?: string;
  state?: JobState | 'open' | '';
  stage?: StageType | '';
}

export const planningService = {
  board: () => api.get<PlanningBoard>('/planning/board'),
  setLimits: (input: StageLimitsInput) => api.put<{ saved: true }>('/planning/stage-limits', input),
  list: (params: WorkOrderListParams) =>
    api.get<WorkOrderListItem[]>('/work-orders', params) as Promise<{
      data: WorkOrderListItem[];
      meta: PaginationMeta;
    }>,
  get: (id: string) => api.get<WorkOrderDetail>(`/work-orders/${id}`),
  create: (input: WorkOrderCreateInput) => api.post<WorkOrderDetail>('/work-orders', input),
  update: (id: string, input: WorkOrderUpdateInput) => api.put<WorkOrderDetail>(`/work-orders/${id}`, input),
  cancel: (id: string) => api.post<WorkOrderDetail>(`/work-orders/${id}/cancel`),
  act: (id: string, stageId: string, input: StageActionInput) =>
    api.post<WorkOrderDetail>(`/work-orders/${id}/stages/${stageId}/actions`, input),
};
