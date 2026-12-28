/**
 * Production route vocabulary, taken from the Process Route Card (F/PRD/04).
 * A route is an ordered list of stages; each stage has one of these types.
 */
export const STAGE_TYPES = ['cutting', 'turning', 'milling', 'outsource', 'other', 'inspection', 'dispatch'] as const;
export type StageType = (typeof STAGE_TYPES)[number];

export const STAGE_TYPE_LABELS: Record<StageType, string> = {
  cutting: 'Cutting',
  turning: 'Turning',
  milling: 'Milling',
  outsource: 'Outsource',
  other: 'Other',
  inspection: 'Inspection',
  dispatch: 'Dispatch',
};

/** Days a job may sit in a stage before it is flagged as stuck. Editable per stage in the app. */
export const DEFAULT_STAGE_LIMITS: Record<StageType, number> = {
  cutting: 2,
  turning: 3,
  milling: 3,
  outsource: 7,
  other: 2,
  inspection: 2,
  dispatch: 1,
};

export const DEFAULT_ROUTE: readonly StageType[] = [
  'cutting',
  'turning',
  'turning',
  'milling',
  'milling',
  'inspection',
  'dispatch',
];

/** Stages done on the shop's own machines. Only these get job cards; the others are recorded on the work order. */
export const JOB_CARD_STAGES: readonly StageType[] = ['cutting', 'turning', 'milling', 'other'];

/**
 * Worked out, never stored: running once production is logged; completed when the pieces are made, someone closed
 * the card, or its stage is complete; cancelled with the card or its work order.
 */
export const JOB_CARD_STATUSES = ['issued', 'running', 'completed', 'cancelled'] as const;
export type JobCardStatus = (typeof JOB_CARD_STATUSES)[number];

export const MAX_ROUTE_STAGES = 20;

export const HOLD_REASONS = {
  material: 'Material not available',
  machine: 'Machine breakdown',
  operator: 'No operator',
  tooling: 'Tooling or setting pending',
  drawing: 'Drawing or specification query',
  quality: 'Quality issue or rework',
  vendor: 'Vendor delay',
  customer: 'Customer hold',
  other: 'Other',
} as const;
export type HoldReason = keyof typeof HOLD_REASONS;
export const HOLD_REASON_KEYS = Object.keys(HOLD_REASONS) as [HoldReason, ...HoldReason[]];

/**
 * Where a work order stands, derived from its current stage:
 *  - stuck: longer in the stage than its limit allows
 *  - on_hold: someone stopped it and gave a reason
 *  - running: started, within the limit
 *  - waiting: ready for the stage but not started, within the limit
 */
export const JOB_STATES = ['stuck', 'on_hold', 'running', 'waiting', 'completed', 'cancelled'] as const;
export type JobState = (typeof JOB_STATES)[number];

/** Names stages the way the route card does: Turning-1, Turning-2 … and a suffix only on other repeats. */
export function nameRoute(route: readonly StageType[]): Array<{ type: StageType; name: string }> {
  const seen = new Map<StageType, number>();
  return route.map((type) => {
    const n = (seen.get(type) ?? 0) + 1;
    seen.set(type, n);
    const numbered = type === 'turning' || type === 'milling' || n > 1;
    return { type, name: numbered ? `${STAGE_TYPE_LABELS[type]}-${n}` : STAGE_TYPE_LABELS[type] };
  });
}
