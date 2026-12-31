import { trialScreenTexts as texts } from '#core/web/copy/design-system.ts';
import { Avatar, Button, List, ListItem, Meter, Section, StatTile, Text, useFormat } from '#web/ui/kit.ts';
import { ordersYesterday, revenueYesterday, type Order } from './trial-screen-data.ts';
import { lowestStock, revenueChange, type TrialState } from './trial-screen-state.ts';

export const LATEST_ID = 'trial-latest';

export function Revenue({ state }: { readonly state: TrialState }) {
  const format = useFormat();
  const { percent, direction } = revenueChange(state.revenue, revenueYesterday);
  return (
    <StatTile
      look="heavy"
      label={texts.revenue}
      value={format.cents(state.revenue)}
      trend={{ direction, label: texts.revenueTrend[direction](format.number(percent)) }}
    />
  );
}

function OrdersAndStock({ state }: { readonly state: TrialState }) {
  const format = useFormat();
  const max = Math.max(state.orderCount, ordersYesterday);
  return (
    <>
      <Section title={texts.orders} framed>
        <Meter label={texts.tonight} value={state.orderCount} max={max} valueText={format.number(state.orderCount)} />
        <Meter
          label={texts.yesterday}
          value={ordersYesterday}
          max={max}
          valueText={format.number(ordersYesterday)}
          tone={1}
        />
      </Section>
      <Section title={texts.almostEmpty} framed>
        {lowestStock(state.stock).map(({ id, full, kind }) => (
          <Meter
            key={id}
            label={texts.productNames[id]}
            value={state.stock[id]}
            max={full}
            valueText={texts.share(format.number(state.stock[id]), format.number(full))}
            tone={kind}
          />
        ))}
      </Section>
    </>
  );
}

function OrderItem({ order, onUndo }: { readonly order: Order; readonly onUndo: (order: Order) => void }) {
  const format = useFormat();
  const lines = order.lines.map((line) => texts.line(line.count, texts.productNames[line.product])).join(', ');
  const time = order.at === null ? texts.justNow : format.time(order.at);
  return (
    <ListItem
      leading={<Avatar name={order.member} decorative />}
      title={
        <span className="flex flex-wrap items-start justify-between gap-x-3">
          <span className="min-w-0 flex-1 break-words">{order.member}</span>
          <span className="shrink-0">{format.cents(order.amount)}</span>
        </span>
      }
      description={`${lines} · ${time}`}
      actions={
        <Button
          variant="ghost"
          aria-label={texts.undoName(order.number, order.member)}
          onClick={() => {
            onUndo(order);
          }}
        >
          {texts.undo}
        </Button>
      }
    />
  );
}

export function Overview({ state, onUndo }: { readonly state: TrialState; readonly onUndo: (order: Order) => void }) {
  return (
    <>
      <OrdersAndStock state={state} />
      <Section id={LATEST_ID} title={texts.latest}>
        {state.orders.length === 0 ? (
          <Text tone="muted">{texts.noOrders}</Text>
        ) : (
          <List>
            {state.orders.map((order) => (
              <OrderItem key={order.number} order={order} onUndo={onUndo} />
            ))}
          </List>
        )}
      </Section>
    </>
  );
}
