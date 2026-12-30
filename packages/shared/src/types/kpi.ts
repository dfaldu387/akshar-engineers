import type { RejectionReason } from '../constants/erp.js';

export const KPI_PERIODS = ['month', 'quarter', 'half', 'year'] as const;
/** This month, the last 3 or 6 months, or the financial year from April. Always whole months up to today. */
export type KpiPeriod = (typeof KPI_PERIODS)[number];

/** A figure of the period and of the same stretch before it. Null when there was nothing to measure. */
export interface KpiFigure {
  value: number | null;
  previous: number | null;
}

/** Business figures. A part is null for people who may not open the pages it comes from. Days are YYYY-MM-DD. */
export interface KpiDashboard {
  period: KpiPeriod;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  sales: {
    orders: KpiFigure;
    value: KpiFigure;
    dispatchedQty: KpiFigure;
    /** Percent of the order lines due in the period that were completely dispatched by their date. */
    onTime: KpiFigure;
    linesDue: number;
    pendingQty: number;
    pendingValue: number;
    pendingOrders: number;
    lateLines: number;
    /** Pending lines whose rate is missing or a placeholder of one rupee: the values above are too low by them. */
    unpricedLines: number;
    trendBy: 'week' | 'month';
    trend: Array<{ start: string; ordered: number; dispatched: number }>;
    customers: Array<{ name: string; pendingQty: number; lateQty: number }>;
    late: Array<{
      lineId: string;
      orderId: string;
      orderNo: string;
      customerName: string;
      partName: string;
      pendingQty: number;
      deliveryDate: string;
      daysLate: number;
    }>;
  } | null;
  quality: {
    jobsDispatched: KpiFigure;
    /** Average days from the route card to the dispatch. */
    leadDays: KpiFigure;
    /** Percent of the pieces of the dispatched jobs. */
    rejection: KpiFigure;
    causes: Array<{ reason: RejectionReason; qty: number }>;
  } | null;
  machines: {
    /** Percent made of what the cycle time allows. */
    efficiency: KpiFigure;
    madeQty: KpiFigure;
    downtimeMin: KpiFigure;
    byMachine: Array<{ name: string; efficiency: number | null; madeQty: number; targetQty: number }>;
  } | null;
  purchase: { receivedValue: KpiFigure; pendingOrders: number; lateOrders: number } | null;
  stock: { kg: number; lots: number; value: number | null } | null;
  invoices: { billed: KpiFigure; unbilledDispatches: number } | null;
}
