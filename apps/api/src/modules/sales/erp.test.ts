import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  addMinutes,
  financialYear,
  orderTotals,
  planMinutes,
  round2,
  rupeesInWords,
  shiftMinutes,
  type GoodsReceiptDetail,
  type InvoiceDetail,
  type InvoiceRegisterRow,
  type IssueJob,
  type IssueRegisterRow,
  type MachinePlanItem,
  type MaterialIssueDetail,
  type Party,
  type JobCardDetail,
  type JobCardJob,
  type JobCardListItem,
  type ProductionOptions,
  type ProductionReport,
  type PurchaseOrderDetail,
  type PurchaseRegisterRow,
  type RejectionRegisterRow,
  type SalesOrderDetail,
  type SalesRegisterRow,
  type StockList,
  type StockLotDetail,
  type UnbilledDispatch,
  type WorkOrderDetail,
} from '@akshar/shared';
import { db } from '../../database/db.js';
import {
  STRONG_PW,
  TestClient,
  createUser,
  resetDatabase,
  roleIdBySlug,
  superAdminClient,
} from '../../test/helpers.js';

const day = (offset = 0) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const FY = financialYear(day());
const range = `from=${day(-60)}&to=${day()}`;

let sa: TestClient;
const ok = async (p: ReturnType<TestClient['post']>, status = 201) => {
  const res = await p;
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body.data;
};
const paths = (res: { body: { error: { details?: Array<{ path: string }> } } }) =>
  (res.body.error.details ?? []).map((d) => d.path);

const customer = (over = {}): Promise<Party> =>
  ok(
    sa.post('/api/v1/customers', {
      code: 'P1',
      name: 'Pneucon',
      gstin: '27AADCV7316G1Z9',
      stateCode: '27',
      city: 'Thane',
      ...over,
    }),
  );
const supplier = (over = {}): Promise<Party> =>
  ok(sa.post('/api/v1/suppliers', { name: 'Prozen', gstin: '24AAOCP2031K1ZF', stateCode: '24', ...over }));

const LINE_A = {
  partCode: '06810049',
  partName: '25 MM DOUBLE ANTISTATIC STEM',
  size: 'Ø17X52.30',
  metal: 'SS304',
  qty: 100,
  rate: 56,
  unitWeight: 0.1,
  deliveryDate: day(5),
};
const LINE_B = { ...LINE_A, partCode: '06810050', partName: '40 MM DOUBLE ANTISTATIC STEM', rate: 77 };
async function salesOrder(over = {}): Promise<SalesOrderDetail> {
  const c = await customer();
  return ok(
    sa.post('/api/v1/sales-orders', {
      customerId: c.id,
      orderDate: day(-3),
      gstRate: 18,
      lines: [LINE_A, LINE_B],
      ...over,
    }),
  );
}
const BALL = {
  description: '65 MM Solid Ball',
  metal: 'CF8',
  size: 'Ø102XØ60X77',
  qtyNos: 100,
  qtyKg: 224,
  rateBasis: 'kg',
  rate: 405,
  deliveryDate: day(10),
};
async function purchaseOrder(over = {}): Promise<PurchaseOrderDetail> {
  const s = await supplier();
  return ok(
    sa.post('/api/v1/purchase-orders', {
      supplierId: s.id,
      orderDate: day(-5),
      orderMode: 'po',
      gstRate: 18,
      lines: [BALL],
      ...over,
    }),
  );
}
async function workOrder(over = {}): Promise<WorkOrderDetail> {
  return ok(
    sa.post('/api/v1/work-orders', {
      woNo: 'R-1',
      customerCode: 'P1',
      partName: 'STEM',
      category: 'stem',
      metal: 'SS304',
      cardDate: day(),
      orderQty: 100,
      jobQty: 100,
      route: ['turning', 'milling', 'dispatch'],
      ...over,
    }),
  );
}
const finish = (wo: WorkOrderDetail, i: number, receivedQty: number, rejectedQty = 0, extra = {}) =>
  ok(
    sa.post(`/api/v1/work-orders/${wo.id}/stages/${wo.stages[i]!.id}/actions`, {
      action: 'complete',
      completedOn: day(),
      receivedQty,
      rejectedQty,
      ...extra,
    }),
    200,
  ) as Promise<WorkOrderDetail>;

describe('sales, purchase, production and reports', () => {
  beforeAll(async () => {
    await resetDatabase();
    sa = await superAdminClient();
  });
  beforeEach(async () => {
    await db.execute(
      sql`truncate tax_invoices, material_issues, stock_counts, stock_lots, goods_receipt_lines, goods_receipts, purchase_order_lines, purchase_orders, dispatches, production_logs,
          machine_plans, machines, work_order_stages, work_orders, sales_order_lines, sales_orders, parties cascade`,
    );
  });

  describe('calculations', () => {
    it("reproduce the totals on the company's own documents", () => {
      // Purchase order PO/26-27/268, within Gujarat
      expect(orderTotals([224 * 405], 18, '24', '24')).toEqual({
        subTotal: 90720,
        cgst: 8164.8,
        sgst: 8164.8,
        igst: 0,
        roundOff: 0.4,
        grandTotal: 107050,
      });
      expect(rupeesInWords(107050)).toBe('One Lakh Seven Thousand Fifty Only');
      // Order acceptance 1498, to Maharashtra
      expect(orderTotals([5600, 7700], 18, '27', '24')).toMatchObject({
        igst: 2394,
        cgst: 0,
        roundOff: 0,
        grandTotal: 15694,
      });
      expect(rupeesInWords(15694)).toBe('Fifteen Thousand Six Hundred Ninety Four Only');
      expect(round2(1.005)).toBe(1.01);
    });
    it('handle shifts past midnight, plan times and financial years', () => {
      expect(shiftMinutes('20:00', '08:00')).toBe(720);
      // 57 working minutes an hour: 57 pieces at 60 s take one hour, plus 30 min setting
      expect(planMinutes({ qty: 57, cycleTimeSec: 60, settingMin: 30, downtimeMin: 0 })).toBe(90);
      expect(addMinutes('2026-12-31T23:30', 90)).toBe('2027-01-01T01:00');
      expect([financialYear('2026-03-31'), financialYear('2026-04-01'), financialYear('2099-05-01')]).toEqual([
        '25-26',
        '26-27',
        '99-00',
      ]);
    });
  });

  describe('customers and suppliers', () => {
    it('checks the GSTIN against the state and refuses duplicates', async () => {
      await customer();
      const body = { code: 'P2', name: 'Other', stateCode: '24', gstin: '27AADCV7316G1Z9' };
      expect(paths(await sa.post('/api/v1/customers', body))).toEqual(['stateCode']);
      expect(paths(await sa.post('/api/v1/customers', { ...body, gstin: 'ABC' }))).toEqual(['gstin']);
      expect((await sa.post('/api/v1/customers', { code: 'p1', name: 'Third', stateCode: '27' })).status).toBe(409);
      // The same firm may be both a customer and a supplier.
      await supplier({ name: 'Pneucon', gstin: null, stateCode: '27' });
    });
    it('saves the city of a customer and finds it by city, not by details the page does not show', async () => {
      const c = await customer();
      expect(c.city).toBe('Thane');
      expect((await sa.get('/api/v1/customers?search=thane')).body.data).toHaveLength(1);
      expect((await sa.get('/api/v1/customers?search=27AADCV')).body.data).toHaveLength(0);
      const kept = await ok<Party>(sa.put(`/api/v1/customers/${c.id}`, { ...c, city: 'Mumbai' }), 200);
      expect(kept).toMatchObject({ city: 'Mumbai', gstin: '27AADCV7316G1Z9' });
    });
    it('hides inactive ones from order forms but keeps them in the list on request', async () => {
      const c = await customer();
      await ok(sa.put(`/api/v1/customers/${c.id}`, { ...c, isActive: false }), 200);
      expect((await sa.get('/api/v1/customers/options')).body.data).toHaveLength(0);
      expect((await sa.get('/api/v1/customers')).body.data).toHaveLength(0);
      expect((await sa.get('/api/v1/customers?includeInactive=true')).body.data).toHaveLength(1);
    });
  });

  describe('sorting lists by a column', () => {
    const column = async (path: string, field: string) =>
      ((await sa.get(path)).body.data as Array<Record<string, unknown>>).map((r) => r[field]);

    it('counts document numbers as people do, both ways, and falls back to newest first', async () => {
      const { supplier: s } = await purchaseOrder({ poNo: 'PO/26-27/154', orderDate: day(-9) });
      for (const [poNo, back] of [
        ['PO/26-27/8', -7],
        ['PO/26-27/21', -8],
      ] as const)
        await ok(
          sa.post('/api/v1/purchase-orders', {
            supplierId: s.id,
            poNo,
            orderDate: day(back),
            orderMode: 'po',
            gstRate: 18,
            lines: [BALL],
          }),
        );
      const [a, b, c] = ['PO/26-27/8', 'PO/26-27/21', 'PO/26-27/154'];
      const list = '/api/v1/purchase-orders';
      expect(await column(`${list}?sortBy=number&sortDir=asc`, 'number')).toEqual([a, b, c]);
      expect(await column(`${list}?sortBy=number&sortDir=desc`, 'number')).toEqual([c, b, a]);
      expect(await column(`${list}?sortBy=number&pageSize=1&page=2`, 'number')).toEqual([b]);
      expect(await column(`${list}?sortBy=toString`, 'number')).toEqual([a, b, c]);
    });
    it('keeps blanks last whichever way it sorts', async () => {
      for (const [code, city] of [
        ['A1', 'Thane'],
        ['A2', ''],
        ['A3', 'Rajkot'],
      ])
        await ok(sa.post('/api/v1/customers', { code, name: `Firm ${code}`, stateCode: '24', city }));
      expect(await column('/api/v1/customers?sortBy=city&sortDir=asc', 'code')).toEqual(['A3', 'A1', 'A2']);
      expect(await column('/api/v1/customers?sortBy=city&sortDir=desc', 'code')).toEqual(['A1', 'A3', 'A2']);
    });
    it('accepts every heading the pages offer', async () => {
      const headings = {
        'sales-orders': 'number date party reference pending due value status',
        'purchase-orders': 'number date party reference pending due value status',
        customers: 'code name state city',
        suppliers: 'code name gstin state contact',
        'goods-receipts': 'no date supplier po challan invoice nos kg',
        invoices: 'no date customer orders taxable total',
        items: 'name metal size type kind hsn code weight drawing',
        stock: 'material metal batch heat source kg nos value',
        'material-issues': 'no date wo material kg nos',
        'production/job-cards': 'no job operation machine operator made rejected status',
        'work-orders': 'wo part qty stage days status progress delivery',
        users: 'user roles status last created',
        'profile/login-history': 'when result ip',
      };
      const failed: string[] = [];
      for (const [path, keys] of Object.entries(headings))
        for (const key of keys.split(' '))
          for (const dir of ['asc', 'desc']) {
            const res = await sa.get(`/api/v1/${path}?sortBy=${key}&sortDir=${dir}`);
            if (res.status !== 200) failed.push(`${path} ${key}: ${res.status}`);
          }
      expect(failed).toEqual([]);
    });
  });

  describe('sales orders', () => {
    it('numbers orders on from the last one and works out totals', async () => {
      const first = await salesOrder({ orderNo: '1498' });
      expect(first.totals).toMatchObject({ subTotal: 13300, igst: 2394, grandTotal: 15694 });
      expect(first.status).toBe('open');
      const next = await ok(
        sa.post('/api/v1/sales-orders', {
          customerId: first.customer.id,
          orderDate: day(),
          gstRate: 18,
          lines: [LINE_A],
        }),
      );
      expect(next.orderNo).toBe('1499');
      const dup = await sa.post('/api/v1/sales-orders', {
        orderNo: '1498',
        customerId: first.customer.id,
        orderDate: day(),
        gstRate: 18,
        lines: [LINE_A],
      });
      expect(dup.status).toBe(409);
    });

    it('moves from open to partial to completed as goods go out, and back when a dispatch is removed', async () => {
      const so = await salesOrder({ lines: [LINE_A] });
      const url = `/api/v1/sales-orders/${so.id}`;
      const send = (qty: number, over = {}) =>
        sa.post(`${url}/dispatches`, { lineId: so.lines[0]!.id, dispatchedOn: day(), qty, ...over });
      expect(paths(await send(1, { dispatchedOn: day(1) }))).toEqual(['dispatchedOn']);
      expect(paths(await send(1, { dispatchedOn: day(-9) }))).toEqual(['dispatchedOn']);
      expect((await ok(send(40))).status).toBe('partial');
      expect((await sa.post(`${url}/cancel`)).status).toBe(409);
      // More than ordered is allowed: the client's register shows 189 sent against 176.
      const done: SalesOrderDetail = await ok(send(62));
      expect(done).toMatchObject({ status: 'completed', lines: [{ dispatched: 102 }] });
      expect((await ok(sa.delete(`${url}/dispatches/${done.dispatches[1]!.id}`), 200)).status).toBe('partial');
      expect((await ok(sa.post(`${url}/close`), 200)).status).toBe('closed');
      expect((await send(1)).status).toBe(409);
      expect((await ok(sa.post(`${url}/reopen`), 200)).status).toBe('partial');
    });

    it('edits lines but keeps ones already dispatched', async () => {
      const so = await salesOrder();
      const url = `/api/v1/sales-orders/${so.id}`;
      const body = { orderNo: so.orderNo, customerId: so.customer.id, orderDate: so.orderDate, gstRate: 18 };
      await ok(sa.post(`${url}/dispatches`, { lineId: so.lines[0]!.id, dispatchedOn: day(), qty: 10 }));
      expect((await sa.put(url, { ...body, lines: [so.lines[1]] })).status).toBe(409);
      const edited: SalesOrderDetail = await ok(
        sa.put(url, {
          ...body,
          lines: [
            { ...so.lines[0], qty: 120 },
            { ...LINE_B, partName: 'NEW' },
          ],
        }),
        200,
      );
      expect(edited.lines.map((l) => [l.partName, l.qty, l.dispatched])).toEqual([
        [LINE_A.partName, 120, 10],
        ['NEW', 100, 0],
      ]);
    });

    it('flags overdue orders and filters them', async () => {
      const so = await salesOrder({ lines: [{ ...LINE_A, deliveryDate: day(-1) }] });
      const list = await sa.get('/api/v1/sales-orders?overdue=true');
      expect(list.body.data).toEqual([
        expect.objectContaining({ id: so.id, isOverdue: true, pendingLines: 1, value: 5600 }),
      ]);
      expect((await sa.get('/api/v1/sales-orders?status=completed')).body.data).toHaveLength(0);
      expect((await sa.get('/api/v1/sales-orders?search=pneu')).body.meta.total).toBe(1);
    });

    it('records the dispatch when the linked work order is dispatched, and takes it back on reopen', async () => {
      const so = await salesOrder({ lines: [LINE_A] });
      const url = `/api/v1/sales-orders/${so.id}`;
      const wo = await workOrder({ salesOrderLineId: so.lines[0]!.id });
      expect(wo.salesOrder).toEqual({ id: so.id, orderNo: so.orderNo });
      const manual = await sa.post(`${url}/dispatches`, { lineId: so.lines[0]!.id, dispatchedOn: day(), qty: 5 });
      expect(manual.body.error.message).toContain('R-1');
      expect((await sa.post(`${url}/cancel`)).status).toBe(409);
      expect((await sa.post(`${url}/close`)).status).toBe(409);
      await finish(wo, 0, 100, 2);
      await finish(wo, 1, 98);
      await finish(wo, 2, 98);
      const sent: SalesOrderDetail = (await sa.get(url)).body.data;
      expect(sent).toMatchObject({ status: 'partial', dispatches: [{ qty: 98, workOrderNo: 'R-1' }] });
      expect((await sa.delete(`${url}/dispatches/${sent.dispatches[0]!.id}`)).status).toBe(409);
      await ok(sa.post(`/api/v1/work-orders/${wo.id}/stages/${wo.stages[2]!.id}/actions`, { action: 'reopen' }), 200);
      expect((await sa.get(url)).body.data).toMatchObject({ status: 'open', dispatches: [] });
    });

    it('will not raise a work order for a cancelled order', async () => {
      const so = await salesOrder();
      await ok(sa.post(`/api/v1/sales-orders/${so.id}/cancel`), 200);
      const res = await sa.post('/api/v1/work-orders', {
        woNo: 'R-2',
        customerCode: 'P1',
        partName: 'STEM',
        metal: 'SS304',
        cardDate: day(),
        orderQty: 1,
        jobQty: 1,
        route: ['turning', 'dispatch'],
        salesOrderLineId: so.lines[0]!.id,
      });
      expect(res.status).toBe(409);
    });
  });

  describe('remark of an item', () => {
    it('is saved with the order or on its own, and not on a cancelled order', async () => {
      const so = await salesOrder({ lines: [{ ...LINE_A, remark: 'Urgent' }, LINE_B] });
      expect(so.lines.map((l) => l.remark)).toEqual(['Urgent', null]);
      const url = `/api/v1/sales-orders/${so.id}/lines/${so.lines[1]!.id}`;
      const after = await ok(sa.patch(url, { remark: ' With test certificate ' }), 200);
      expect(after.lines.map((l: { remark: string }) => l.remark)).toEqual(['Urgent', 'With test certificate']);
      expect(after.lines[1]).toMatchObject({ qty: 100, rate: 77 });
      expect((await ok(sa.patch(url, { remark: '' }), 200)).lines[1].remark).toBeNull();
      expect((await sa.patch(url, { remark: 'x'.repeat(501) })).status).toBe(400);
      expect((await sa.patch(url.replace(so.lines[1]!.id, so.id), { remark: 'x' })).status).toBe(404);
      await ok(sa.post(`/api/v1/sales-orders/${so.id}/cancel`), 200);
      expect((await sa.patch(url, { remark: 'late' })).status).toBe(409);
    });
  });

  describe('purchase orders and goods receipts', () => {
    const grn = (po: PurchaseOrderDetail, lines: object[], over = {}) =>
      sa.post('/api/v1/goods-receipts', {
        grnDate: day(),
        supplierId: po.supplier.id,
        challanNo: 'PT00474',
        lines,
        ...over,
      });

    it('keeps the invoice date, and takes a receipt without challan or batch', async () => {
      const po = await purchaseOrder();
      const lines = [{ poLineId: po.lines[0]!.id, heatNo: 'C731', qtyNos: 10, qtyKg: 22.4 }];
      const g = await ok(grn(po, lines, { challanNo: undefined, invoiceNo: 'INV-9', invoiceDate: day(-1) }));
      expect(g).toMatchObject({ challanNo: null, invoiceNo: 'INV-9', invoiceDate: day(-1) });
      expect(g.lines[0]).toMatchObject({ heatNo: 'C731', batchNo: null, challanKg: null });
    });

    it('continues the PO series for the financial year', async () => {
      const po = await purchaseOrder({ poNo: `PO/${financialYear(day(-5))}/268` });
      expect(po.totals).toMatchObject({ cgst: 8164.8, sgst: 8164.8, grandTotal: 107050 });
      const next = await ok(
        sa.post('/api/v1/purchase-orders', {
          supplierId: po.supplier.id,
          orderDate: day(-5),
          orderMode: 'whatsapp',
          gstRate: 18,
          lines: [BALL],
        }),
      );
      expect(next.poNo).toBe(`PO/${financialYear(day(-5))}/269`);
      const bad = await sa.post('/api/v1/purchase-orders', {
        supplierId: po.supplier.id,
        orderDate: day(),
        orderMode: 'po',
        gstRate: 18,
        lines: [{ ...BALL, qtyKg: '' }],
      });
      expect(paths(bad)).toEqual(['lines.0.qtyKg']);
    });

    it('keeps an HSN code for each item', async () => {
      const lines = [{ ...BALL, hsnCode: '73251000' }, { ...BALL, hsnCode: '722220' }, BALL];
      const po = await purchaseOrder({ lines });
      expect(po.lines.map((l) => l.hsnCode)).toEqual(['73251000', '722220', null]);
      const bad = await sa.post('/api/v1/purchase-orders', {
        supplierId: po.supplier.id,
        orderDate: day(),
        orderMode: 'po',
        gstRate: 18,
        lines: [{ ...BALL, hsnCode: '12' }],
      });
      expect(paths(bad)).toEqual(['lines.0.hsnCode']);
    });

    it('receives in batches, tracks what is pending, and undoes a cancelled receipt', async () => {
      const po = await purchaseOrder();
      const line = { poLineId: po.lines[0]!.id };
      expect(paths(await grn(po, [{ ...line, qtyNos: 10 }]))).toEqual(['lines.0.qtyKg']);
      const first: GoodsReceiptDetail = await ok(
        grn(po, [
          { ...line, batchNo: 'BK-114', qtyNos: 60, qtyKg: 134 },
          { ...line, batchNo: 'BK-115', qtyNos: 20, qtyKg: 45 },
        ]),
      );
      expect(first.grnNo).toBe(`GRN/${FY}/1`);
      const url = `/api/v1/purchase-orders/${po.id}`;
      expect((await sa.get(url)).body.data).toMatchObject({
        status: 'partial',
        lines: [{ receivedNos: 80, receivedKg: 179 }],
        receipts: [{ grnNo: first.grnNo }],
      });
      expect((await sa.get(`/api/v1/purchase-orders/open-lines?supplierId=${po.supplier.id}`)).body.data).toHaveLength(
        1,
      );
      expect((await sa.post(`${url}/cancel`)).status).toBe(409);
      await ok(grn(po, [{ ...line, heatNo: 'A055B', qtyNos: 20, qtyKg: 45 }]));
      expect((await sa.get(url)).body.data.status).toBe('completed');
      expect((await sa.get('/api/v1/goods-receipts?search=a055')).body.data).toHaveLength(1);
      await ok(sa.post(`/api/v1/goods-receipts/${first.id}/cancel`), 200);
      expect((await sa.get(url)).body.data).toMatchObject({ status: 'partial', lines: [{ receivedNos: 20 }] });
    });

    it("refuses goods on a closed order or another supplier's order", async () => {
      const po = await purchaseOrder();
      const other = await supplier({ name: 'Laxcon', gstin: null });
      const lines = [{ poLineId: po.lines[0]!.id, qtyKg: 10 }];
      expect(paths(await grn(po, lines, { supplierId: other.id }))).toEqual(['lines.0.poLineId']);
      await ok(sa.post(`/api/v1/purchase-orders/${po.id}/close`), 200);
      expect(paths(await grn(po, lines))).toEqual(['lines.0.poLineId']);
    });
  });

  describe('production floor', () => {
    const LOG = {
      logDate: day(),
      operatorName: 'vikash',
      woNo: 'r-1',
      setup: '1',
      cycleTimeSec: 60,
      startTime: '08:00',
      endTime: '18:00',
      actualQty: 432,
      rejectedQty: 2,
      settingMin: 60,
      downtimeMin: 60,
      downtimeReason: 'Power cut',
    };

    it('works out target and efficiency, and checks the entry', async () => {
      const m = await ok(sa.post('/api/v1/production/machines', { code: 't-17', process: 'turning' }));
      await workOrder();
      const entry = await ok(sa.post('/api/v1/production/logs', { ...LOG, machineId: m.id }));
      expect(entry).toMatchObject({
        machineCode: 'T-17',
        operatorName: 'VIKASH',
        totalMin: 600,
        targetQty: 480,
        efficiency: 90,
        startTime: '08:00',
      });
      expect(paths(await sa.post('/api/v1/production/logs', { ...LOG, machineId: m.id, woNo: 'NOPE' }))).toEqual([
        'woNo',
      ]);
      expect(paths(await sa.post('/api/v1/production/logs', { ...LOG, machineId: m.id, downtimeReason: '' }))).toEqual([
        'downtimeReason',
      ]);
      expect(paths(await sa.post('/api/v1/production/logs', { ...LOG, machineId: m.id, settingMin: 600 }))).toEqual([
        'downtimeMin',
      ]);
      const fixed = await ok(
        sa.put(`/api/v1/production/logs/${entry.id}`, { ...LOG, machineId: m.id, actualQty: 480 }),
        200,
      );
      expect(fixed.efficiency).toBe(100);
      await ok(sa.delete(`/api/v1/production/logs/${entry.id}`), 200);
      expect((await sa.get(`/api/v1/production/logs?${range}`)).body.data).toHaveLength(0);
    });

    it('issues job cards and follows them through the production log', async () => {
      const m = await ok(sa.post('/api/v1/production/machines', { code: 'T-17', process: 'turning' }));
      const wo = await workOrder();
      const JC = '/api/v1/production/job-cards';
      const job: JobCardJob = (await sa.get(`${JC}/job?woNo=r-1`)).body.data;
      // Inspection and dispatch are recorded on the work order itself.
      expect(job.stages.every((s) => ['cutting', 'turning', 'milling', 'other'].includes(s.type))).toBe(true);
      const stage = job.stages[0]!;
      const inspection = wo.stages.find((s: { type: string }) => s.type === 'inspection');
      const card = {
        stageId: stage.id,
        issuedOn: day(),
        machineId: m.id,
        operatorName: 'vikash',
        setup: '1',
        qty: job.jobQty - 1,
        cycleTimeSec: 60,
        instructions: 'Check the bore',
      };
      if (inspection) expect(paths(await sa.post(JC, { ...card, stageId: inspection.id }))).toEqual(['stageId']);
      expect(paths(await sa.post(JC, { ...card, qty: job.jobQty + 1 }))).toEqual(['qty']);
      const first = await ok(sa.post(JC, card));
      expect(first).toMatchObject({ status: 'issued', operatorName: 'VIKASH', woNo: 'R-1', madeQty: 0 });
      expect(first.cardNo).toMatch(/^JC\/\d\d-\d\d\/1$/);
      // One piece is left in this setup; another setup works on all of them again. Two people at once cannot both take it.
      expect(paths(await sa.post(JC, { ...card, qty: 2 }))).toEqual(['qty']);
      const race = await Promise.all([sa.post(JC, { ...card, qty: 1 }), sa.post(JC, { ...card, qty: 1 })]);
      expect(race.map((r) => r.status).sort()).toEqual([201, 400]);
      const second = race.find((r) => r.status === 201)!.body.data;
      await ok(sa.post(JC, { ...card, setup: '2', qty: job.jobQty }));

      const log = { ...LOG, machineId: m.id, jobCardId: first.id, actualQty: 1, rejectedQty: 1 };
      const entry = await ok(sa.post('/api/v1/production/logs', log));
      expect(entry).toMatchObject({ jobCardId: first.id, jobCardNo: first.cardNo });
      const running: JobCardDetail = (await sa.get(`${JC}/${first.id}`)).body.data;
      expect(running).toMatchObject({
        status: 'running',
        madeQty: 1,
        rejectedQty: 1,
        workedMin: 600,
        startedOn: day(),
      });
      expect(running.logs).toHaveLength(1);
      const after = (await sa.get(`/api/v1/work-orders/${wo.id}`)).body.data;
      expect(after.stages[0]).toMatchObject({ status: 'in_progress', machineNo: 'T-17', operatorName: 'VIKASH' });

      expect((await sa.post(`${JC}/${first.id}/cancel`)).status).toBe(409);
      expect((await ok(sa.post(`${JC}/${first.id}/close`), 200)).status).toBe('completed');
      expect(paths(await sa.post('/api/v1/production/logs', log))).toEqual(['jobCardId']);
      // An entry already on the card can still be corrected.
      await ok(sa.put(`/api/v1/production/logs/${entry.id}`, log), 200);
      expect((await ok(sa.post(`${JC}/${first.id}/reopen`), 200)).status).toBe('running');
      expect(paths(await sa.put(`${JC}/${first.id}`, { ...card, qty: job.jobQty }))).toEqual(['qty']);
      expect((await ok(sa.post(`${JC}/${second.id}/cancel`), 200)).status).toBe('cancelled');
      await ok(sa.put(`${JC}/${first.id}`, { ...card, qty: job.jobQty }), 200);
      await ok(sa.post('/api/v1/production/logs', { ...log, actualQty: job.jobQty - 1 }));

      const list = await sa.get(`${JC}?status=completed&search=r-1&workOrderId=${wo.id}&machineId=${m.id}`);
      expect(list.body.data.map((c: JobCardListItem) => c.id)).toEqual([first.id]);
      expect(list.body.meta.total).toBe(1);
      const options: ProductionOptions = (await sa.get('/api/v1/production/options')).body.data;
      expect(options.jobCards.map((c) => c.setup)).toEqual(['2']);
      // Each name once, however often and wherever it was entered.
      expect(options.operators.filter((n) => n === 'VIKASH')).toEqual(['VIKASH']);
    });

    it('plans machines, showing end times, clashes, late jobs and progress', async () => {
      const m = await ok(sa.post('/api/v1/production/machines', { code: 'T-17', process: 'turning' }));
      await workOrder({ deliveryDate: day() });
      const plan = { machineId: m.id, woNo: 'R-1', qty: 570, cycleTimeSec: 60 };
      await ok(sa.post('/api/v1/production/plan', { ...plan, setup: '1', startAt: `${day()}T08:00` }));
      await ok(sa.post('/api/v1/production/plan', { ...plan, setup: '2', startAt: `${day()}T17:00` }));
      const items: MachinePlanItem[] = (await sa.get('/api/v1/production/plan')).body.data;
      expect(items.map((i) => [i.endAt, i.overlaps, i.isLate])).toEqual([
        [`${day()}T18:00`, false, false],
        [`${day(1)}T03:00`, true, true],
      ]);
      await ok(sa.post('/api/v1/production/logs', { ...LOG, machineId: m.id, actualQty: 570 }));
      const left: MachinePlanItem[] = (await sa.get('/api/v1/production/plan')).body.data;
      expect(left.map((i) => [i.setup, i.overlaps])).toEqual([['2', false]]);
      expect((await sa.get('/api/v1/production/plan?includeDone=true')).body.data).toHaveLength(2);
    });
  });

  it('offers open jobs, those with machine work left and those finished lately', async () => {
    const wo = await workOrder({ route: ['turning', 'dispatch'] });
    await workOrder({ woNo: 'R-10', route: ['inspection', 'dispatch'] });
    const jobs = async () => {
      const o: ProductionOptions = (await sa.get('/api/v1/production/options')).body.data;
      return o.workOrders.map((w) => [w.woNo, w.isOpen, w.hasMachineWork]);
    };
    expect(await jobs()).toEqual([
      ['R-1', true, true],
      ['R-10', true, false],
    ]);
    await finish(wo, 0, 100);
    await finish(wo, 1, 100);
    expect(await jobs()).toEqual([
      ['R-10', true, false],
      ['R-1', false, false],
    ]);
  });

  describe('reports', () => {
    it('fills the order and purchase registers', async () => {
      const so = await salesOrder({ poNo: 'GR956' });
      await ok(
        sa.post(`/api/v1/sales-orders/${so.id}/dispatches`, {
          lineId: so.lines[0]!.id,
          dispatchedOn: day(),
          qty: 100,
          weightKg: 10,
        }),
      );
      const sales: SalesRegisterRow[] = (await sa.get(`/api/v1/reports/sales?${range}`)).body.data;
      expect(sales).toHaveLength(2);
      expect(sales[0]).toMatchObject({
        poNo: 'GR956',
        customerCode: 'P1',
        requiredKg: 10,
        dispatchedQty: 100,
        dispatchedKg: 10,
        pendingQty: 0,
      });
      expect((await sa.get(`/api/v1/reports/sales?${range}&pendingOnly=true`)).body.data).toHaveLength(1);

      const po = await purchaseOrder({ orderMode: 'whatsapp' });
      await ok(
        sa.post('/api/v1/goods-receipts', {
          grnDate: day(),
          supplierId: po.supplier.id,
          lines: [{ poLineId: po.lines[0]!.id, heatNo: 'H1', challanKg: 225, qtyKg: 224 }],
        }),
      );
      const bought: PurchaseRegisterRow[] = (await sa.get(`/api/v1/reports/purchase?${range}`)).body.data;
      expect(bought).toEqual([
        expect.objectContaining({ orderMode: 'whatsapp', challanKg: 225, receivedKg: 224, heatNo: 'H1', value: 90720 }),
      ]);
    });

    it('splits rejections by cause as in the monthly register', async () => {
      const wo = await workOrder();
      const url = `/api/v1/work-orders/${wo.id}/stages/${wo.stages[1]!.id}/actions`;
      await finish(wo, 0, 100, 1);
      const wrong = await sa.post(url, {
        action: 'complete',
        completedOn: day(),
        receivedQty: 99,
        rejectedQty: 6,
        rejections: { sl: 1, milling: 4 },
      });
      expect(paths(wrong)).toEqual(['rejectedQty']);
      await finish(wo, 1, 99, 6, { rejections: { sl: 1, milling: 5 } });
      expect((await sa.get(`/api/v1/reports/rejections?${range}`)).body.data).toHaveLength(0);
      await finish(wo, 2, 93);
      const rows: RejectionRegisterRow[] = (await sa.get(`/api/v1/reports/rejections?${range}`)).body.data;
      expect(rows).toEqual([
        expect.objectContaining({
          woNo: 'R-1',
          category: 'stem',
          totalQty: 100,
          okQty: 93,
          rejectedQty: 7,
          reasons: { sl: 1, crack: 0, turning: 1, milling: 5, other: 0, material: 0 },
        }),
      ]);
    });

    it('totals production by machine and operator', async () => {
      const m = await ok(sa.post('/api/v1/production/machines', { code: 'M-3', process: 'milling' }));
      await workOrder();
      const base = {
        logDate: day(),
        machineId: m.id,
        woNo: 'R-1',
        cycleTimeSec: 60,
        startTime: '08:00',
        endTime: '09:00',
        rejectedQty: 0,
      };
      await ok(sa.post('/api/v1/production/logs', { ...base, operatorName: 'Nandan', actualQty: 60 }));
      await ok(sa.post('/api/v1/production/logs', { ...base, operatorName: 'Payal', actualQty: 30 }));
      const r: ProductionReport = (await sa.get(`/api/v1/reports/production?${range}`)).body.data;
      expect(r.byMachine).toEqual([
        expect.objectContaining({ name: 'M-3', entries: 2, targetQty: 120, actualQty: 90, efficiency: 75 }),
      ]);
      expect(r.byOperator.map((o) => [o.name, o.efficiency])).toEqual([
        ['NANDAN', 100],
        ['PAYAL', 50],
      ]);
    });

    it('refuses a backwards or over-long period', async () => {
      expect((await sa.get(`/api/v1/reports/sales?from=${day()}&to=${day(-1)}`)).status).toBe(400);
      expect((await sa.get('/api/v1/reports/sales?from=2024-01-01&to=2026-01-01')).status).toBe(400);
    });
  });

  describe('parts and materials list', () => {
    const GLAND = { type: 'other', name: '32 FB/40 RP GLAND', metal: 'SS410', size: 'Ø25XØ18.50X7', rawWeight: 0.042 };

    it('saves an item once, finds it, and offers only active ones', async () => {
      const item = await ok(sa.post('/api/v1/items', GLAND), 201);
      expect(item).toMatchObject({ ...GLAND, code: null, isActive: true });
      const again = { ...GLAND, name: '32 fb/40 rp gland', metal: 'ss410' };
      expect((await sa.post('/api/v1/items', again)).status).toBe(409);
      await ok(sa.post('/api/v1/items', { ...GLAND, metal: 'SS316' }), 201);
      expect((await sa.post('/api/v1/items', { ...GLAND, name: '', type: 'x' })).status).toBe(400);

      expect(await ok(sa.get('/api/v1/items?search=ss410&type=other'), 200)).toHaveLength(1);
      expect(await ok(sa.get('/api/v1/items?type=ball'), 200)).toHaveLength(0);
      // Raw material has a list of its own.
      await ok(
        sa.post('/api/v1/items', {
          type: 'material',
          materialKind: 'bar',
          hsnCode: '722220',
          name: '20 MM BLACK',
          metal: 'SS316L',
        }),
        201,
      );
      expect(paths(await sa.post('/api/v1/items', { type: 'material', name: '30 MM BLACK', metal: 'SS304' }))).toEqual([
        'materialKind',
      ]);
      const odd = { type: 'material', materialKind: 'casting', name: 'BALL', metal: 'CF8', hsnCode: '7222A' };
      expect(paths(await sa.post('/api/v1/items', odd))).toEqual(['hsnCode']);
      const bars = await ok(sa.get('/api/v1/items?group=material&materialKind=bar&search=7222'), 200);
      expect(bars).toMatchObject([{ name: '20 MM BLACK', materialKind: 'bar', hsnCode: '722220' }]);
      expect(await ok(sa.get('/api/v1/items?group=material&materialKind=casting'), 200)).toHaveLength(0);
      const inGroup = async (g: string) =>
        (await ok(sa.get(`/api/v1/items?group=${g}`), 200)).map((i: { type: string }) => i.type);
      expect(await inGroup('material')).toEqual(['material']);
      expect(await inGroup('product')).toEqual(['other', 'other']);
      await ok(sa.put(`/api/v1/items/${item.id}`, { ...GLAND, isActive: false }), 200);
      const names = (await ok(sa.get('/api/v1/items/options'), 200)).map((i: { metal: string }) => i.metal);
      expect(names.sort()).toEqual(['SS316', 'SS316L']);
    });

    it('needs a sign-in', async () => {
      expect((await new TestClient().get('/api/v1/items/options')).status).toBe(401);
    });
  });

  describe('stock and material issue', () => {
    const lots = async (query = ''): Promise<StockList> => ok(sa.get(`/api/v1/stock?${query}`), 200);
    /** 100 balls, 224 kg, in one lot. */
    async function received(): Promise<{ lotId: string; receipt: GoodsReceiptDetail }> {
      const po = await purchaseOrder();
      const receipt = await ok(
        sa.post('/api/v1/goods-receipts', {
          grnDate: day(-2),
          supplierId: po.supplier.id,
          lines: [{ poLineId: po.lines[0]!.id, batchNo: 'BK-1', heatNo: '772', qtyNos: 100, qtyKg: 224 }],
        }),
      );
      return { receipt, lotId: (await lots()).items[0]!.id };
    }
    const move = (kind: 'issue' | 'return', lotId: string, qtyKg: number | null, qtyNos: number | null, over = {}) =>
      sa.post('/api/v1/material-issues', {
        kind,
        issuedOn: day(),
        woNo: 'r-1',
        lines: [{ lotId, qtyKg, qtyNos }],
        ...over,
      });

    it('follows material from receipt to work order and back', async () => {
      const { lotId, receipt } = await received();
      expect(await lots()).toMatchObject({
        items: [{ receipt: { grnNo: receipt.grnNo }, heatNo: '772', balanceKg: 224, balanceNos: 100, value: 90720 }],
        totals: { lots: 1, kg: 224, nos: 100, value: 90720 },
      });
      const wo = await workOrder({ rawWeight: 2 });
      const issue: MaterialIssueDetail = await ok(move('issue', lotId, 168, 75));
      expect(issue).toMatchObject({ issueNo: `MI/${FY}/1`, woNo: 'R-1', lines: [{ heatNo: '772', qtyKg: 168 }] });
      const jobsFor = async (kind: string) =>
        (await sa.get(`/api/v1/material-issues/jobs?kind=${kind}`)).body.data.map((w: { woNo: string }) => w.woNo);
      await workOrder({ woNo: 'R-2' });
      expect([await jobsFor('issue'), await jobsFor('return')]).toEqual([['R-1', 'R-2'], ['R-1']]);
      const back: MaterialIssueDetail = await ok(move('return', lotId, 11.2, 5));
      expect((await lots()).totals).toMatchObject({ kg: 67.2, nos: 30, value: 27216 });

      const card = (): Promise<WorkOrderDetail> => ok(sa.get(`/api/v1/work-orders/${wo.id}`), 200);
      expect(await card()).toMatchObject({
        materialDescription: '65 MM Solid Ball Ø102XØ60X77 CF8',
        batchNo: 'BK-1',
        heatNo: '772',
        issuedKg: 156.8,
        issuedNos: 70,
        materialIssues: [{ kind: 'issue' }, { kind: 'return' }],
      });
      const job: IssueJob = await ok(sa.get('/api/v1/material-issues/job?woNo=r-1'), 200);
      expect(job).toMatchObject({ requiredKg: 200, issuedKg: 156.8, canIssue: true, out: [{ lotId, nos: 70 }] });

      const lot: StockLotDetail = await ok(sa.get(`/api/v1/stock/${lotId}`), 200);
      expect(lot.moves.map((m) => [m.kind, m.kg, m.nos])).toEqual([
        ['received', 224, 100],
        ['issue', -168, -75],
        ['return', 11.2, 5],
      ]);
      const register: IssueRegisterRow[] = await ok(sa.get(`/api/v1/reports/issues?${range}`), 200);
      expect(register.map((r) => r.kg)).toEqual([168, -11.2]);

      // The issue cannot be undone while its return stands
      expect((await sa.post(`/api/v1/material-issues/${issue.id}/cancel`)).status).toBe(409);
      await ok(sa.post(`/api/v1/material-issues/${back.id}/cancel`), 200);
      await ok(sa.post(`/api/v1/material-issues/${issue.id}/cancel`), 200);
      expect((await lots()).totals).toMatchObject({ kg: 224, nos: 100 });
      expect(await card()).toMatchObject({ materialDescription: null, issuedKg: null, materialIssues: [] });
    });

    it('never lets stock or a return go below zero', async () => {
      const { lotId } = await received();
      await workOrder();
      expect(paths(await move('issue', lotId, 224.001, 100))).toEqual(['lines.0.qtyKg']);
      expect(paths(await move('issue', lotId, 224, 101))).toEqual(['lines.0.qtyNos']);
      expect(paths(await move('issue', lotId, 10, null))).toEqual(['lines.0.qtyNos']);
      expect(paths(await move('return', lotId, 1, 1))).toEqual(['lines.0.qtyKg']);
      expect(paths(await move('issue', lotId, 1, 1, { woNo: 'NOPE' }))).toEqual(['woNo']);
      expect(paths(await move('issue', lotId, 1, 1, { issuedOn: day(-3) }))).toEqual(['issuedOn']);
      // Two people issuing the whole lot at the same moment: only one gets it
      const both = await Promise.all([move('issue', lotId, 224, 100), move('issue', lotId, 224, 100)]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
      expect((await lots()).items).toEqual([]);
      expect((await lots('includeEmpty=true')).items).toHaveLength(1);
    });

    it('keeps a receipt whose material is in use, and drops a cancelled one from stock', async () => {
      const { lotId, receipt } = await received();
      await workOrder();
      const issue: MaterialIssueDetail = await ok(move('issue', lotId, 1, 1));
      const cancel = () => sa.post(`/api/v1/goods-receipts/${receipt.id}/cancel`);
      expect((await cancel()).body.error.message).toContain(issue.issueNo);
      await ok(sa.post(`/api/v1/material-issues/${issue.id}/cancel`), 200);
      await ok(cancel(), 200);
      expect((await lots('includeEmpty=true')).items).toEqual([]);
      expect(paths(await move('issue', lotId, 1, 1))).toEqual(['lines.0.lotId']);
      // The cancelled slip still shows what it was for
      expect((await ok(sa.get(`/api/v1/material-issues/${issue.id}`), 200)).lines).toHaveLength(1);
    });

    it('takes opening stock and corrects it to a count', async () => {
      const bar = { receivedOn: day(-9), description: 'Round bar', size: 'Ø36', metal: 'SS316L', rateBasis: 'kg' };
      expect(paths(await sa.post('/api/v1/stock', bar))).toEqual(['qtyKg']);
      expect(paths(await sa.post('/api/v1/stock', { ...bar, qtyNos: 5, rate: 9 }))).toEqual(['rateBasis']);
      const lot: StockLotDetail = await ok(sa.post('/api/v1/stock', { ...bar, qtyKg: 100, rate: 300 }));
      expect(lot).toMatchObject({ receipt: null, balanceKg: 100, balanceNos: null, value: 30000 });
      const count = (body: object) => sa.post(`/api/v1/stock/${lot.id}/counts`, { countedOn: day(), ...body });
      expect(paths(await count({ reason: 'Year end' }))).toEqual(['countedKg']);
      expect((await count({ countedKg: 100, reason: 'Year end' })).status).toBe(409);
      expect(await ok(count({ countedKg: 98.5, reason: 'Year end' }))).toMatchObject({ balanceKg: 98.5 });
      expect((await lots('search=ss316 36')).items).toHaveLength(1);
      // Bar is stocked by weight; pieces cut from it are still noted on the card
      const wo = await workOrder();
      await ok(move('issue', lot.id, 72.725, 75));
      expect(await ok(sa.get(`/api/v1/work-orders/${wo.id}`), 200)).toMatchObject({ issuedKg: 72.725, issuedNos: 75 });
      expect((await lots()).items[0]).toMatchObject({ balanceKg: 25.775, balanceNos: null });
    });

    it('does not let the work order form overwrite issued material, or issue to a finished job', async () => {
      const { lotId } = await received();
      const wo = await workOrder({ route: ['turning', 'dispatch'] });
      await ok(move('issue', lotId, 10, 5));
      const { woNo, customerCode, partName, category, metal, cardDate, orderQty, jobQty } = wo;
      const header = { woNo, customerCode, partName, category, metal, cardDate, orderQty, jobQty };
      const edited = await ok(sa.put(`/api/v1/work-orders/${wo.id}`, { ...header, remarks: 'x', issuedKg: 999 }), 200);
      expect(edited).toMatchObject({ remarks: 'x', issuedKg: 10, heatNo: '772' });
      await finish(wo, 0, 5);
      await finish(wo, 1, 5);
      expect(paths(await move('issue', lotId, 1, 1))).toEqual(['woNo']);
      await ok(move('return', lotId, 1, 1));
    });
  });

  describe('tax invoices', () => {
    const waiting = (): Promise<UnbilledDispatch[]> => ok(sa.get('/api/v1/invoices/unbilled'), 200);
    async function dispatched() {
      const order = await salesOrder();
      for (const l of order.lines) {
        await ok(
          sa.post(`/api/v1/sales-orders/${order.id}/dispatches`, { lineId: l.id, dispatchedOn: day(-1), qty: 100 }),
        );
      }
      return { order, open: await waiting() };
    }
    const bill = (open: UnbilledDispatch[], over = {}) =>
      sa.post('/api/v1/invoices', {
        invoiceDate: day(),
        customerId: open[0]!.customerId,
        lines: open.map((d) => ({ dispatchId: d.id, hsnCode: '84819090' })),
        ...over,
      });

    it('bills dispatches once, with the tax of the order, and frees them on cancelling', async () => {
      const { order, open } = await dispatched();
      expect(open.map((d) => [d.orderNo, d.qty, d.rate, d.hsnCode])).toEqual([
        [order.orderNo, 100, 56, null],
        [order.orderNo, 100, 77, null],
      ]);
      const invoice: InvoiceDetail = await ok(bill(open, { vehicleNo: 'gj03ab1234' }));
      expect(invoice).toMatchObject({
        invoiceNo: `INV/${FY}/1`,
        billTo: { name: 'Pneucon', stateCode: '27', address: 'Thane' },
        vehicleNo: 'GJ03AB1234',
        totals: { subTotal: 13300, igst: 2394, cgst: 0, grandTotal: 15694 },
      });
      expect(await waiting()).toEqual([]);
      expect(paths(await bill(open))).toEqual(['lines.0.dispatchId']);

      const view = (): Promise<SalesOrderDetail> => ok(sa.get(`/api/v1/sales-orders/${order.id}`), 200);
      const [sent] = (await view()).dispatches;
      expect(sent).toMatchObject({ invoiceNo: invoice.invoiceNo, invoiceId: invoice.id });
      expect((await sa.delete(`/api/v1/sales-orders/${order.id}/dispatches/${sent!.id}`)).status).toBe(409);

      // Renaming the customer does not rewrite the invoice
      await ok(
        sa.put(`/api/v1/customers/${open[0]!.customerId}`, { code: 'P1', name: 'New name', stateCode: '24' }),
        200,
      );
      expect((await ok(sa.get(`/api/v1/invoices/${invoice.id}`), 200)).billTo).toMatchObject({ name: 'Pneucon' });

      await ok(sa.post(`/api/v1/invoices/${invoice.id}/cancel`), 200);
      expect((await waiting()).map((d) => d.hsnCode)).toEqual(['84819090', '84819090']);
      expect((await view()).dispatches[0]).toMatchObject({ invoiceNo: null, invoiceId: null });
      const again: InvoiceDetail = await ok(bill(await waiting()));
      expect(again.invoiceNo).toBe(`INV/${FY}/2`);
      const register: InvoiceRegisterRow[] = await ok(sa.get(`/api/v1/reports/invoices?${range}`), 200);
      expect(register.map((r) => [r.invoiceNo, r.isCancelled, r.total])).toEqual([
        [`INV/${FY}/1`, true, 0],
        [`INV/${FY}/2`, false, 15694],
      ]);
    });

    it("carries on the company's own number style", async () => {
      const { open } = await dispatched();
      expect(paths(await bill(open, { invoiceNo: 'INVOICE/26-27/0001' }))).toEqual(['invoiceNo']);
      await ok(bill([open[0]!], { invoiceNo: `AE/045/${FY}` }));
      expect((await ok(bill([open[1]!]))).invoiceNo).toBe(`AE/046/${FY}`);
    });

    it('checks dates and customers, and bills a dispatch only once under pressure', async () => {
      const { open } = await dispatched();
      const other = await customer({ code: 'P2', name: 'Other', gstin: '' });
      expect(paths(await bill(open, { customerId: other.id }))).toEqual(['lines.0.dispatchId']);
      expect(paths(await bill(open, { invoiceDate: day(-2) }))).toEqual(['invoiceDate']);
      expect(paths(await bill([open[0]!, open[0]!]))).toEqual(['lines.1.dispatchId']);
      const both = await Promise.all([bill(open), bill(open)]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    });

    it('leaves out goods invoiced elsewhere', async () => {
      const { open } = await dispatched();
      const set = (invoiceNo: string) => sa.put(`/api/v1/invoices/dispatches/${open[0]!.id}`, { invoiceNo });
      await ok(set('OLD/12'), 200);
      expect((await waiting()).map((d) => d.id)).toEqual([open[1]!.id]);
      await ok(set(''), 200);
      expect(await waiting()).toHaveLength(2);
      await ok(bill(open));
      expect((await set('OLD/12')).status).toBe(409);
    });

    it('will not reopen the dispatch of a work order that has been invoiced', async () => {
      const order = await salesOrder();
      const wo = await workOrder({ route: ['turning', 'dispatch'], salesOrderLineId: order.lines[0]!.id });
      await finish(wo, 0, 100);
      await finish(wo, 1, 100);
      await ok(bill(await waiting()));
      const reopen = await sa.post(`/api/v1/work-orders/${wo.id}/stages/${wo.stages[1]!.id}/actions`, {
        action: 'reopen',
      });
      expect(reopen.status).toBe(409);
      expect(reopen.body.error.message).toContain(`INV/${FY}/1`);
    });
  });

  it('keeps prices from staff, who can only fill in the production log', async () => {
    await createUser(sa, { email: 'floor@test.local', roleIds: [await roleIdBySlug('staff')] });
    const staff = new TestClient();
    await staff.login('floor@test.local', STRONG_PW);
    const m = await ok(sa.post('/api/v1/production/machines', { code: 'T-1', process: 'turning' }));
    await workOrder();
    const log = {
      logDate: day(),
      machineId: m.id,
      operatorName: 'A',
      woNo: 'R-1',
      cycleTimeSec: 60,
      startTime: '08:00',
      endTime: '09:00',
      actualQty: 1,
      rejectedQty: 0,
    };
    const entry = await ok(staff.post('/api/v1/production/logs', log));
    expect((await staff.delete(`/api/v1/production/logs/${entry.id}`)).status).toBe(403);
    await ok(
      sa.post('/api/v1/stock', {
        receivedOn: day(),
        description: 'Bar',
        metal: 'SS',
        qtyKg: 5,
        rate: 300,
        rateBasis: 'kg',
      }),
    );
    const stock: StockList = await ok(staff.get('/api/v1/stock'), 200);
    expect([stock.items[0]!.balanceKg, stock.items[0]!.value, stock.totals.value]).toEqual([5, null, null]);
    expect((await staff.get(`/api/v1/stock/${stock.items[0]!.id}`)).body.data.value).toBeNull();
    for (const path of [
      'invoices',
      'invoices/unbilled',
      'sales-orders',
      'customers',
      'purchase-orders',
      'suppliers',
      'goods-receipts',
      `reports/production?${range}`,
    ]) {
      expect((await staff.get(`/api/v1/${path}`)).status, path).toBe(403);
    }
  });
});
