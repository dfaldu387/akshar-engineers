import type { Request } from 'express';
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  SUPER_ADMIN_ROLE_SLUG,
  subscriptionState,
  type CompanyAccessInput,
  type CompanyCreateInput,
  type CompanyDetail,
  type CompanyListItem,
  type CompanyOwner,
  type CompanyOwnerInput,
  type CompanyUpdateInput,
} from '@akshar/shared';
import { ensureCatalogAndDefaultRoles, findSuperAdminRoleId } from '../../database/bootstrap.js';
import { companyById, type Company } from '../../database/companies.js';
import { platformDb, useSchema, type Tx } from '../../database/db.js';
import { migrateCompany } from '../../database/migrate.js';
import {
  companies,
  logins,
  masterActivity,
  masterAdmins,
  plans,
  subscriptionRecords,
} from '../../database/platform-schema.js';
import { adminRoles, admins, roles, sessions } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { hashPassword, randomToken } from '../../utils/crypto.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { fieldError, shopToday } from '../../utils/query.js';
import { lockCompany, logMaster, planNamed, recordsOf } from './subscriptions.service.js';

const NAME_TAKEN = 'A company with this name already exists';
const EMAIL_TAKEN = 'This email is already used by someone in this or another company';

/** Readable in a database backup, e.g. company_sample_valves_3f9a1c. */
function newSchemaName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
  const unique = randomToken(12)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 6);
  return `company_${slug}_${unique}`;
}

const listColumns = {
  company: companies,
  planName: plans.name,
  maxUsers: plans.maxUsers,
  activeUsers: sql<number>`(select count(*)::int from ${logins} where ${logins.schemaName} = ${companies.schemaName} and ${logins.isActive})`,
};
interface ListRow {
  company: typeof companies.$inferSelect;
  planName: string | null;
  maxUsers: number | null;
  activeUsers: number;
}
const toListItem = ({ company: c, planName, maxUsers, activeUsers }: ListRow, today: string): CompanyListItem => ({
  id: c.id,
  name: c.name,
  status: c.status,
  planName,
  subscription: subscriptionState(c.endsOn, c.graceDays, today),
  activeUsers,
  maxUsers,
  createdAt: c.createdAt.toISOString(),
});

/** Saves changed details together with their log entry. Used by the master admin and by the company itself. */
export async function saveCompany(
  company: Company,
  input: Partial<CompanyUpdateInput> & { logoUrl?: string | null },
  log: (tx: Tx) => Promise<void>,
): Promise<void> {
  if (input.gstin) {
    if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(input.gstin)) {
      throw fieldError('gstin', 'Enter a valid 15-character GSTIN');
    }
    if (input.gstin.slice(0, 2) !== company.stateCode) {
      throw fieldError('gstin', `This company is registered in state ${company.stateCode}, which cannot be changed`);
    }
  }
  try {
    await platformDb.transaction(async (tx) => {
      await tx
        .update(companies)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(companies.id, company.id));
      await log(tx);
    });
  } catch (err) {
    throw isUniqueViolation(err) ? fieldError('name', NAME_TAKEN) : err;
  }
}

async function insertOwner(tx: Tx, input: CompanyOwnerInput, passwordHash: string): Promise<string> {
  const roleId = await findSuperAdminRoleId(tx);
  if (!roleId) throw errors.conflict('This company has no active Super Admin role');
  const [owner] = await tx
    .insert(admins)
    .values({
      email: input.email,
      fullName: input.fullName,
      phone: input.phone ?? null,
      passwordHash,
      passwordChangedAt: new Date(),
    })
    .returning({ id: admins.id });
  await tx.insert(adminRoles).values({ adminId: owner!.id, roleId });
  await logActivity(tx, {
    action: 'user.created',
    entityType: 'admin',
    entityId: owner!.id,
    metadata: { email: input.email, by: 'ERP provider' },
  });
  return owner!.id;
}

/** Owners are the Super Admins of a company. Nothing else in its data is read from here. */
function ownersOf(tx: Tx) {
  return tx
    .select({
      id: admins.id,
      fullName: admins.fullName,
      email: admins.email,
      phone: admins.phone,
      status: sql<'active' | 'inactive'>`${admins.status}`,
      lastLoginAt: admins.lastLoginAt,
    })
    .from(admins)
    .innerJoin(adminRoles, eq(adminRoles.adminId, admins.id))
    .innerJoin(roles, eq(roles.id, adminRoles.roleId))
    .where(and(isNull(admins.deletedAt), isNull(roles.deletedAt), eq(roles.slug, SUPER_ADMIN_ROLE_SLUG)))
    .orderBy(asc(admins.createdAt));
}

async function companyOr404(id: string): Promise<Company> {
  const company = await companyById(id);
  if (!company) throw errors.notFound('Company');
  return company;
}

/** Changes one owner inside the company's own tables, noting it both there and in the master activity. */
async function changeOwner(
  companyId: string,
  ownerId: string,
  req: Request,
  change: (tx: Tx, owner: Omit<CompanyOwner, 'lastLoginAt'>) => Promise<{ action: string; note: string }>,
): Promise<void> {
  const company = await companyOr404(companyId);
  await platformDb.transaction(async (tx) => {
    await useSchema(tx, company.schemaName);
    const owner = (await ownersOf(tx)).find((o) => o.id === ownerId);
    if (!owner) throw errors.notFound('Owner');
    const { action, note } = await change(tx, owner);
    await logActivity(tx, {
      action,
      entityType: 'admin',
      entityId: ownerId,
      metadata: { email: owner.email, by: 'ERP provider' },
    });
    await logMaster(tx, req, companyId, note);
  });
}

const endSessions = (tx: Tx, adminId: string, reason: string) =>
  tx
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.adminId, adminId), isNull(sessions.revokedAt)));

export const companiesService = {
  async list(): Promise<CompanyListItem[]> {
    const [rows, today] = await Promise.all([
      platformDb
        .select(listColumns)
        .from(companies)
        .leftJoin(plans, eq(plans.id, companies.planId))
        .orderBy(asc(companies.name)),
      shopToday(platformDb),
    ]);
    return rows.map((r) => toListItem(r, today));
  },

  async get(id: string): Promise<CompanyDetail> {
    const [row] = await platformDb
      .select(listColumns)
      .from(companies)
      .leftJoin(plans, eq(plans.id, companies.planId))
      .where(eq(companies.id, id));
    if (!row) throw errors.notFound('Company');
    const { company: c } = row;
    const [today, owners, records, names, activity] = await Promise.all([
      shopToday(platformDb),
      platformDb.transaction(async (tx) => {
        await useSchema(tx, c.schemaName);
        return ownersOf(tx);
      }),
      recordsOf(id),
      platformDb.select({ id: masterAdmins.id, name: masterAdmins.fullName }).from(masterAdmins),
      platformDb
        .select({
          id: masterActivity.id,
          action: masterActivity.action,
          by: masterAdmins.fullName,
          createdAt: masterActivity.createdAt,
        })
        .from(masterActivity)
        .leftJoin(masterAdmins, eq(masterAdmins.id, masterActivity.adminId))
        .where(eq(masterActivity.companyId, id))
        .orderBy(desc(masterActivity.createdAt))
        .limit(20),
    ]);
    const nameOf = new Map(names.map((n) => [n.id, n.name]));
    const latest = records.find((r) => !r.cancelledAt)?.id;
    return {
      ...toListItem(row, today),
      address: c.address,
      phone: c.phone,
      email: c.email,
      website: c.website,
      gstin: c.gstin,
      stateCode: c.stateCode,
      notes: c.notes,
      graceDays: c.graceDays,
      showFormNumbers: c.showFormNumbers,
      suspendedReason: c.suspendedReason,
      planId: c.planId,
      owners: owners.map((o) => ({ ...o, lastLoginAt: o.lastLoginAt?.toISOString() ?? null })),
      records: records.map((r) => ({
        id: r.id,
        kind: r.kind,
        planName: r.planName,
        amount: r.amount,
        paidOn: r.paidOn,
        method: r.method,
        reference: r.reference,
        periodFrom: r.periodFrom,
        periodTo: r.periodTo,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
        createdBy: r.createdBy ? (nameOf.get(r.createdBy) ?? null) : null,
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
        cancelReason: r.cancelReason,
        canCancel: r.id === latest,
        invoice: r.invoice,
      })),
      activity: activity.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    };
  },

  /**
   * Creates a company with its own empty set of ERP tables, the default roles and its first owner.
   * It is one transaction: if any step fails, nothing of the company remains.
   */
  async create(input: CompanyCreateInput, req: Request): Promise<CompanyDetail> {
    const { owner, planId, endsOn, ...details } = input;
    const [emailUsed] = await platformDb.select().from(logins).where(eq(logins.email, owner.email)).limit(1);
    if (emailUsed) throw fieldError('owner.email', EMAIL_TAKEN);
    const [nameUsed] = await platformDb
      .select({ value: count() })
      .from(companies)
      .where(sql`lower(${companies.name}) = lower(${input.name})`);
    if (nameUsed!.value) throw fieldError('name', NAME_TAKEN);

    const passwordHash = await hashPassword(owner.password);
    const schemaName = newSchemaName(input.name);
    const id = await platformDb
      .transaction(async (tx) => {
        const plan = await planNamed(tx, planId);
        await tx.execute(sql`create schema ${sql.identifier(schemaName)}`);
        await useSchema(tx, schemaName);
        await migrateCompany(tx, schemaName);
        await ensureCatalogAndDefaultRoles(tx);
        await insertOwner(tx, owner, passwordHash);

        const [company] = await tx
          .insert(companies)
          .values({ ...details, planId, endsOn, schemaName })
          .returning({ id: companies.id });
        if (planId || endsOn) {
          await tx.insert(subscriptionRecords).values({
            companyId: company!.id,
            kind: 'change',
            planName: plan?.name ?? null,
            periodTo: endsOn,
            note: 'Set when the company was created',
            createdBy: req.master!.id,
          });
        }
        await logMaster(tx, req, company!.id, `Created the company with owner ${owner.email}`);
        return company!.id;
      })
      .catch((err: unknown) => {
        throw isUniqueViolation(err) ? errors.conflict('This company name or email was just taken') : err;
      });
    return this.get(id);
  },

  async update(id: string, input: CompanyUpdateInput, req: Request): Promise<CompanyDetail> {
    const company = await companyOr404(id);
    await saveCompany(company, input, (tx) => logMaster(tx, req, id, 'Changed the company details'));
    return this.get(id);
  },

  /** Stops or restores access for everyone in the company at once. Its data is not touched. */
  async setAccess(id: string, input: CompanyAccessInput, req: Request): Promise<void> {
    await platformDb.transaction(async (tx) => {
      await lockCompany(tx, id);
      const reason = input.status === 'suspended' ? input.reason! : null;
      await tx
        .update(companies)
        .set({ status: input.status, suspendedReason: reason, updatedAt: new Date() })
        .where(eq(companies.id, id));
      await logMaster(tx, req, id, reason ? `Stopped access: ${reason}` : 'Restored access');
    });
  },

  async addOwner(id: string, input: CompanyOwnerInput, req: Request): Promise<void> {
    const company = await companyOr404(id);
    const passwordHash = await hashPassword(input.password);
    try {
      await platformDb.transaction(async (tx) => {
        await useSchema(tx, company.schemaName);
        await insertOwner(tx, input, passwordHash);
        await logMaster(tx, req, id, `Added owner ${input.email}`);
      });
    } catch (err) {
      throw isUniqueViolation(err) ? fieldError('email', EMAIL_TAKEN) : err;
    }
  },

  setOwnerStatus: (id: string, ownerId: string, status: CompanyOwner['status'], req: Request) =>
    changeOwner(id, ownerId, req, async (tx, owner) => {
      await tx.update(admins).set({ status, updatedAt: new Date() }).where(eq(admins.id, ownerId));
      if (status === 'inactive') await endSessions(tx, ownerId, 'account_deactivated');
      return {
        action: 'user.updated',
        note: `${status === 'active' ? 'Allowed' : 'Blocked'} sign-in for owner ${owner.email}`,
      };
    }),

  async setOwnerPassword(id: string, ownerId: string, password: string, req: Request): Promise<void> {
    const passwordHash = await hashPassword(password);
    await changeOwner(id, ownerId, req, async (tx, owner) => {
      await tx
        .update(admins)
        .set({ passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() })
        .where(eq(admins.id, ownerId));
      await endSessions(tx, ownerId, 'password_reset');
      return { action: 'auth.password_reset', note: `Set a new password for owner ${owner.email}` };
    });
  },
};
