import { cents } from '#core/shared/money.ts';
import { accountPaths } from '#shared/account.ts';
import { Avatar, Image, Inline, Section, Stack, StatTile, Text, useFormat } from '#web/ui/kit.ts';

// Examples of spec ui-weergave-basis, local sample data only (R-WEB-08).
function AvatarSection() {
  return (
    <Section id="example-avatar" title="Avatar" description="Profile photo or initials, in three sizes." framed>
      <Inline gap="md" className="flex-wrap">
        <Avatar name="Anna de Vries" size="sm" />
        <Avatar name="Anna de Vries" size="md" />
        <Avatar name="Anna de Vries" size="lg" />
        <Avatar name="Élodie" />
        <Avatar name="Anna de Vries" src="/gallery-architecture.svg" />
        <Avatar name="Bert Jansen" src="/gallery-missing.svg" />
      </Inline>
      <Inline>
        <Avatar name="Anna de Vries" decorative />
        <Text as="span">Anna de Vries</Text>
      </Inline>
    </Section>
  );
}

const landscape = { src: '/gallery-landscape.svg', alt: 'Green mountains with a yellow sun' };
const unavailable = 'Image not available.';

function ImageSection() {
  return (
    <Section id="example-image" title="Image" description="Single image with a fixed aspect ratio." framed>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stack gap="sm">
          <Image {...landscape} ratio="square" unavailableText={unavailable} />
          <Text>Square</Text>
        </Stack>
        <Stack gap="sm">
          <Image {...landscape} ratio="video" unavailableText={unavailable} />
          <Text>Wide (16:9)</Text>
        </Stack>
        <Stack gap="sm">
          <Image {...landscape} ratio="portrait" unavailableText={unavailable} />
          <Text>Portrait (3:4)</Text>
        </Stack>
        <Image src="/gallery-missing.svg" alt="Missing example" unavailableText={unavailable} />
        <Stack gap="sm">
          <Image src="/gallery-architecture.svg" alt="" decorative unavailableText={unavailable} />
          <Text>Decorative (empty alt)</Text>
        </Stack>
      </div>
    </Section>
  );
}

function StatTileSection() {
  const format = useFormat();
  return (
    <Section id="example-stat-tile" title="StatTile" description="KPI tiles for a dashboard, in a grid." framed>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Active accounts"
          value={format.number(1234)}
          trend={{ direction: 'up', label: '12% more than last month' }}
          link={{ href: accountPaths.accounts, label: 'View accounts' }}
        />
        <StatTile
          label="Revenue this month"
          value={format.cents(cents(1234567))}
          trend={{ direction: 'flat', label: 'Same as last month' }}
        />
        <StatTile
          label="Open tasks"
          value={format.number(8)}
          trend={{ direction: 'down', label: '3 fewer than last week' }}
          description="Tasks without an owner do not count."
        />
        <StatTile label="Langste wachtrij" value="Customer-Service-Northeast-Netherlands" />
      </div>
    </Section>
  );
}

export function DisplayBasicsExamples() {
  return (
    <>
      <AvatarSection />
      <ImageSection />
      <StatTileSection />
    </>
  );
}
