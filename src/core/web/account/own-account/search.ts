import { z } from 'zod';

// The search of the email confirmation screen: a wrong value counts as absent, so the schema never throws.
export const emailConfirmSearch = z.object({ token: z.string().optional().catch(undefined) });
