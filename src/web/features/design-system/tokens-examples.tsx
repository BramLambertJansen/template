import { DescriptionList, Heading, Section, Stack, Text, TokenSwatch, TypeSample } from '#web/ui/kit.ts';

// Spec semantische-tokens (3c): the tokens visible on /design-system. Every colour and every typography variant is
// there verbatim (check:catalogus and test/ui/tokens-catalog.test.ts); in the template
// `node scripts/kit/facts.mjs tokens` lists each token with its source.

function ColorTokens() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <TokenSwatch color="background" />
      <TokenSwatch color="foreground" />
      <TokenSwatch color="card" />
      <TokenSwatch color="card-foreground" />
      <TokenSwatch color="popover" />
      <TokenSwatch color="popover-foreground" />
      <TokenSwatch color="primary" />
      <TokenSwatch color="primary-foreground" />
      <TokenSwatch color="secondary" />
      <TokenSwatch color="secondary-foreground" />
      <TokenSwatch color="muted" />
      <TokenSwatch color="muted-foreground" />
      <TokenSwatch color="accent" />
      <TokenSwatch color="accent-foreground" />
      <TokenSwatch color="destructive" />
      <TokenSwatch color="destructive-foreground" />
      <TokenSwatch color="success" />
      <TokenSwatch color="success-foreground" />
      <TokenSwatch color="warning" />
      <TokenSwatch color="warning-foreground" />
      <TokenSwatch color="border" />
      <TokenSwatch color="input" />
      <TokenSwatch color="ring" />
      <TokenSwatch color="sidebar" />
      <TokenSwatch color="sidebar-foreground" />
      <TokenSwatch color="sidebar-accent" />
      <TokenSwatch color="sidebar-accent-foreground" />
      <TokenSwatch color="hero" />
      <TokenSwatch color="hero-foreground" />
      <TokenSwatch color="hero-glow" />
      <TokenSwatch color="hero-deep" />
      <TokenSwatch color="chart-1" />
      <TokenSwatch color="chart-2" />
      <TokenSwatch color="chart-3" />
      <TokenSwatch color="chart-4" />
      <TokenSwatch color="chart-foreground" />
    </div>
  );
}

function TypeTokens() {
  return (
    <Stack gap="sm">
      <TypeSample size="sm" weight="normal" family="sans" />
      <TypeSample size="base" weight="normal" />
      <TypeSample size="lg" weight="normal" />
      <TypeSample size="xl" weight="normal" />
      <TypeSample size="2xl" weight="normal" />
      <TypeSample size="base" weight="medium" />
      <TypeSample size="base" weight="semibold" />
      <TypeSample size="sm" family="mono" />
    </Stack>
  );
}

const DENSITY = [
  { id: 'control', term: 'min-h-control', value: '--density-control · default 3rem (never below 44 px)' },
];

const LAYERS = [
  { id: 'sticky', term: 'z-sticky', value: '--layer-sticky · default 10' },
  { id: 'dropdown', term: 'z-dropdown', value: '--layer-dropdown · default 20' },
  { id: 'overlay', term: 'z-overlay', value: '--layer-overlay · default 30' },
  { id: 'modal', term: 'z-modal', value: '--layer-modal · default 40' },
  { id: 'toast', term: 'z-toast', value: '--layer-toast · default 50' },
];

const MOTION = [
  { id: 'fast', term: 'duration-fast', value: '--motion-fast · default 150ms' },
  { id: 'normal', term: 'duration-normal', value: '--motion-normal · default 200ms' },
  { id: 'standard', term: 'ease-standard', value: '--motion-ease-standard · default cubic-bezier(0.4, 0, 0.2, 1)' },
  { id: 'out', term: 'ease-out', value: '--motion-ease-out · default cubic-bezier(0.23, 1, 0.32, 1)' },
];

export function TokensExamples() {
  return (
    <Section
      id="example-tokens"
      title="Tokens"
      description="The basis of the appearance: all other components use these values."
      framed
    >
      <Text tone="muted">
        Colour, typography, density, layers and motion from the tokens; an app adjusts them in src/web/styles/theme.css.
      </Text>
      <Heading level={3}>Colour</Heading>
      <ColorTokens />
      <Heading level={3}>Typography</Heading>
      <TypeTokens />
      <Text tone="muted">h1 to h4: --font-family-heading · default unset, the typeface of the text around them.</Text>
      <Heading level={3}>Density</Heading>
      <DescriptionList items={DENSITY} />
      <Heading level={3}>Layers</Heading>
      <DescriptionList items={LAYERS} />
      <Heading level={3}>Motion</Heading>
      <DescriptionList items={MOTION} />
    </Section>
  );
}
