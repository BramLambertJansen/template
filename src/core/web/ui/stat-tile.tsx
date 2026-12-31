import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { useId } from 'react';
import { assert } from '#core/shared/assert.ts';
import { NavLink } from './nav-link.tsx';

export interface StatTileTrend {
  readonly direction: 'up' | 'down' | 'flat';
  readonly label: string;
}
export interface StatTileLink {
  readonly href: string;
  readonly label: string;
}
export interface StatTileProps {
  readonly label: string;
  readonly value: string;
  readonly description?: string;
  readonly trend?: StatTileTrend;
  readonly link?: StatTileLink;
  // heavy: the deep card with the large figure, at most one per screen.
  readonly look?: 'plain' | 'heavy';
}

const trendIcons = { up: ArrowUp, down: ArrowDown, flat: Minus };

// The link overrides every sidebar colour of NavLink (base, hover and current) with the card pair.
const linkClasses =
  'self-start px-0 text-card-foreground underline underline-offset-4 hover:bg-transparent hover:text-card-foreground aria-[current=page]:bg-transparent aria-[current=page]:text-card-foreground';

function filled(text: string): boolean {
  return text.trim() !== '';
}

// KPI tile (spec ui-weergave-basis). The app formats the value with format; the direction of the trend is in icon and
// text, never in colour alone.
/** @purpose Box with one headline number and whether it goes up or down, for a dashboard. Also: kpi, key metric, statistic, counter. */
export function StatTile({ label, value, description, trend, link, look = 'plain' }: StatTileProps) {
  assert(filled(label) && filled(value), 'StatTile needs a label and a value');
  assert(trend === undefined || filled(trend.label), 'StatTile trend needs a label');
  assert(link === undefined || (filled(link.label) && filled(link.href)), 'StatTile link needs a label and an href');
  const labelId = useId();
  const TrendIcon = trendIcons[trend?.direction ?? 'flat'];
  if (look === 'heavy') return heavyTile({ labelId, label, value, description, trend, link, TrendIcon });
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="surface flex min-w-0 flex-col gap-2 rounded-card border-card-width bg-card p-6 text-card-foreground"
    >
      <p id={labelId} className="text-sm font-medium text-muted-foreground">
        {label}
      </p>
      <p className="min-w-0 text-2xl font-semibold break-words">{value}</p>
      {description === undefined ? null : <p className="text-sm text-muted-foreground">{description}</p>}
      {trend === undefined ? null : (
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          <TrendIcon aria-hidden="true" className="size-4 shrink-0" />
          {trend.label}
        </p>
      )}
      {link === undefined ? null : (
        <NavLink href={link.href} aria-current={undefined} className={linkClasses}>
          {link.label}
        </NavLink>
      )}
    </div>
  );
}

// The heavy card: every text in --hero-foreground at full strength, top left, clear of the glow (styles/index.css).
const heavyLinkClasses =
  'self-start px-0 text-hero-foreground underline underline-offset-4 hover:bg-transparent hover:text-hero-foreground ' +
  'focus-visible:ring-hero-foreground focus-visible:ring-offset-hero aria-[current=page]:bg-transparent ' +
  'aria-[current=page]:text-hero-foreground';

// A piece of StatTile, not a component of its own: lower case, so the catalogue does not list it.
function heavyTile(props: {
  readonly labelId: string;
  readonly label: string;
  readonly value: string;
  readonly description: string | undefined;
  readonly trend: StatTileTrend | undefined;
  readonly link: StatTileLink | undefined;
  readonly TrendIcon: (typeof trendIcons)['up'];
}) {
  const { labelId, label, value, description, trend, link, TrendIcon } = props;
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      // Less padding with large text on a phone, so the figure keeps its room.
      className="surface flex min-w-0 flex-col items-start gap-2 rounded-card border-card-width p-6 hero-surface large-text:px-3"
    >
      {/* The glow starts right of the middle: a long label wraps before it. */}
      <p id={labelId} className="max-w-1/2 min-w-0 text-base font-medium break-words">
        {label}
      </p>
      <p className="max-w-full min-w-0 text-figure font-semibold tracking-title break-words tabular-nums">{value}</p>
      {description === undefined ? null : <p className="text-sm">{description}</p>}
      {trend === undefined ? null : (
        <p className="flex items-center gap-1 text-sm font-medium">
          <TrendIcon aria-hidden="true" className="size-4 shrink-0" />
          {trend.label}
        </p>
      )}
      {link === undefined ? null : (
        <NavLink href={link.href} aria-current={undefined} className={heavyLinkClasses}>
          {link.label}
        </NavLink>
      )}
    </div>
  );
}
