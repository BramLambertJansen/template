import { Eye, EyeOff } from 'lucide-react';
import { useId, useState, type ComponentProps } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { fieldButton, fieldEnd, fieldFrame, Input } from './input.tsx';
import { useUiTexts } from './ui-language.tsx';

export type PasswordInputProps = Omit<ComponentProps<'input'>, 'type'> & {
  readonly visibilityLabel?: string;
};

/** @purpose Field for a password or secret that can be shown or hidden. Also: reveal, show password, eye, credential. */
export function PasswordInput({ id, disabled, className, visibilityLabel, ...props }: PasswordInputProps) {
  const uiTexts = useUiTexts();
  const toggle = visibilityLabel ?? uiTexts.visibilityToggle;
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);
  return (
    <div className={fieldFrame}>
      <Input
        {...props}
        id={inputId}
        disabled={disabled}
        // Edge draws an eye of its own, which would stand beside ours.
        className={cn('h-control pe-control [&::-ms-reveal]:hidden', className)}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <div className={fieldEnd}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={fieldButton}
          disabled={disabled}
          title={toggle}
          aria-pressed={visible}
          aria-controls={inputId}
          onClick={() => {
            setVisible((current) => !current);
          }}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          <span className="sr-only">{toggle}</span>
        </Button>
      </div>
    </div>
  );
}
