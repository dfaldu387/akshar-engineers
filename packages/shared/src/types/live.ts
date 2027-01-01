import type { MachineProcess } from '../constants/erp.js';
import type { ActivityArea } from '../constants/live.js';
import type {
  PlanningBoard,
  PlanningStageSummary,
  WorkOrderDetail,
  WorkOrderListItem,
  WorkOrderStage,
} from './planning.js';

/** A figure of the day and of the day before it. */
export interface DayFigure {
  value: number;
  before: number;
}

export interface LiveStage extends PlanningStageSummary {
  /** Jobs being worked on in this stage. */
  running: number;
  /** Operations completed on the day, and the good pieces they passed on. */
  doneOps: number;
  doneQty: number;
}

export interface LiveMachine {
  code: string;
  /** Null for a machine named on a job but not in the machine list. */
  process: MachineProcess | null;
  /** What stands on the machine now. Empty for a past day. */
  jobs: Array<{
    workOrderId: string;
    woNo: string;
    partName: string;
    stage: string;
    operator: string | null;
    onHold: boolean;
    isStuck: boolean;
    since: string;
  }>;
  /** From the production log of the day; null when nothing was logged. */
  log: {
    madeQty: number;
    targetQty: number;
    rejectedQty: number;
    efficiency: number | null;
    downtimeMin: number;
  } | null;
}

export interface LiveActivity {
  id: string;
  area: ActivityArea;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string | null;
  metadata: Record<string, unknown> | null;
  at: string;
}

/**
 * One day at the company, without prices. A part is null for people who may not open the pages it comes from.
 * Days are YYYY-MM-DD; `asOf` is the moment the figures were read.
 */
export interface LiveDashboard {
  day: string;
  isToday: boolean;
  asOf: string;
  companyName: string;
  process: {
    completed: DayFigure;
    goodQty: DayFigure;
    rejectedQty: DayFigure;
    newJobs: DayFigure;
    trend: Array<{ day: string; good: number; rejected: number }>;
    /** How the floor stands now; null for a past day. */
    now: { summary: PlanningBoard['summary']; stages: LiveStage[]; jobs: WorkOrderListItem[] } | null;
  } | null;
  production: { madeQty: DayFigure; targetQty: number; efficiency: number | null; machines: LiveMachine[] } | null;
  sales: { newOrders: DayFigure; dispatchedQty: DayFigure } | null;
  purchase: { receivedKg: DayFigure } | null;
  store: { issuedKg: DayFigure } | null;
  /** Everything entered in the ERP on the day, latest first, up to LIVE_ACTIVITY_MOST. */
  activity: LiveActivity[];
  activityTotal: number;
  team: Array<{ name: string; entries: number; lastAt: string }>;
}

/** One job with its whole route, for a television: nothing from the order but its number. */
export interface TvJob extends WorkOrderListItem, Pick<WorkOrderDetail, 'cardDate' | 'rmSize' | 'heatNo' | 'issuedKg'> {
  asOf: string;
  orderNo: string | null;
  stages: Array<
    Pick<
      WorkOrderStage,
      | 'id'
      | 'sequence'
      | 'type'
      | 'name'
      | 'status'
      | 'machineNo'
      | 'operatorName'
      | 'vendorName'
      | 'startedOn'
      | 'completedOn'
      | 'receivedQty'
      | 'rejectedQty'
      | 'holdReason'
    > & {
      /** Days from its start until it was done, or until today, counted as on the planning board; null before the job gets here. */
      days: number | null;
      allowedDays: number;
    }
  >;
  history: LiveActivity[];
}

/** A television connected to the live dashboard. */
export interface TvScreen {
  id: string;
  name: string;
  connectedBy: string | null;
  createdAt: string;
  lastSeenAt: string | null;
}
export interface TvPairing {
  /** Typed in the ERP by someone who may connect a screen. */
  code: string;
  /** Known to the television alone. */
  secret: string;
}
