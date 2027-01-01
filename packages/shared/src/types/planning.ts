import type { PartCategory, RejectionReason } from '../constants/erp.js';
import type { HoldReason, JobState, StageType } from '../constants/planning.js';

export type StageStatus = 'pending' | 'in_progress' | 'on_hold' | 'done';

/** One line of the planning board or register. All dates are YYYY-MM-DD. */
export interface WorkOrderListItem {
  id: string;
  woNo: string;
  customerCode: string;
  partName: string;
  metal: string;
  poNo: string | null;
  orderQty: number;
  jobQty: number;
  deliveryDate: string | null;
  /** Past its delivery date and not dispatched. */
  isOverdue: boolean;
  state: JobState;
  stagesTotal: number;
  stagesDone: number;
  /** Null once every stage is done. */
  current: {
    stageId: string;
    type: StageType;
    name: string;
    status: StageStatus;
    machineNo: string | null;
    operatorName: string | null;
    vendorName: string | null;
    since: string;
    days: number;
    allowedDays: number;
    /** Good pieces that reached this stage. */
    qty: number;
    holdReason: HoldReason | null;
    holdNote: string | null;
  } | null;
}

export interface WorkOrderStage {
  id: string;
  sequence: number;
  type: StageType;
  name: string;
  status: StageStatus;
  machineNo: string | null;
  operatorName: string | null;
  vendorName: string | null;
  cycleTimeSec: number | null;
  startedOn: string | null;
  completedOn: string | null;
  receivedQty: number | null;
  rejectedQty: number | null;
  totalTimeMin: number | null;
  /** Rejected pieces by cause; null when none were rejected or the split was not recorded. */
  rejections: Partial<Record<RejectionReason, number>> | null;
  /** (cycle time × received) ÷ total time, as printed on the route card. */
  efficiency: number | null;
  note: string | null;
  holdReason: HoldReason | null;
  holdNote: string | null;
  heldOn: string | null;
}

export interface WorkOrderDetail extends WorkOrderListItem {
  category: PartCategory;
  /** The sales order this card was raised from, if any. */
  salesOrder: { id: string; orderNo: string } | null;
  poDate: string | null;
  cardDate: string;
  partCode: string | null;
  customerPartCode: string | null;
  drawingNo: string | null;
  drawingRev: string | null;
  rmSize: string | null;
  rawWeight: number | null;
  finishWeight: number | null;
  materialDescription: string | null;
  batchNo: string | null;
  heatNo: string | null;
  issuedKg: number | null;
  issuedNos: number | null;
  /** Issues and returns recorded from stock. While there are any, the issued material above is worked out from them. */
  materialIssues: Array<{ id: string; issueNo: string; issuedOn: string; kind: 'issue' | 'return' }>;
  /** Typed by hand; printed in the marking box of the route card. */
  marking: string | null;
  remarks: string | null;
  createdBy: string | null;
  createdAt: string;
  stages: WorkOrderStage[];
  history: Array<{
    id: string;
    action: string;
    actorName: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

export interface PlanningStageSummary {
  type: StageType;
  allowedDays: number;
  jobs: number;
  stuck: number;
  onHold: number;
  pieces: number;
  /** Longest wait in days among jobs in this stage. */
  oldestDays: number;
}

export interface PlanningBoard {
  /** The shop's date (IST) that all day counts are measured to. */
  asOf: string;
  summary: { open: number; stuck: number; onHold: number; running: number; waiting: number; overdue: number };
  stages: PlanningStageSummary[];
  jobs: WorkOrderListItem[];
}
