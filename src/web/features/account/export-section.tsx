import { copy } from '#web/copy/ui.ts';
import { Card, CardContent, DownloadJsonButton, Section, Text } from '#web/ui/index.ts';
import { loadExport } from './queries.ts';

// De lokale datum (YYYY-MM-DD) van de browser, voor de bestandsnaam (spec privacy, "Hergebruik en UX").
function localDate(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');
  return `${String(at.getFullYear())}-${month}-${day}`;
}

// Spec privacy, deel B (privacy/AC-10): alles wat de app over de eigen gebruiker bewaart, als JSON-bestand.
export function ExportSection() {
  const texts = copy.account.export;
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
