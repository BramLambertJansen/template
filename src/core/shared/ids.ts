import { z } from 'zod';
import { MAX_ID_LENGTH } from './limits.ts';

// Branded IDs (framework §4): a UserId is not an arbitrary string. An app defines its own IDs in src/shared/ids.ts
// with brandedId() and puts the column in db/ids.json; pnpm db:generate writes $type<…>() into src/api/db/schema.ts.
// The generated src/core/api/db/schema.ts knows only the IDs of this file.
export function brandedId<const Brand extends string>(brand: Brand) {
  return z.string().min(1).max(MAX_ID_LENGTH).brand(brand);
}

export const UserId = brandedId('UserId');
export type UserId = z.infer<typeof UserId>;
