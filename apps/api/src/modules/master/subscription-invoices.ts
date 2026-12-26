import type { Request } from 'express';
import { sql } from 'drizzle-orm';
import {
  financialYear,
  inclusiveTotals,
  type InvoiceSettings,
  type InvoiceSettingsInput,
  type SubscriptionInvoice,
} from '@akshar/shared';
import { platformDb, type Tx } from '../../database/db.js';
import {
  billingContact,
  subscriptionInvoices,
  type companies,
  type subscriptionRecords,
} from '../../database/platform-schema.js';
import { rowsOf, shopToday } from '../../utils/query.js';

type InvoiceRow = typeof subscriptionInvoices.$inferSelect;

export function toInvoice(row: InvoiceRow | null): SubscriptionInvoice | null {
  if (!row) return null;
  return {
    invoiceNo: row.invoiceNo,
    invoiceDate: row.invoiceDate,
    seller: {
      name: row.sellerName,
      address: row.sellerAddress,
      phone: row.sellerPhone,
      email: row.sellerEmail,
      gstin: row.sellerGstin,
    },
    billTo: {
      name: row.billName,
      address: row.billAddress,
      gstin: row.billGstin,
      stateCode: row.billStateCode,
    },
    gstRate: row.gstRate,
    sacCode: row.sacCode,
    totals: inclusiveTotals(row.total, row.gstRate, row.billStateCode, row.sellerGstin?.slice(0, 2) ?? ''),
  };
}

/** One series for all companies, starting again every financial year: SUB/26-27/001. */
async function nextNo(tx: Tx, day: string): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('subscription_invoices'))`);
  const head = `SUB/${financialYear(day)}/`;
  const [row] = await rowsOf<{ last: number }>(
    sql`select coalesce(max(split_part(invoice_no, '/', 3)::int), 0) as last
        from platform.subscription_invoices where starts_with(invoice_no, ${head})`,
    tx,
  );
  return `${head}${String(row!.last + 1).padStart(3, '0')}`;
}

/** Makes the invoice for a payment and gives its number, or null while the provider's details are missing. */
export async function issueInvoice(
  tx: Tx,
  record: typeof subscriptionRecords.$inferSelect,
  company: typeof companies.$inferSelect,
  req: Request,
): Promise<string | null> {
  const [seller] = await tx.select().from(billingContact).limit(1);
  if (!seller?.businessName || !seller.address || !record.amount) return null;
  const invoiceDate = await shopToday(tx);
  const invoiceNo = await nextNo(tx, invoiceDate);
  await tx.insert(subscriptionInvoices).values({
    recordId: record.id,
    invoiceNo,
    invoiceDate,
    total: record.amount,
    sellerName: seller.businessName,
    sellerAddress: seller.address,
    sellerPhone: seller.phone,
    sellerEmail: seller.email,
    sellerGstin: seller.gstin,
    billName: company.name,
    billAddress: company.address,
    billGstin: company.gstin,
    billStateCode: company.stateCode,
    // Only a registered business may charge GST.
    gstRate: seller.gstin ? (seller.gstRate ?? 0) : 0,
    sacCode: seller.sacCode,
    createdBy: req.master!.id,
  });
  return invoiceNo;
}

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  const [row] = await platformDb.select().from(billingContact).limit(1);
  return {
    businessName: row?.businessName ?? null,
    address: row?.address ?? null,
    gstin: row?.gstin ?? null,
    gstRate: row?.gstRate ?? null,
    sacCode: row?.sacCode ?? null,
  };
}

export async function saveInvoiceSettings(tx: Tx, input: InvoiceSettingsInput): Promise<void> {
  const values = { ...input, sacCode: input.sacCode ?? null, updatedAt: new Date() };
  await tx.insert(billingContact).values(values).onConflictDoUpdate({ target: billingContact.id, set: values });
}
