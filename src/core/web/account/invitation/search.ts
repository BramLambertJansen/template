import { z } from 'zod';

// The search of the invitation screen: a wrong value counts as absent, so the schema never throws.
export const invitationSearch = z.object({
  token: z.string().optional().catch(undefined),
  soort: z.enum(['uitnodiging', 'reset']).optional().catch(undefined),
});
