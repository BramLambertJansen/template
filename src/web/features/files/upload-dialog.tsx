import { useEffect, useId, useRef } from 'react';
import { useController, type UseFormReturn } from 'react-hook-form';
import { format } from '#core/web/lib/format.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { copy, fileTypeLabels } from '#web/copy/ui.ts';
import { Button, Dialog, Field, Form, Input, useErrorText, useToast, useZodForm } from '#web/ui/index.ts';
import { useCurrentUserId, useUploadFile } from './queries.ts';
import { uploadSchema, type UploadValues } from './upload-schema.ts';

const texts = copy.files.uploadDialog;
const help = texts.help(
  FILE_LIMITS.allowedTypes.map((type) => fileTypeLabels[type]).join(', '),
  format.bytes(FILE_LIMITS.maxBytes),
);

type UploadForm = UseFormReturn<{ file: File }, unknown, UploadValues>;

// The file field: FormField requires a text value, a file picker delivers a File. Hence the controller here with Field
// and the Input variant for type="file"; label, help text, error and aria-describedby as FormField sets them.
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

// False once the dialog is closed during an upload. Set in the effect: StrictMode runs effects twice.
function useMounted() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

function UploadFormBody({ onDone }: { readonly onDone: () => void }) {
  const upload = useUploadFile();
  const toast = useToast();
  const errorText = useErrorText();
  const mounted = useMounted();
  const currentUserId = useCurrentUserId();
  const form = useZodForm(uploadSchema, {});
  const submit = async ({ file }: UploadValues) => {
    const uploader = currentUserId();
    try {
      await upload.mutateAsync(file);
    } catch (error) {
      // The form shows the error; once it is closed, only a toast can.
      if (mounted.current) throw error;
      // Another tab may have signed in as someone else: the file name is not for them.
      if (currentUserId() !== uploader) return;
      toast.error(copy.files.uploadFailed(file.name, errorText(error)));
      return;
    }
    if (currentUserId() !== uploader) return;
    toast.success(copy.files.uploaded);
    // Never close a dialog that was opened again in the meantime.
    if (mounted.current) onDone();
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

// Upload (files/AC-7, AC-22): the dialog puts the focus on the file field and returns it to the upload button on
// closing (native <dialog>); an empty form at every opening.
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
