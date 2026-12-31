import { Minus } from 'lucide-react';
import { trialScreenTexts as texts } from '#core/web/copy/design-system.ts';
import { useListSearch } from '#core/web/lib/list-search.ts';
import { ActionRow, Avatar, Button, Inline, Section, Stack, useFormat } from '#web/ui/kit.ts';
import { products, type Product, type ProductId } from './trial-screen-data.ts';
import type { TrialState } from './trial-screen-state.ts';

export const PRODUCTS_ID = 'trial-products';
export const productRowId = (product: ProductId) => `trial-product-${product}`;

const KINDS = ['all', 'beer', 'soft', 'wine', 'other'] as const;

// The chosen kind stands in the address, so Back restores the one before; an unknown value shows all.
function Kinds({ kind, onChoose }: { readonly kind: string; readonly onChoose: (kind: string) => void }) {
  return (
    <Inline role="group" aria-label={texts.kindsLabel}>
      {KINDS.map((id) => (
        <Button
          key={id}
          variant={id === kind ? 'primary' : 'outline'}
          aria-pressed={id === kind}
          onClick={() => {
            onChoose(id);
          }}
        >
          {texts.kinds[id]}
        </Button>
      ))}
    </Inline>
  );
}

interface ProductRowProps {
  readonly product: Product;
  readonly stock: number;
  readonly chosen: number;
  readonly onAdd: () => void;
  readonly onLess: () => void;
}

// "One less" stands beside the row, not in it.
function ProductRow({ product, stock, chosen, onAdd, onLess }: ProductRowProps) {
  const format = useFormat();
  const { id, unit, price, kind, icon } = product;
  const name = texts.productNames[id];
  const left = stock - chosen;
  const description =
    stock === 0
      ? texts.out
      : left === 0
        ? texts.nothingLeft(texts.units[unit])
        : texts.left(texts.units[unit], format.number(left));
  return (
    <li className="flex flex-wrap items-center justify-end gap-2">
      <div className="min-w-32 flex-1">
        <ActionRow
          id={productRowId(id)}
          leading={<Avatar name={name} icon={icon} kind={kind} size="lg" decorative />}
          title={name}
          description={description}
          trailing={format.cents(price)}
          count={chosen}
          countLabel={texts.chosen(format.number(chosen))}
          unavailable={left === 0}
          onPress={onAdd}
        />
      </div>
      {chosen === 0 ? null : (
        <Button variant="outline" size="icon" aria-label={texts.oneLess(name)} onClick={onLess}>
          <Minus aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

interface ProductsProps {
  readonly state: TrialState;
  readonly onAdd: (product: ProductId) => void;
  readonly onLess: (product: ProductId) => void;
}

export function Products({ state, onAdd, onLess }: ProductsProps) {
  const { search, setFilter } = useListSearch();
  const kind = KINDS.find((id) => id === search['kind']) ?? 'all';
  return (
    <Section id={PRODUCTS_ID} title={texts.products}>
      <Kinds
        kind={kind}
        onChoose={(id) => {
          setFilter('kind', id === 'all' ? undefined : id);
        }}
      />
      <Stack as="ul" gap="sm">
        {products
          .filter((product) => kind === 'all' || product.category === kind)
          .map((product) => (
            <ProductRow
              key={product.id}
              product={product}
              stock={state.stock[product.id]}
              chosen={state.chosen[product.id] ?? 0}
              onAdd={() => {
                onAdd(product.id);
              }}
              onLess={() => {
                onLess(product.id);
              }}
            />
          ))}
      </Stack>
    </Section>
  );
}
