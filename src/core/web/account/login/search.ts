import { z } from 'zod';

// The search of the login screen: a wrong value counts as absent, so the schema never throws.
export const loginSearch = z.object({
  redirect: z.string().optional().catch(undefined),
  ingesteld: z.boolean().optional().catch(undefined),
  // After a new password through a reset link (spec accountbeheer-uitbreiding).
  gewijzigd: z.boolean().optional().catch(undefined),
  sessie: z.literal('verlopen').optional().catch(undefined),
});
