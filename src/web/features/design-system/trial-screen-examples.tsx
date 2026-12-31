import { useState } from 'react';
import { trialScreenTexts as texts } from '#core/web/copy/design-system.ts';
import { ActionRow, BulkActions, Button, Section, Stack, TextLink } from '#web/ui/kit.ts';

// Spec trial-screen: the link to the example screen and the bar that stays at the bottom, in the tab Patterns.
function BottomBarExample() {
  const [count, setCount] = useState(0);
  return (
    <Section
      id="example-bottom-bar"
      title="BulkActions at the bottom"
      description="With something chosen the bar stays at the bottom of the window."
      framed
    >
      <Stack as="ul" gap="sm">
        <li>
          <ActionRow
            title="Add an item"
            onPress={() => {
              setCount((current) => current + 1);
            }}
          />
        </li>
      </Stack>
      <BulkActions
        placement="bottom"
        label="Actions for the chosen items"
        selectedCount={count}
        summary={count === 0 ? '' : `${String(count)} chosen`}
        clearLabel="Clear items"
        onClear={() => {
          setCount(0);
        }}
      >
        <Button
          onClick={() => {
            setCount(0);
          }}
        >
          Done
        </Button>
      </BulkActions>
    </Section>
  );
}

export function TrialScreenExamples() {
  return (
    <>
      <Section
        id="example-screen"
        title="Example screen"
        description="One complete work screen with sample data, to copy the shape of."
        framed
      >
        <TextLink href="/design-system/example">{texts.link}</TextLink>
      </Section>
      <BottomBarExample />
    </>
  );
}
