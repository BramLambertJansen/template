import { createContext, useContext, type ReactNode } from 'react';
import { coreErrorTexts } from '../copy/errors.ts';

// The app passes its texts per error code (src/web/copy/errors.ts) once in main.tsx; core components read them here.
const ErrorTexts = createContext<Readonly<Record<string, string>>>(coreErrorTexts);

/** @purpose Gives every screen the message text that belongs to an error code. Also: translation, error messages, copy. */
export function ErrorTextsProvider({
  texts,
  children,
}: {
  texts: Readonly<Record<string, string>>;
  children: ReactNode;
}) {
  return <ErrorTexts.Provider value={texts}>{children}</ErrorTexts.Provider>;
}

// The whole map, for a screen that replaces one text for its own form.
export function useErrorTexts(): Readonly<Record<string, string>> {
  return useContext(ErrorTexts);
}

// Unknown code (or no ApiError): the generic text, never the code or a stack trace.
export function useErrorText(): (error: unknown) => string {
  const texts = useContext(ErrorTexts);
  return (error) => {
    const code =
      typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'INTERNAL_ERROR';
    const text = Object.hasOwn(texts, code) ? texts[code] : undefined;
    return text ?? texts['INTERNAL_ERROR'] ?? coreErrorTexts.INTERNAL_ERROR;
  };
}
