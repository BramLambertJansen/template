import type { TextsOf } from '../override-texts.ts';
import type { invitationMailTextsEn } from './mail-texts.en.ts';

export const invitationMailTextsNl = {
  subject: (appName: string) => `Uitnodiging voor ${appName}`,
  greeting: (name: string) => `Hallo ${name},`,
  intro: (appName: string) => `Je bent uitgenodigd voor ${appName}. Stel via deze link je wachtwoord in:`,
  action: 'Wachtwoord instellen',
  closing: (days: number) =>
    `De link werkt ${String(days)} dagen en één keer. Verwachtte je deze mail niet, dan kun je hem negeren.`,
} as const satisfies TextsOf<typeof invitationMailTextsEn>;
