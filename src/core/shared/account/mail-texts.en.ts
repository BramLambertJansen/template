export const invitationMailTextsEn = {
  subject: (appName: string) => `Invitation to ${appName}`,
  greeting: (name: string) => `Hello ${name},`,
  intro: (appName: string) => `You have been invited to ${appName}. Use this link to set your password:`,
  action: 'Set password',
  closing: (days: number) =>
    `You can use the link once within ${String(days)} days. If you were not expecting this email, you can ignore it.`,
} as const;
