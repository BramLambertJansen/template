import { useState } from 'react';
import { AsyncView, Field, Select } from '#web/ui/kit.ts';
import { useStateExampleQuery } from './queries.ts';

export function AsyncStatesExample() {
  const [choice, setChoice] = useState({ mode: 'data', run: 0 });
  const query = useStateExampleQuery(choice.mode, choice.run);
  return (
    <div className="flex flex-col gap-4">
      <p>Choose a state. Loading stays visible; Try again recovers from the example error without an API call.</p>
      <Field id="async-example-mode" label="AsyncView state">
        <Select
          id="async-example-mode"
          value={choice.mode}
          options={[
            { value: 'data', label: 'Result' },
            { value: 'loading', label: 'Loading' },
            { value: 'error', label: 'Error with retry' },
            { value: 'empty', label: 'Empty: default text' },
          ]}
          onChange={(event) => {
            setChoice({ mode: event.currentTarget.value, run: choice.run + 1 });
          }}
        />
      </Field>
      <AsyncView query={query} isEmpty={(items) => items.length === 0}>
        {(items) => <p>{items.join(' ')}</p>}
      </AsyncView>
    </div>
  );
}
