import { Card, CardContent, Heading, Inline, Section, Stack, StatusBadge, Text } from '#web/ui/kit.ts';

function Items() {
  return (
    <>
      <Text as="span">First</Text>
      <Text as="span">Second</Text>
      <Text as="span">Third</Text>
    </>
  );
}

function TextExamples() {
  return (
    <Stack gap="sm">
      <Text size="base" tone="default" weight="normal">
        Default text in the base size.
      </Text>
      <Text size="sm">Small text.</Text>
      <Text tone="muted">Muted explanation.</Text>
      <Text weight="medium">Emphasis with medium weight.</Text>
      <Text as="span">Text in a span.</Text>
      <Text as="div">Text in a div.</Text>
      <Card>
        <CardContent>
          <Text tone="muted">Muted explanation on a card.</Text>
        </CardContent>
      </Card>
    </Stack>
  );
}

function StackExamples() {
  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Text size="sm" tone="muted">
          Gap xs
        </Text>
        <Items />
      </Stack>
      <Stack gap="sm">
        <Text size="sm" tone="muted">
          Gap sm
        </Text>
        <Items />
      </Stack>
      <Stack gap="md">
        <Text size="sm" tone="muted">
          Gap md
        </Text>
        <Items />
      </Stack>
      <Stack gap="lg">
        <Text size="sm" tone="muted">
          Gap lg
        </Text>
        <Items />
      </Stack>
      <Stack gap="xl">
        <Text size="sm" tone="muted">
          Gap xl
        </Text>
        <Items />
      </Stack>
      <Stack as="ul" gap="xs">
        <li>First</li>
        <li>Second</li>
        <li>Third</li>
      </Stack>
      <Stack as="ol" gap="xs">
        <li>First</li>
        <li>Second</li>
        <li>Third</li>
      </Stack>
      <Stack as="section" aria-label="Example section">
        <Items />
      </Stack>
    </Stack>
  );
}

function InlineExamples() {
  return (
    <Stack gap="lg">
      <Inline gap="xs">
        <Text size="sm" tone="muted">
          Gap xs
        </Text>
        <Items />
      </Inline>
      <Inline gap="sm">
        <Text size="sm" tone="muted">
          Gap sm
        </Text>
        <Items />
      </Inline>
      <Inline gap="md">
        <Text size="sm" tone="muted">
          Gap md
        </Text>
        <Items />
      </Inline>
      <Inline gap="lg">
        <Text size="sm" tone="muted">
          Gap lg
        </Text>
        <Items />
      </Inline>
      <Inline gap="xl">
        <Text size="sm" tone="muted">
          Gap xl
        </Text>
        <Items />
      </Inline>
      <Inline align="start">
        <Text size="sm" tone="muted">
          Alignment start
        </Text>
        <StatusBadge>Draft</StatusBadge>
        <Text as="span">First</Text>
      </Inline>
      <Inline align="center">
        <Text size="sm" tone="muted">
          Alignment center
        </Text>
        <StatusBadge>Draft</StatusBadge>
        <Text as="span">First</Text>
      </Inline>
      <Inline align="baseline">
        <Text size="sm" tone="muted">
          Alignment baseline
        </Text>
        <StatusBadge>Draft</StatusBadge>
        <Text as="span">First</Text>
      </Inline>
      <Inline justify="start">
        <Text size="sm" tone="muted">
          Distribution start
        </Text>
        <Items />
      </Inline>
      <Inline justify="between">
        <Text size="sm" tone="muted">
          Distribution between
        </Text>
        <Items />
      </Inline>
      <Inline justify="end">
        <Text size="sm" tone="muted">
          Distribution end
        </Text>
        <Items />
      </Inline>
    </Stack>
  );
}

export function TypographyExamples() {
  return (
    <Section
      id="example-typografie"
      title="Text, Heading, Stack and Inline"
      description="Text, headings and spacing; use these instead of your own classes."
      framed
    >
      <TextExamples />
      <Stack gap="sm">
        <Heading level={2}>Heading of level 2</Heading>
        <Heading level={3}>Heading of level 3</Heading>
        <Heading level={4}>Heading of level 4</Heading>
      </Stack>
      <StackExamples />
      <InlineExamples />
    </Section>
  );
}
