import type { Request } from 'express';
import { and, asc, desc, eq, isNull, type SQL } from 'drizzle-orm';
import {
  subscriptionState,
  type BillingContact,
  type BillingContactInput,
  type InvoiceSettings,
  type InvoiceSettingsInput,
  type PaymentInput,
  type Plan,
  type PlanInput,
  type SubscriptionChangeInput,
  type SubscriptionOverview,
} from '@akshar/shared';
import { activeUserCount, type Company } from '../../database/companies.js';
import { platformDb, type Tx } from '../../database/db.js';
import {
  billingContact,
  companies,
  masterActivity,
  plans,
  subscriptionInvoices,
  subscriptionRecords,
} from '../../database/platform-schema.js';
import { clientIp } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { fieldError, refuseFutureDate, shopToday } from '../../utils/query.js';
import { getInvoiceSettings, issueInvoice, saveInvoiceSettings, toInvoice } from './subscription-invoices.js';

const planColumns = {
  id: plans.id,
  name: plans.name,
  description: plans.description,
  price: plans.price,
  months: plans.months,
  maxUsers: plans.maxUsers,
  features: plans.features,
  isActive: plans.isActive,
};

export async function logMaster(tx: Tx, req: Request, companyId: string | null, action: string): Promise<void> {
  await tx.insert(masterActivity).values({
    adminId: req.master!.id,
    companyId,
    action: action.slice(0, 500),
    ipAddress: clientIp(req),
  });
}

/** Locks the company, so two changes to its subscription cannot overwrite each other. */
export async function lockCompany(tx: Tx, id: string) {
  const [company] = await tx.select().from(companies).where(eq(companies.id, id)).for('update');
  if (!company) throw errors.notFound('Company');
  return company;
}

export async function planNamed(tx: Tx, id: string | null) {
  if (!id) return null;
  const [plan] = await tx.select(planColumns).from(plans).where(eq(plans.id, id)).limit(1);
  if (!plan) throw fieldError('planId', 'Choose the plan');
  return plan;
}

export async function recordsOf(companyId: string, only?: SQL) {
  const rows = await platformDb
    .select({ record: subscriptionRecords, invoice: subscriptionInvoices })
    .from(subscriptionRecords)
    .leftJoin(subscriptionInvoices, eq(subscriptionInvoices.recordId, subscriptionRecords.id))
    .where(and(eq(subscriptionRecords.companyId, companyId), only))
    .orderBy(desc(subscriptionRecords.createdAt), desc(subscriptionRecords.id));
  return rows.map(({ record, invoice }) => ({ ...record, invoice: toInvoice(invoice) }));
}

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const until = (day: string | null) => (day ? `until ${day.split('-').reverse().join('-')}` : 'with no end date');

export const plansService = {
  list: (): Promise<Plan[]> =>
    platformDb.select(planColumns).from(plans).orderBy(desc(plans.isActive), asc(plans.price)),

  async save(id: string | null, input: PlanInput, req: Request): Promise<Plan> {
    const values = { ...input, description: input.description ?? null, features: input.features ?? null };
    try {
      return await platformDb.transaction(async (tx) => {
        const [plan] = id
          ? await tx
              .update(plans)
              .set({ ...values, updatedAt: new Date() })
              .where(eq(plans.id, id))
              .returning(planColumns)
          : await tx.insert(plans).values(values).returning(planColumns);
        if (!plan) throw errors.notFound('Plan');
        await logMaster(tx, req, null, `${id ? 'Changed' : 'Added'} plan ${plan.name}`);
        return plan;
      });
    } catch (err) {
      throw isUniqueViolation(err) ? fieldError('name', 'A plan with this name already exists') : err;
    }
  },
};

export const subscriptionsService = {
  /** Records money received by hand and moves the end date to the end of the period it pays for. */
  async addPayment(companyId: string, input: PaymentInput, req: Request): Promise<void> {
    await refuseFutureDate(input.paidOn, 'paidOn', 'Payment date', platformDb);
    await platformDb.transaction(async (tx) => {
      const company = await lockCompany(tx, companyId);
      const plan = (await planNamed(tx, input.planId))!;
      if (company.endsOn && input.periodTo <= company.endsOn) {
        throw fieldError('periodTo', `Already paid ${until(company.endsOn)}. A payment must extend the subscription`);
      }
      const { planId: _planId, ...values } = input;
      const [record] = await tx
        .insert(subscriptionRecords)
        .values({
          ...values,
          companyId,
          kind: 'payment',
          planName: plan.name,
          previousPlanId: company.planId,
          previousEndsOn: company.endsOn,
          createdBy: req.master!.id,
        })
        .returning();
      const invoiceNo = await issueInvoice(tx, record!, company, req);
      await tx
        .update(companies)
        .set({ planId: plan.id, endsOn: input.periodTo, updatedAt: new Date() })
        .where(eq(companies.id, companyId));
      await logMaster(
        tx,
        req,
        companyId,
        `Recorded payment of ${rupees(input.amount)}, ${plan.name} ${until(input.periodTo)}${invoiceNo ? `, invoice ${invoiceNo}` : ''}`,
      );
    });
  },

  /** For a payment recorded before the provider's business details were filled in. */
  async createInvoice(companyId: string, recordId: string, req: Request): Promise<void> {
    await platformDb.transaction(async (tx) => {
      const company = await lockCompany(tx, companyId);
      const [found] = await tx
        .select({ record: subscriptionRecords, invoiceNo: subscriptionInvoices.invoiceNo })
        .from(subscriptionRecords)
        .leftJoin(subscriptionInvoices, eq(subscriptionInvoices.recordId, subscriptionRecords.id))
        .where(and(eq(subscriptionRecords.id, recordId), eq(subscriptionRecords.companyId, companyId)));
      if (!found || !found.record.amount) throw errors.notFound('Payment');
      if (found.record.cancelledAt) throw errors.conflict('This payment is cancelled');
      if (found.invoiceNo) throw errors.conflict(`This payment already has invoice ${found.invoiceNo}`);
      const invoiceNo = await issueInvoice(tx, found.record, company, req);
      if (!invoiceNo) throw errors.conflict('Fill in your business details under Settings first');
      await logMaster(tx, req, companyId, `Created invoice ${invoiceNo}`);
    });
  },

  async change(companyId: string, input: SubscriptionChangeInput, req: Request): Promise<void> {
    await platformDb.transaction(async (tx) => {
      const company = await lockCompany(tx, companyId);
      const plan = await planNamed(tx, input.planId);
      if (company.planId === input.planId && company.endsOn === input.endsOn) {
        throw errors.validation('Nothing was changed. Choose another plan or date.');
      }
      await tx.insert(subscriptionRecords).values({
        companyId,
        kind: 'change',
        planName: plan?.name ?? null,
        periodTo: input.endsOn,
        note: input.note,
        previousPlanId: company.planId,
        previousEndsOn: company.endsOn,
        createdBy: req.master!.id,
      });
      await tx
        .update(companies)
        .set({ planId: input.planId, endsOn: input.endsOn, updatedAt: new Date() })
        .where(eq(companies.id, companyId));
      await logMaster(tx, req, companyId, `Set ${plan?.name ?? 'no plan'} ${until(input.endsOn)}: ${input.note}`);
    });
  },

  /** Undoes a record entered by mistake. Only the latest can go, because later ones build on it. */
  async cancelRecord(companyId: string, recordId: string, reason: string, req: Request): Promise<void> {
    await platformDb.transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const [latest] = await tx
        .select()
        .from(subscriptionRecords)
        .where(and(eq(subscriptionRecords.companyId, companyId), isNull(subscriptionRecords.cancelledAt)))
        .orderBy(desc(subscriptionRecords.createdAt), desc(subscriptionRecords.id))
        .limit(1);
      if (latest?.id !== recordId)
        throw errors.conflict('Only the latest entry can be cancelled. Cancel that one first.');
      await tx
        .update(subscriptionRecords)
        .set({ cancelledAt: new Date(), cancelReason: reason })
        .where(eq(subscriptionRecords.id, recordId));
      await tx
        .update(companies)
        .set({ planId: latest.previousPlanId, endsOn: latest.previousEndsOn, updatedAt: new Date() })
        .where(eq(companies.id, companyId));
      const what = latest.kind === 'payment' ? `payment of ${rupees(latest.amount!)}` : 'change';
      await logMaster(tx, req, companyId, `Cancelled ${what}: ${reason}. Back to ${until(latest.previousEndsOn)}`);
    });
  },

  /** The billing page of one company. Notes and cancelled entries stay with the master admin. */
  async overview(company: Company): Promise<SubscriptionOverview> {
    const [allPlans, records, active, contact, today] = await Promise.all([
      plansService.list(),
      recordsOf(company.id, and(eq(subscriptionRecords.kind, 'payment'), isNull(subscriptionRecords.cancelledAt))),
      activeUserCount(company.schemaName),
      billingContactService.get(),
      shopToday(platformDb),
    ]);
    return {
      plan: allPlans.find((p) => p.id === company.planId) ?? null,
      subscription: subscriptionState(company.endsOn, company.graceDays, today),
      users: { active, max: company.maxUsers },
      payments: records.map((r) => ({
        id: r.id,
        kind: r.kind,
        planName: r.planName,
        amount: r.amount,
        paidOn: r.paidOn,
        method: r.method,
        reference: r.reference,
        periodFrom: r.periodFrom,
        periodTo: r.periodTo,
        createdAt: r.createdAt.toISOString(),
        cancelledAt: null,
        invoice: r.invoice,
      })),
      plans: allPlans.filter((p) => p.isActive),
      contact,
    };
  },
};

export const billingContactService = {
  async get(): Promise<BillingContact> {
    const [row] = await platformDb.select().from(billingContact).limit(1);
    return {
      name: row?.name ?? null,
      phone: row?.phone ?? null,
      email: row?.email ?? null,
      instructions: row?.instructions ?? null,
    };
  },

  async save(input: BillingContactInput, req: Request): Promise<BillingContact> {
    const values = {
      name: input.name ?? null,
      phone: input.phone ?? null,
      email: input.email,
      instructions: input.instructions ?? null,
      updatedAt: new Date(),
    };
    await platformDb.transaction(async (tx) => {
      await tx.insert(billingContact).values(values).onConflictDoUpdate({ target: billingContact.id, set: values });
      await logMaster(tx, req, null, 'Changed the payment details shown to companies');
    });
    return this.get();
  },
};

export const invoiceSettingsService = {
  get: getInvoiceSettings,
  async save(input: InvoiceSettingsInput, req: Request): Promise<InvoiceSettings> {
    await platformDb.transaction(async (tx) => {
      await saveInvoiceSettings(tx, input);
      await logMaster(tx, req, null, 'Changed the business details printed on invoices');
    });
    return getInvoiceSettings();
  },
};
