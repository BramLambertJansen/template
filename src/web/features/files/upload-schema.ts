import { z } from 'zod';
import { FILE_LIMITS } from '#shared/limits.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';

// Het formulierschema van de upload (spec bestandsopslag, "Formulier"): staat in de feature, niet in het contract (een File is
// geen JSON). Een leeg of niet-toegestaan type en een te groot bestand geven vóór de request de tekst van de foutcode die de
// API anders zou geven (files/AC-8, files/AC-9); de API toetst opnieuw.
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

// De body van POST /api/files uit het gekozen bestand.
export function toStartRequest(file: File): { filename: string; contentType: string; sizeBytes: number } {
  return { filename: file.name, contentType: file.type, sizeBytes: file.size };
}
