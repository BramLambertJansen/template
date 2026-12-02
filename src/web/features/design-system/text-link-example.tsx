import { Section, TextLink } from '#web/ui/index.ts';

// Spec text-link/AC-5: TextLink in de catalogus, vak Acties.
export function TextLinkSection() {
  return (
    <Section
      id="example-text-link"
      title="TextLink"
      description="Een link naar een andere pagina binnen de app. Voor een actie gebruik je Button."
      framed
    >
      <div className="flex flex-col gap-2">
        <TextLink href="/account">Naar Mijn account</TextLink>
        <TextLink href="/admin/accounts">Terug naar accounts</TextLink>
      </div>
    </Section>
  );
}
