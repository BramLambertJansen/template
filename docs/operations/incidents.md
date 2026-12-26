# Incidents

What to do when an app is down, wrong or possibly leaking data. For the person who operates it. The order is always: limit the
harm, keep the evidence, repair, learn. An app fills in the first table before it holds real personal data.

## Fill in per app

| What | Value |
|---|---|
| Who leads an incident, and who replaces them | `<name, phone>` |
| Host: console, logs, how to roll back to the previous image | `<link>` |
| Database: console, backups | `<link>` |
| Secret manager | `<link>` |
| Who decides on a report to the supervisory authority | `<name>` |
| Where the incident notes and the data breach register are | `<link>` |
| How users are told | `<channel>` |

## The first ten minutes

1. Write down the time you noticed it. For a data breach the legal deadline runs from the moment you know.
2. Look from the outside: `GET /api/health` (the process runs, with `version` and, if the image has it, `build`) and
   `GET /api/ready` (it reaches the database).
3. Ask what changed last: a release, a migration, a secret, a setting at the host.
4. Choose the row below that fits. Is data leaking or being damaged right now? Take the app offline at the host first: the
   template has no maintenance mode.

| What you see | First step |
|---|---|
| Broken since a release | Roll the code back at the host. The database only goes forward, with a new migration (R-REL-02) |
| `health` fails | Read the start-up log: `env()` names every wrong variable at once, never its value. For [`BETTER_AUTH_SECRETS`](auth-key-rotation.md#the-api-refuses-the-value) read there first how to correct it. Then restart or roll back |
| `health` works, `ready` gives 503 | The database is unreachable, slow or refuses the login: look at its console, then [rotating a database password](rollen.md#rotating-a-secret) |
| One account is abused | An administrator blocks it on `/admin/accounts`; its sessions end at once. To give it back: [A request that turns out to be false](eerste-admin.md#a-request-that-turns-out-to-be-false) |
| An administrator account is abused | Another administrator blocks it. None left: `pnpm admin:create --email <address> --reset-mfa --reset-password` ([runbook](eerste-admin.md)). Always both flags: with one of them the attacker can still get in |
| `AUTH_SECRET` leaked, or every session has to end | [Rotating `AUTH_SECRET`](auth-key-rotation.md) |
| A database password leaked | [Rotating a secret](rollen.md#rotating-a-secret), then close existing connections: they keep working until they end. Could someone have read the data? Then also step 2 of [After a leak](auth-key-rotation.md#after-a-leak) |
| An external service fails or leaks | `pnpm integration:switch --name <name> --off`; running instances follow within 30 seconds. Then replace its key at that service |
| Mail does not arrive | [Mail outbox](mail-outbox.md) |
| A background job fails | [Background jobs](achtergrondtaken.md) |
| Data is lost or damaged | Stop writes by taking the app offline, and do not restore over the running database. See "Not there yet" |

## Keep the evidence

Do this before you repair, unless waiting makes the harm bigger.

- Save the log of the host for the period: many hosts delete it after days. A user who saw an error can give the text after
  "Referentie:"; that is the `requestId` in the log.
- Read the audit log. It is append-only and stays for a year. There is no screen; in your own terminal, as
  `app_migrator`:

  ```sql
  begin read only;
  select at, actor_id, db_role, action, target_type, target_id, request_id
  from app.audit_log where at >= now() - interval '7 days' order by at;
  rollback;
  ```

- Do not delete an account or rows that are part of the incident; block the account.
- Note every step with its time. No personal data, secrets or log lines with user IDs in an issue, a PR or an agent session.
  A weakness that is still open goes to the owner directly, never into an issue or PR.

## Is personal data involved?

A breach is also data that was lost or changed, or that the wrong person could see. In the Netherlands, under the GDPR (AVG):

- **Report** to the Autoriteit Persoonsgegevens without delay and within 72 hours after you know of it, unless a risk for the
  people involved is unlikely (article 33). Not everything known yet? Report on time and add the rest later.
- **Tell the people involved** without delay when the risk for them is high (article 34).
- **Processing for a customer?** Then the customer decides and reports; tell them without delay.
- **Record every breach**, also one you do not report: what happened, the consequences and what you did.

The [steps of the Autoriteit Persoonsgegevens](https://www.autoriteitpersoonsgegevens.nl/en/themes/security/data-breaches/data-breach-this-is-what-you-have-to-do)
lead. Which data the app holds and who processes it is in the [privacy register](privacyregister.md). This page is not legal
advice; in doubt, ask someone who may give it.

## Repair and check

1. Fix the cause in the normal way: branch, PR, checks, review. Haste is no reason to skip a check or to change production by
   hand.
2. Check from the outside: `health` and `ready` answer 200, an administrator signs in with a second factor, and the action that
   failed works again.
3. Follow errors and logs for an hour (R-REL-02).
4. Tell users that it is over, and what they have to do themselves.

## Afterwards

Within a week, half a page without blame: the timeline, the cause, what helped, what cost time, and at most three actions, each
with a name and a date. A fault that comes from the template first becomes a check or rule in the template, then gets fixed in
the app. Did a step on this page not work? Change the page in the same week.

## Not there yet

- No alert: nobody is told when `ready` fails, a job fails or a browser crashes (roadmap ST-08). Until then someone has to look.
- No backup and no tried restore in the template (roadmap ST-10a, ADR 0108, still proposed). An app arranges this with its
  database provider and puts the way to restore in the table at the top.
- No maintenance mode, and no command to end all sessions other than rotating `AUTH_SECRET`.
