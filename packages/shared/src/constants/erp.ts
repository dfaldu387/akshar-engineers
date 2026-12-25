/** Printed on every document, copied from the company's own purchase order and order acceptance. */
export const COMPANY = {
  name: 'AKSHAR ENGINEERS',
  address: [
    'Plot No.2 & 3, Survey No. : 374 P/2, Shreenathji Ind. Zone,',
    'Rajkot-Gondal Highway, Ribda - 360311, Rajkot, Gujarat, India',
  ],
  phone: '+91 8488098198',
  email: 'info@aksharengineers.co.in',
  purchaseEmail: 'ppc@aksharengineers.co.in',
  website: 'www.aksharengineers.co.in',
  gstin: '24ABIFA8867G1Z5',
  /** GST state code. Orders within this state carry CGST + SGST, all others IGST. */
  stateCode: '24',
} as const;

export const GST_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '96': 'Outside India',
  '97': 'Other Territory',
};

export const ORDER_STATUSES = ['open', 'partial', 'completed', 'closed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** How a purchase was placed ("Mode of Purchase" in F/PUR/02). */
export const ORDER_MODES = { po: 'Written PO', whatsapp: 'WhatsApp', phone: 'Phone', email: 'Email' } as const;
export type OrderMode = keyof typeof ORDER_MODES;
export const ORDER_MODE_KEYS = Object.keys(ORDER_MODES) as [OrderMode, ...OrderMode[]];

export const RATE_BASES = { kg: 'per kg', nos: 'per piece' } as const;
export type RateBasis = keyof typeof RATE_BASES;

export const PART_CATEGORIES = ['ball', 'stem', 'other'] as const;
export type PartCategory = (typeof PART_CATEGORIES)[number];

/** Columns of the Monthly Rejection Register (F/QC/07). */
export const REJECTION_REASONS = ['sl', 'crack', 'turning', 'milling', 'other', 'material'] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];
export const REJECTION_REASON_LABELS: Record<RejectionReason, string> = {
  sl: 'SL',
  crack: 'Crack',
  turning: 'Turning',
  milling: 'Milling',
  other: 'Other',
  material: 'Casting / material / outsource',
};
/** Cause assumed when pieces are rejected at a stage and no split is given. */
export function defaultRejectionReason(stageType: string): RejectionReason {
  if (stageType === 'turning' || stageType === 'milling') return stageType;
  return stageType === 'outsource' ? 'material' : 'other';
}

export const MACHINE_PROCESSES = ['cutting', 'turning', 'milling', 'slotting'] as const;
export type MachineProcess = (typeof MACHINE_PROCESSES)[number];

export const REPORTS = ['sales', 'invoices', 'purchase', 'issues', 'production', 'rejections'] as const;
export type ReportKey = (typeof REPORTS)[number];
