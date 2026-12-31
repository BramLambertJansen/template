import { z } from 'zod';

// Search parameters besides q and vak in src/web/routes/_app/design-system.tsx; an unknown value drops out (.catch).
// items is a number in the URL (the router reads "9" as a number), or "groups": nine items with groups and counters
// (spec schillen, part C), only through the URL. In a file of its own, because every screen loads what a route
// validates: the example navigation and its icons stay out of the first load.
export const shellSearch = {
  schil: z.enum(['sidebar', 'topbalk']).optional().catch(undefined),
  items: z
    .union([z.literal('groups'), z.coerce.number().pipe(z.union([z.literal(3), z.literal(9)]))])
    .optional()
    .catch(undefined),
};
