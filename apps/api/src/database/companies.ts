import { and, eq, getTableColumns, count } from 'drizzle-orm';
import { subscriptionState, type CompanyProfile } from '@akshar/shared';
import { FIRST_COMPANY_SCHEMA, platformDb, useSchema, type Tx } from './db.js';
import { companies, logins, plans } from './platform-schema.js';

export type Company = typeof companies.$inferSelect & { maxUsers: number | null };

const selectCompany = () =>
  platformDb
    .select({ ...getTableColumns(companies), maxUsers: plans.maxUsers })
    .from(companies)
    .leftJoin(plans, eq(plans.id, companies.planId));

export async function companyById(id: string): Promise<Company | null> {
  const [row] = await selectCompany().where(eq(companies.id, id)).limit(1);
  return row ?? null;
}

export async function companyByEmail(email: string): Promise<Company | null> {
  const [row] = await selectCompany()
    .innerJoin(logins, eq(logins.schemaName, companies.schemaName))
    .where(eq(logins.email, email))
    .limit(1);
  return row ?? null;
}

export async function allCompanies(): Promise<Company[]> {
  return selectCompany().orderBy(companies.createdAt);
}

export async function firstCompany(): Promise<Company> {
  const [row] = await selectCompany().where(eq(companies.schemaName, FIRST_COMPANY_SCHEMA)).limit(1);
  if (!row) throw new Error('The first company is missing. Run `npm run db:migrate`.');
  return row;
}

/** Users who can sign in, which is what a plan's user limit counts. */
export async function activeUserCount(schemaName: string): Promise<number> {
  const [row] = await platformDb
    .select({ value: count() })
    .from(logins)
    .where(and(eq(logins.schemaName, schemaName), eq(logins.isActive, true)));
  return row!.value;
}

/** Runs `fn` once per company, each in its own transaction on that company's tables. */
export async function forEachCompany(fn: (tx: Tx, schemaName: string, name: string) => Promise<void>): Promise<void> {
  const rows = await platformDb
    .select({ schemaName: companies.schemaName, name: companies.name })
    .from(companies)
    .orderBy(companies.createdAt);
  for (const { schemaName, name } of rows) {
    await platformDb.transaction(async (tx) => {
      await useSchema(tx, schemaName);
      await fn(tx, schemaName, name);
    });
  }
}

export function companyProfile(company: Company, today: string): CompanyProfile {
  const { name, address, phone, email, website, gstin, stateCode, logoUrl, showFormNumbers } = company;
  return {
    name,
    address,
    phone,
    email,
    website,
    gstin,
    stateCode,
    logoUrl,
    showFormNumbers,
    subscription: subscriptionState(company.endsOn, company.graceDays, today),
  };
}
