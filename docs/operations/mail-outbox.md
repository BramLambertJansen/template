# Mail-outbox: uitnodigingen vinden en herstellen

Runbook bij ADR 0050 punt 4 en de spec [mail-outbox](../template/specs/mail-outbox.md). Uitnodigen en opnieuw uitnodigen zetten in
de transactie van de admin alleen `{kind, user_id}` in `app.mail_outbox` (`app.enqueue_mail`, `src/api/routes/accounts.ts`). De
taak `core.mail` (nummer 3, `src/core/api/jobs/mail-job.ts`) draait elke 5 s (`MAIL_JOBS_INTERVAL_SECONDS`), claimt per ronde
hooguit 10 rijen, elk met een eigen lease van 5 min, maakt pas bij verzenden de link (`sendCoreMail`,
`src/core/api/auth/core-mail.ts`) en markeert de uitkomst. In de rij staat nooit een adres, link, token of tekst van de
mailserver; de log van de taak ook niet.

## Een mislukte uitnodiging vinden

De accountlijst toont bij een uitgenodigd account "Uitgenodigd · mail mislukt" als de laatste uitnodiging definitief mislukt is,
en "Uitgenodigd · mail in de wachtrij" zolang hij nog in de rij staat (spec mail-outbox, deel C). De lijst leest de kolom
`invitation` van `app.accounts` (`queued`, `sent`, `failed`) en toont die als `uitnodiging` (`wachtrij`, `verstuurd`, `mislukt`);
bij `verstuurd` of geen rij staat alleen "Uitgenodigd". De lijst ververst niet vanzelf.

In de database (als eigenaar van de migraties) staat de oorzaak in `last_error` van de nieuwste `core.invitation`-rij van de
gebruiker: `select attempts, send_after, sent_at, failed_at, last_error from app.mail_outbox where user_id = '<id>' order by
created_at desc limit 1`.

De log van de taak geeft per mislukte verzending één JSON-regel met alleen de code, bijvoorbeeld
`{"job":"core.mail","outcome":"mail_failed","error":"SMTP_ERROR"}`, en `"outcome":"lease_lost"` als een trage poging zijn lease
kwijt was (een nieuwere poging bepaalt dan de uitkomst).

## Wat de eindcodes betekenen

- `SMTP_ERROR`: de mailserver weigerde de mail of was onbereikbaar. Er is niets aangekomen. Na 5 pogingen staat de rij op
  mislukt; herstel de mailserver en nodig daarna opnieuw uit.
- `INTERNAL_ERROR`: de laatste poging had geen uitkomst (de lease verliep of de taak stopte tussen verzenden en markeren), dus de
  mail kan wel zijn aangekomen; of de worker liep tegen een onverwachte fout aan (bijvoorbeeld de database), en dan ging er geen
  mail. Welke van de twee het was, is aan de rij niet te zien. Laat daarom eerst de mailbox van de gebruiker nakijken of de
  uitnodiging toch ontvangen is; pas als hij er niet is, opnieuw uitnodigen.
- `ALREADY_ACTIVE`: het account heeft intussen een wachtwoord (een eerdere link is gebruikt). Er ging geen mail; niets te doen.
- `NOT_FOUND`: het account bestaat niet meer. Er ging geen mail; niets te doen.

## Herstellen

Kies in de accountlijst in het actiemenu van de rij "Opnieuw uitnodigen". Dat maakt de vorige link direct ongeldig en zet een
nieuwe rij in de outbox; staat er nog een wachtende rij (ook een in backoff), dan gaat die bij de volgende ronde, zonder tweede
rij. De mail gaat binnen enkele seconden.

## SMTP-storing

Is de mailserver onbereikbaar, dan slaagt uitnodigen gewoon (de route schrijft alleen de rij). De taak probeert elke rij opnieuw
na 1, 5, 15 en 60 minuten (`MAIL_BACKOFF_SECONDS`), in totaal 5 pogingen (`MAIL_MAX_ATTEMPTS`); daarna staat de rij op mislukt
met `SMTP_ERROR`. Is SMTP binnen die pogingen hersteld, dan gaat de mail vanzelf bij de volgende poging; daarna is opnieuw
uitnodigen nodig.

## Stoppen met een hangende SMTP-verbinding

De SMTP-verbinding heeft geen timeouts (besluit OV-12, `src/core/api/mail/smtp.ts`). Hangt een verzending, dan wacht `stop()`
van de runner op die ronde (tegelijk met de drain van lopende requests) en worden de pools pas daarna gesloten. Wachten en
sluiten vallen samen binnen één deadline van `SHUTDOWN_TIMEOUT_MS` (`src/core/api/http/serve.ts`): op de deadline sluiten de
pools toch en de hangende verzending rolt terug als het proces eindigt; stopt het proces daarna niet, dan stopt de host het hard. Dat is veilig: de geclaimde rij is niet gemarkeerd, de lease verloopt en een volgende ronde (op deze of een
andere instantie) verstuurt de mail opnieuw (at-least-once, hieronder).

## At-least-once: een mail kan twee keer gaan

De outbox verstuurt at-least-once: stopt de taak tussen verzenden en markeren, of duurt een verzending langer dan de lease, dan
kan dezelfde uitnodiging twee keer gaan. Elke verzending maakt een nieuwe link en wist de oude, dus alleen de nieuwste link
werkt; een oudere geeft "link ongeldig" (`INVITATION_INVALID`). Vraagt een gebruiker naar een link die niet werkt: de nieuwste
mail gebruiken, of opnieuw uitnodigen. Per rij gaan er hooguit 5 verzendingen uit.

## Opruimen

Rijen ouder dan 30 dagen ruimt `core.purge` op (`app.retention`); de status in de lijst valt dan terug op "Uitgenodigd".

## Resetlinks

"Link sturen" bij een actief account gaat ook via de outbox (`core.password_reset`, spec mail-outbox, deel D;
`src/api/routes/accounts.ts`, `src/core/api/auth/core-mail.ts`). Een resetlink die niet aankomt staat niet in de accountlijst
(de kolom `invitation` leest alleen `core.invitation`); zoek de rij met `kind = 'core.password_reset'` in `app.mail_outbox`.
`NOT_FOUND` betekent hier ook dat het account intussen niet meer actief is (geblokkeerd, gedeactiveerd of weer uitgenodigd).
Herstel: opnieuw een resetlink sturen (actiemenu, "Link sturen"); dat maakt de vorige link ongeldig.
