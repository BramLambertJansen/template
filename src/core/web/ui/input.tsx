import { Upload, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { useUiTexts } from './ui-language.tsx';

// Border with 3:1 contrast (--input), 44 px high, focus ring; aria-invalid colours the border (Form/FormField sets it).
export const inputBase =
  'flex min-h-control w-full rounded-control border-control border-input bg-control px-control-x text-base text-control ' +
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 ' +
  'enabled:hover:border-foreground aria-[invalid=true]:border-destructive aria-[invalid=true]:enabled:hover:border-destructive';

const fileNames = (input: HTMLInputElement) => Array.from(input.files ?? [], (file) => file.name).join(', ');

// The names of the chosen files, read again after a change, a render and a native reset of the form. A render, because
// code can empty the input and that fires no event. The reset event comes before the input is emptied, hence the timer.
function useFileNames() {
  const wrapper = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState('');
  const readNames = useCallback(() => {
    const input = wrapper.current?.querySelector('input');
    if (input) setNames(fileNames(input));
  }, []);
  useEffect(readNames);
  useEffect(() => {
    let timer: number | undefined;
    const readAfterReset = (event: Event) => {
      if (event.target !== wrapper.current?.querySelector('input')?.form) return;
      timer = window.setTimeout(readNames, 0);
    };
    document.addEventListener('reset', readAfterReset, true);
    return () => {
      document.removeEventListener('reset', readAfterReset, true);
      window.clearTimeout(timer);
    };
  }, [readNames]);
  return { wrapper, names, readNames };
}

// A field with something inside it, at its end (spec field-as-one): the wrapper, the place and the button. A caller can
// hide the input or select behind a button of its own: the wrapper then takes no space either.
export const fieldFrame =
  'relative w-full min-w-0 has-[>input.hidden]:hidden has-[>input[hidden]]:hidden has-[>input.sr-only]:sr-only ' +
  'has-[>select.hidden]:hidden has-[>select[hidden]]:hidden has-[>select.sr-only]:sr-only';
export const fieldEnd = 'absolute inset-y-0 end-0 flex items-center';
// For a Button with variant="ghost" and size="icon". Disabled it stays flat: no gray fill or line inside the field.
export const fieldButton =
  'text-muted-foreground disabled:bg-transparent disabled:opacity-50 disabled:inset-ring-0 ' +
  'aria-disabled:bg-transparent aria-disabled:inset-ring-0';
// Next to a file input that stays focusable (sr-only) the text and the icon go.
const goneWithInput = 'peer-[.sr-only]:hidden';

// The file field (spec bestandsopslag, OV-11): the real input stays the visible box, with its native button and text
// hidden; our text and icon lie on top without pointer events. In high contrast (forced colors) the browser may colour
// the native text again, so there only that text shows. No drag-and-drop.
function FileInput({ className, disabled, onChange, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const texts = useUiTexts();
  const { wrapper, names, readNames } = useFileNames();
  const removable = names !== '' && disabled !== true;
  const remove = () => {
    const input = wrapper.current?.querySelector('input');
    if (!input) return;
    input.value = '';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  };
  return (
    <div ref={wrapper} className={fieldFrame}>
      <input
        {...props}
        type="file"
        disabled={disabled}
        onChange={(event) => {
          onChange?.(event);
          // After the caller, which may empty the input at once.
          readNames();
        }}
        className={cn(
          inputBase,
          // The padding centres the native text, which only shows in forced colors.
          'peer min-w-0 cursor-pointer pe-control text-transparent file:hidden forced-colors:py-2 forced-colors:text-control',
          className,
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-0 start-0 end-control flex items-center border-control border-transparent px-control-x peer-disabled:opacity-50 forced-colors:hidden',
          goneWithInput,
        )}
      >
        <span className={cn('truncate text-base', names === '' ? 'text-muted-foreground' : 'text-control')}>
          {names === '' ? texts.noFileChosen : names}
        </span>
      </span>
      <div
        className={cn(
          fieldEnd,
          'w-control justify-center peer-disabled:opacity-50',
          goneWithInput,
          removable ? undefined : 'pointer-events-none',
        )}
      >
        {removable ? (
          <Button variant="ghost" size="icon" onClick={remove}>
            <X aria-hidden="true" />
            <span className="sr-only">{texts.removeFile}</span>
          </Button>
        ) : (
          <Upload aria-hidden="true" className="size-4 text-muted-foreground" />
        )}
      </div>
    </div>
  );
}

/** @purpose One line box for typing text, a number, an email or a file. Also: text field, textbox, upload, search field. */
export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  if (type === 'file') return <FileInput className={className} {...props} />;
  return <input type={type} className={cn(inputBase, className)} {...props} />;
}
