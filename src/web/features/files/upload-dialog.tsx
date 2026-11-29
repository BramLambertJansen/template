import { useId } from 'react';
import { useController, type UseFormReturn } from 'react-hook-form';
import { format } from '#core/web/lib/format.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { copy, fileTypeLabels } from '#web/copy/ui.ts';
import { Button, Dialog, Field, Form, Input, useToast, useZodForm } from '#web/ui/index.ts';
import { useUploadFile } from './queries.ts';
import { uploadSchema, type UploadValues } from './upload-schema.ts';

const texts = copy.files.uploadDialog;
const help = texts.help(
  FILE_LIMITS.allowedTypes.map((type) => fileTypeLabels[type]).join(', '),
  format.bytes(FILE_LIMITS.maxBytes),
);

type UploadForm = UseFormReturn<{ file: File }, unknown, UploadValues>;

// Het bestandsveld: FormField eist een tekstwaarde, een bestandskiezer levert een File. Daarom hier de controller met Field en
// de Input-variant voor type="file"; label, hulptekst, fout en aria-describedby zoals FormField ze zet.
function FileField({ form }: { readonly form: UploadForm }) {
  const { field, fieldState } = useController({ control: form.control, name: 'file' });
  const id = useId();
  const error = fieldState.error?.message;
  const describedBy = [`${id}-hulp`, error === undefined ? null : `${id}-fout`].filter((part) => part !== null);
  return (
    <Field id={id} label={texts.field} description={help} error={error}>
      <Input
        id={id}
        name={field.name}
        type="file"
        accept={FILE_LIMITS.allowedTypes.join(',')}
        ref={field.ref}
        onChange={(event) => {
          field.onChange(event.target.files?.[0]);
        }}
        onBlur={field.onBlur}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy.join(' ')}
      />
    </Field>
  );
}

function UploadFormBody({ onDone }: { readonly onDone: () => void }) {
  const upload = useUploadFile();
  const toast = useToast();
  const form = useZodForm(uploadSchema, {});
  const submit = async ({ file }: UploadValues) => {
    await upload.mutateAsync(file);
    toast.success(copy.files.uploaded);
    onDone();
  };
  return (
    <Form
      form={form}
      onSubmit={submit}
      submitLabel={texts.submit}
      fieldForCode={{ FILE_TYPE_NOT_ALLOWED: 'file', FILE_TOO_LARGE: 'file' }}
      secondaryAction={
        <Button variant="outline" onClick={onDone}>
          {texts.cancel}
        </Button>
      }
    >
      <FileField form={form} />
    </Form>
  );
}

interface UploadDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// Uploaden (files/AC-7, AC-22): de dialoog zet de focus op het bestandsveld en geeft hem bij sluiten terug aan de uploadknop
// (native <dialog>); bij elk openen een leeg formulier.
export function UploadDialog({ open, onOpenChange }: UploadDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={texts.title}>
      {open ? (
        <UploadFormBody
          onDone={() => {
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}
