import type { CoreErrorCode } from '../../shared/errors.ts';

// Texts for the base error codes (framework §5). An app combines them with its own codes in src/web/copy/errors.ts;
// TypeScript demands a text per code there.

// Standalone constant: Betterleaks (generic-password) reads `WRONG_PASSWORD: '…'` as a secret.
const wrongCurrentPasswordText = 'Je huidige wachtwoord klopt niet.';

export const coreErrorTexts = {
  INTERNAL_ERROR: 'Er ging iets mis. Probeer het later opnieuw.',
  NOT_FOUND: 'Deze pagina of dit item bestaat niet (meer).',
  CSRF_REJECTED: 'Je verzoek is geweigerd. Vernieuw de pagina en probeer het opnieuw.',
  PAYLOAD_TOO_LARGE: 'Dit is te groot om te versturen.',
  VALIDATION: 'Controleer de ingevulde gegevens.',
  UNAUTHENTICATED: 'Je sessie is verlopen. Log opnieuw in.',
  FORBIDDEN: 'Je hebt geen toegang tot deze pagina.',
  MFA_REQUIRED: 'Bevestig eerst je verificatiecode.',
  ALREADY_EXISTS: 'Dit bestaat al.',
  RATE_LIMITED: 'Te veel pogingen. Probeer het over een paar minuten opnieuw.',
  NOT_IMPLEMENTED: 'Dit onderdeel is nog niet beschikbaar.',
  UPSTREAM_INVALID: 'Een externe dienst gaf een onverwacht antwoord. Probeer het later opnieuw.',
  UPSTREAM_UNAVAILABLE: 'Een externe dienst is nu niet bereikbaar. Probeer het later opnieuw.',
  UPSTREAM_TIMEOUT: 'Een externe dienst reageerde niet op tijd. Probeer het later opnieuw.',
  STORAGE_UNAVAILABLE: 'Bestanden zijn nu niet beschikbaar. Probeer het later opnieuw.',
  ALREADY_ACTIVE: 'Dit account is al actief. Een nieuwe uitnodiging is niet nodig.',
  LAST_ADMIN: 'Er moet minstens één beheerder overblijven.',
  OWN_ACCOUNT: 'Dit kan niet bij je eigen account.',
  ACCOUNT_INVITED: 'Dit account is nog niet actief. Nodig opnieuw uit of trek de uitnodiging in.',
  ACCOUNT_BLOCKED: 'Dit account is geblokkeerd. Deblokkeer het eerst.',
  ACCOUNT_DEACTIVATED: 'E-mailadres of wachtwoord klopt niet.',
  INVITATION_INVALID: 'Deze uitnodiging is verlopen of al gebruikt. Vraag een nieuwe aan.',
  RESET_LINK_INVALID: 'Deze link is verlopen of al gebruikt. Vraag een beheerder om een nieuwe.',
  AUTH_BUSY: 'Het lukt nu even niet. Probeer het over een minuut opnieuw.',
  WRONG_PASSWORD: wrongCurrentPasswordText,
  SESSION_NOT_FRESH: 'Log opnieuw in om dit te wijzigen.',
  EMAIL_LINK_INVALID: 'Deze link is verlopen of al gebruikt. Vraag de wijziging opnieuw aan.',
  INVALID_CREDENTIALS: 'E-mailadres of wachtwoord klopt niet.',
  INVALID_TOTP: 'Deze code klopt niet. Probeer het opnieuw.',
  INVALID_BACKUP_CODE: 'Deze herstelcode klopt niet of is al gebruikt.',
} as const satisfies Record<CoreErrorCode, string>;
