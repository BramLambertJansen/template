import type { TextOverrides } from '../override-texts.ts';

// The texts of the invitation mail; an app lays its own over them (src/shared/account.ts).
export const invitationMailTexts = {
  subject: (appName: string) => `Uitnodiging voor ${appName}`,
  greeting: (name: string) => `Hallo ${name},`,
  intro: (appName: string) => `Je bent uitgenodigd voor ${appName}. Stel via deze link je wachtwoord in:`,
  action: 'Wachtwoord instellen',
  closing: (days: number) =>
    `De link werkt ${String(days)} dagen en één keer. Verwachtte je deze mail niet, dan kun je hem negeren.`,
} as const;

export type AccountMailTexts = TextOverrides<typeof invitationMailTexts>;
