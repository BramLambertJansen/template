import { accountPaths } from '#shared/account.ts';
import { Section, Stack, TextLink } from '#web/ui/kit.ts';

// Spec text-link/AC-5: TextLink in the catalogue, tab Acties.
export function TextLinkSection() {
  return (
    <Section
      id="example-text-link"
      title="TextLink"
      description="A link to another page within the app. For an action you use Button."
      framed
    >
      <Stack gap="sm">
        <TextLink href={accountPaths.account}>Go to My account</TextLink>
        <TextLink href={accountPaths.accounts}>Back to accounts</TextLink>
      </Stack>
    </Section>
  );
}
