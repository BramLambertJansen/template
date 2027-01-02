import { useEffect, useReducer, useState } from 'react';
import { trialScreenTexts as texts } from '#core/web/copy/trial-screen.ts';
import { themes } from '#web/styles/themes.ts';
import { ActionRow, Avatar, BulkActions, Button, Dialog, PageHeader, Stack, useFormat, useToast } from '#web/ui/kit.ts';
import { AppThemeChoice } from './app-theme-choice.tsx';
import { members, type Order, type ProductId } from './trial-screen-data.ts';
import { LATEST_ID, Overview, Revenue } from './trial-screen-overview.tsx';
import { productRowId, Products, PRODUCTS_ID } from './trial-screen-products.tsx';
import { chosenLines, initialState, totalOf, trialReducer } from './trial-screen-state.ts';

// Where the focus goes after an action whose button disappears (spec trial-screen). After the render, and so after a
// closing dialog has tried to give the focus back to that button.
function useFocusAfterRender() {
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (target === null) return;
    document.getElementById(target)?.focus();
    setTarget(null);
  }, [target]);
  return setTarget;
}

interface MemberDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onChoose: (member: string) => void;
}

function MemberDialog({ open, onClose, onChoose }: MemberDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={texts.memberTitle}
    >
      <Stack as="ul" gap="sm">
        {members.map((member) => (
          <li key={member}>
            <ActionRow
              leading={<Avatar name={member} decorative />}
              title={member}
              onPress={() => {
                onChoose(member);
              }}
            />
          </li>
        ))}
      </Stack>
    </Dialog>
  );
}

// The example of a work screen (spec trial-screen): someone behind a bar puts an order on the name of a member. Sample
// data only, no API; the order is gone after a reload. One order in the source for every width. The theme choice at the
// end belongs to the trial, not to the work screen: it is the one thing here that is stored.
export function TrialScreen() {
  const [state, dispatch] = useReducer(trialReducer, initialState);
  const [choosing, setChoosing] = useState(false);
  const focus = useFocusAfterRender();
  const format = useFormat();
  const toast = useToast();
  const lines = chosenLines(state.chosen);
  const count = lines.reduce((total, line) => total + line.count, 0);

  const less = (product: ProductId) => {
    if (state.chosen[product] === 1) focus(productRowId(product));
    dispatch({ type: 'less', product });
  };
  const place = (member: string) => {
    dispatch({ type: 'place', member });
    setChoosing(false);
    focus(PRODUCTS_ID);
    toast.success(texts.ordered(member));
  };
  const undo = (order: Order) => {
    dispatch({ type: 'undo', number: order.number });
    focus(LATEST_ID);
    toast.success(texts.undone(order.member));
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={texts.title} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Revenue state={state} />
          <Products
            state={state}
            onAdd={(product) => {
              dispatch({ type: 'add', product });
            }}
            onLess={less}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Overview state={state} onUndo={undo} />
        </div>
      </div>
      <AppThemeChoice themes={themes} />
      <BulkActions
        placement="bottom"
        label={texts.barLabel}
        selectedCount={count}
        summary={count === 0 ? '' : texts.selected(count, format.cents(totalOf(lines)))}
        clearLabel={texts.clear}
        onClear={() => {
          dispatch({ type: 'clear' });
          focus(PRODUCTS_ID);
        }}
      >
        <Button
          onClick={() => {
            setChoosing(true);
          }}
        >
          {texts.chooseMember}
        </Button>
      </BulkActions>
      <MemberDialog
        open={choosing}
        onClose={() => {
          setChoosing(false);
        }}
        onChoose={place}
      />
    </div>
  );
}
