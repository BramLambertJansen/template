import type { z } from 'zod';
import { brandedId } from '#core/shared/ids.ts';

// Branded IDs of the app (framework §4): the column is in db/ids.json; pnpm db:generate puts $type<…>() in
// src/api/db/schema.ts.
// File storage (spec bestandsopslag, part B): public.files.id.
export const FileId = brandedId('FileId');
export type FileId = z.infer<typeof FileId>;
// Customers (spec customers): public.customers.id.
export const CustomerId = brandedId('CustomerId');
export type CustomerId = z.infer<typeof CustomerId>;
