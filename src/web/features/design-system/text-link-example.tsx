import { accountPaths } from '#shared/account.ts';
import { Section, Stack, TextLink } from '#web/ui/kit.ts';

// Spec text-link/AC-5: TextLink in the catalogue, tab Acties.
export function TextLinkSection() {
  return (
    <Section
      id="example-text-link"
      title="TextLink"
      description="Een link naar een andere pagina binnen de app. Voor een actie gebruik je Button."
      framed
    >
      <Stack gap="sm">
        <TextLink href={accountPaths.account}>Naar Mijn account</TextLink>
        <TextLink href={accountPaths.accounts}>Terug naar accounts</TextLink>
      </Stack>
    </Section>
  );
}
