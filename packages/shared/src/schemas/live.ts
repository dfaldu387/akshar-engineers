import { z } from 'zod';

export const liveQuerySchema = z.object({ day: z.iso.date('Choose a day').optional() });

export const tvConnectSchema = z.object({
  /** People type it with spaces, as it is shown. */
  code: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\D/g, '') : v),
    z.string().regex(/^\d{6}$/, 'Enter the 6 digits shown on the TV'),
  ),
  name: z.string().trim().min(1, 'Name is required').max(60),
});
export type TvConnectInput = z.infer<typeof tvConnectSchema>;

export const tvClaimSchema = z.object({ secret: z.string().min(20).max(100) });
