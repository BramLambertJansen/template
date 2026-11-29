import type { z } from 'zod';
import { brandedId } from '#core/shared/ids.ts';

// Branded IDs van de app (framework §4): de kolom staat in db/ids.json; pnpm db:generate zet $type<…>() in src/api/db/schema.ts.
// Bestandsopslag (spec bestandsopslag, deel B): public.files.id.
export const FileId = brandedId('FileId');
export type FileId = z.infer<typeof FileId>;
