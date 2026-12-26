import { useAccount } from '../provider.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { DownloadJsonButton } from '../../ui/download-json-button.tsx';
import { Section } from '../../ui/section.tsx';
import { Text } from '../../ui/text.tsx';
import { loadExport } from './queries.ts';

// The local date (YYYY-MM-DD) of the browser, for the file name (spec privacy, "Reuse and UX").
function localDate(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');
  return `${String(at.getFullYear())}-${month}-${day}`;
}

// Spec privacy, part B (privacy/AC-10): everything the app keeps about the user themselves, as a JSON file.
export function ExportSection() {
  const texts = useAccount().texts.account.export;
  return (
    <Section title={texts.title}>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Text tone="muted">{texts.description}</Text>
          <DownloadJsonButton
            load={loadExport}
            filename={texts.filename(localDate(new Date()))}
            label={texts.download}
            busyLabel={texts.busy}
            doneLabel={texts.done}
          />
        </CardContent>
      </Card>
    </Section>
  );
}
