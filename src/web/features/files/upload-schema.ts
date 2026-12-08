import { z } from 'zod';
import { FILE_LIMITS } from '#shared/limits.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';

// The form schema of the upload (spec bestandsopslag, "Formulier"): lives in the feature, not in the contract (a File
// is not JSON). An empty or not-allowed type and a too large file give, before the request, the text of the error code
// the API would otherwise give (files/AC-8, files/AC-9); the API checks again.
const allowedTypes: readonly string[] = FILE_LIMITS.allowedTypes;

export const uploadSchema = z
  .object({
    file: z.instanceof(File, { error: copy.files.uploadDialog.required }).superRefine((file, ctx) => {
      if (!allowedTypes.includes(file.type)) {
        ctx.addIssue({ code: 'custom', message: errorTexts.FILE_TYPE_NOT_ALLOWED });
        return;
      }
      if (file.size > FILE_LIMITS.maxBytes) ctx.addIssue({ code: 'custom', message: errorTexts.FILE_TOO_LARGE });
    }),
  })
  .strict();

export type UploadValues = z.output<typeof uploadSchema>;

// The body of POST /api/files from the chosen file.
export function toStartRequest(file: File): { filename: string; contentType: string; sizeBytes: number } {
  return { filename: file.name, contentType: file.type, sizeBytes: file.size };
}
