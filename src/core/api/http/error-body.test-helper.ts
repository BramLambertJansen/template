import { z } from 'zod';

// An error goes to the outside only as `{ code, requestId }` (framework §6): strict, so no extra fields such as stack.
const errorBody = z.object({ code: z.string().min(1), requestId: z.string().min(1) }).strict();

export function parseErrorBody(value: unknown): z.infer<typeof errorBody> {
  return errorBody.parse(value);
}
