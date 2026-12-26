import type { Request } from 'express';
import { eq } from 'drizzle-orm';
import type { CompanyDetailsInput, CompanyProfile } from '@akshar/shared';
import { companyById, companyProfile } from '../../database/companies.js';
import { currentCompany, platformDb, useSchema } from '../../database/db.js';
import { masterActivity } from '../../database/platform-schema.js';
import { admins } from '../../database/schema.js';
import { clientIp, logActivity } from '../../utils/audit.js';
import { removeImage, storeImage } from '../../utils/images.js';
import { shopToday } from '../../utils/query.js';
import { saveCompany } from '../master/companies.service.js';

/** Saves the signed-in user's own company, noted in its activity log and in the master admin panel. */
async function save(
  input: Partial<CompanyDetailsInput> & { logoUrl?: string | null },
  action: string,
  note: string,
  req: Request,
): Promise<CompanyProfile> {
  const company = currentCompany();
  const actorId = req.auth!.adminId;
  await saveCompany(company, input, async (tx) => {
    await useSchema(tx, company.schemaName);
    await logActivity(tx, { actorId, action, entityType: 'company', entityId: company.id }, req);
    const [actor] = await tx.select({ email: admins.email }).from(admins).where(eq(admins.id, actorId));
    await tx
      .insert(masterActivity)
      .values({ companyId: company.id, action: `${note} in the ERP by ${actor!.email}`, ipAddress: clientIp(req) });
  });
  return companyProfile((await companyById(company.id))!, await shopToday(platformDb));
}

export const companySettingsService = {
  update: (input: CompanyDetailsInput, req: Request) => save(input, 'company.updated', 'Company details changed', req),

  async setLogo(file: Express.Multer.File | undefined, req: Request): Promise<CompanyProfile> {
    const { id, logoUrl: previous } = currentCompany();
    const logoUrl = await storeImage('logos', id, file);
    try {
      const profile = await save({ logoUrl }, 'company.logo_updated', 'Logo changed', req);
      await removeImage('logos', previous);
      return profile;
    } catch (err) {
      await removeImage('logos', logoUrl);
      throw err;
    }
  },

  async removeLogo(req: Request): Promise<CompanyProfile> {
    const { logoUrl: previous } = currentCompany();
    const profile = await save({ logoUrl: null }, 'company.logo_removed', 'Logo removed', req);
    await removeImage('logos', previous);
    return profile;
  },
};
