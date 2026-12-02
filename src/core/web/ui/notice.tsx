import { cva } from 'class-variance-authority';
import type { ReactNode, Ref } from 'react';

// Melding op de pagina: status (bijv. "Uitnodiging verstuurd naar …"), succes, waarschuwing of fout. role volgt de
// soort: alleen een fout onderbreekt de schermlezer (alert); de rest is een beleefde status. OfflineNotice deelt het recept.
// `focusRef`: de melding is dan programmatisch focusbaar (tabIndex -1, niet in de tabvolgorde), zodat een scherm de focus na
// een actie waarvan het doel verdwijnt op de melding kan zetten (spec privacy, deel C: de statusregel na verwijderen).
export const noticeVariants = cva('rounded-notice border-notice px-3 py-2 text-sm', {
  variants: {
    tone: {
      info: 'border-border bg-muted text-foreground',
      error: 'border-destructive bg-background font-medium text-destructive',
      success: 'border-success bg-background font-medium text-success',
      warning: 'border-warning bg-background font-medium text-warning',
    },
  },
  defaultVariants: { tone: 'info' },
});

export function Notice({
  tone = 'info',
  children,
  focusRef,
}: {
  readonly tone?: 'info' | 'error' | 'success' | 'warning';
  readonly children: ReactNode;
  readonly focusRef?: Ref<HTMLParagraphElement> | undefined;
}) {
  return (
    <p
      ref={focusRef}
      tabIndex={focusRef === undefined ? undefined : -1}
      role={tone === 'error' ? 'alert' : 'status'}
      className={noticeVariants({ tone })}
    >
      {children}
    </p>
  );
}
