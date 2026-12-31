import { Beer, Coffee, CupSoda, Wine } from 'lucide-react';
import { useState } from 'react';
import { cents } from '#core/shared/money.ts';
import { accountPaths } from '#shared/account.ts';
import { ActionRow, Avatar, Image, Inline, Meter, Section, Stack, StatTile, Text, useFormat } from '#web/ui/kit.ts';

// Examples of spec ui-weergave-basis, local sample data only (R-WEB-08).
function AvatarSection() {
  return (
    <Section id="example-avatar" title="Avatar" description="Profile photo or initials, in three sizes." framed>
      <Inline gap="md" className="flex-wrap">
        <Avatar name="Anna Vaughan" size="sm" />
        <Avatar name="Anna Vaughan" size="md" />
        <Avatar name="Anna Vaughan" size="lg" />
        <Avatar name="Élodie" />
        <Avatar name="Anna Vaughan" src="/gallery-architecture.svg" />
        <Avatar name="Bert Johnson" src="/gallery-missing.svg" />
      </Inline>
      <Inline>
        <Avatar name="Anna Vaughan" decorative />
        <Text as="span">Anna Vaughan</Text>
      </Inline>
      <Inline gap="md">
        <Avatar name="Soft drinks" icon={CupSoda} kind={1} size="lg" />
        <Avatar name="Beer" icon={Beer} kind={2} size="lg" />
        <Avatar name="Coffee" icon={Coffee} kind={3} size="lg" />
        <Avatar name="Wine" icon={Wine} kind={4} size="lg" />
      </Inline>
    </Section>
  );
}

function ActionRowSection() {
  const [count, setCount] = useState(0);
  return (
    <Section id="example-action-row" title="ActionRow" description="A whole row that is one button." framed>
      <Stack as="ul" gap="sm">
        <li>
          <ActionRow
            leading={<Avatar name="Wheat beer" icon={Beer} kind={2} size="lg" decorative />}
            title="Wheat beer"
            description="Tap to count it"
            trailing="3.50"
            count={count}
            countLabel={`${String(count)} chosen`}
            onPress={() => {
              setCount((current) => current + 1);
            }}
          />
        </li>
        <li>
          <ActionRow
            leading={<Avatar name="Orange soda" icon={CupSoda} kind={1} size="lg" decorative />}
            title="Orange soda"
            description="Out"
            unavailable
            onPress={() => undefined}
          />
        </li>
      </Stack>
    </Section>
  );
}

function MeterSection() {
  return (
    <Section id="example-meter" title="Meter" description="Which share of a maximum is reached." framed>
      <Meter label="Tonight" value={138} max={138} valueText="138" />
      <Meter label="Soft drinks" value={18} max={24} valueText="18 of 24" tone={1} />
      <Meter label="Beer" value={12} max={24} valueText="12 of 24" tone={2} />
      <Meter label="Other" value={6} max={24} valueText="6 of 24" tone={3} />
      <Meter label="Wine" value={0} max={24} valueText="0 of 24" tone={4} />
      <Meter label="Yesterday" value={121} max={138} valueText="121" tone="primary" />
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
  // The heavy card has a section of its own: the one above shows the grid of plain tiles.
  return (
    <>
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
          <StatTile label="Longest queue" value="Customer-Service-Northeast-Netherlands" look="plain" />
        </div>
      </Section>
      <Section id="example-stat-tile-heavy" title="Heavy StatTile" description="At most one per screen." framed>
        <StatTile
          look="heavy"
          label="Revenue tonight"
          value={format.cents(cents(41235))}
          trend={{ direction: 'up', label: '12% more than yesterday' }}
        />
      </Section>
    </>
  );
}

export function DisplayBasicsExamples() {
  return (
    <>
      <AvatarSection />
      <ImageSection />
      <StatTileSection />
      <ActionRowSection />
      <MeterSection />
    </>
  );
}
