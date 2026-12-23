import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { receptRolhekViolations } from '../../scripts/kit/recept-rolhek.mjs';
import { echteGates, templateRepositoryVan } from '../rails/template-repo-kit';
import { onlyReplacedIssue, withoutReplacedIssue } from '../support/replaced-issue.ts';

// Spec english-conversion-expand, deel G, PR 1 (the role gate), AC-20: a command the role gate refuses or limits gets the
// same answer with the English flag or subcommand. Per test the Dutch control comes first, then the English form must give
// the same decision. The English names come from the fixture keymap (test/scripts/fixtures/english-conversion/expand/
// deel-g1/keymap.json), which follows the glossary pairs of the spec (D16); this file holds no Dutch or English word list.
const FIXTURES = path.resolve(import.meta.dirname, '../scripts/fixtures/english-conversion/expand/deel-g1');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

type Pairs = [string, string][];
interface ReadCase {
  concept: string;
  command: string;
  reviewer: 'allow' | 'deny';
  message?: string;
}
interface CrossCase {
  concept: string;
  command: string;
  message: string;
}
interface Cases {
  runnerRefused: string[];
  runnerFree: string[];
  runnerFreeEnglish: string[];
  reads: ReadCase[];
  subcommands: string[];
  crossFlags: CrossCase[];
  ownFlags: { allow: string[]; deny: { command: string; message: string }[] };
  allowedSets: Record<string, string[]>;
  ownByCommand: Record<string, string[]>;
  reviewPackage: string[];
  recept: { file: string; refusedPrefix: string; dutch: string; allowedOther: string[] };
  labels: { dutch: string; control: string; english: string[] };
}
const CASES = unsafeCast<Cases>(JSON.parse(fixture('cases.json')), 'fixture cases.json has the shape of Cases');
const KEYMAP = unsafeCast<Record<string, Pairs>>(
  JSON.parse(fixture('keymap.json')),
  'fixture keymap.json maps a concept to its pairs',
);
const MESSAGES = unsafeCast<Record<string, string>>(
  JSON.parse(fixture('messages.json')),
  'fixture messages.json maps names to Dutch messages',
);
const message = (name: string): string => MESSAGES[name] ?? `missing message ${name}`;
const pairsOf = (concept: string): Pairs => KEYMAP[concept] ?? [];
const ALL_FLAG_PAIRS: Pairs = Object.entries(KEYMAP)
  .filter(([concept]) => concept.endsWith('Flags'))
  .flatMap(([, pairs]) => pairs);

// --- the two forms of a command ---------------------------------------------------------------------------------------

const escape = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Replaces each whole Dutch word of the concept by its English word; `from`/`to` pick the direction. */
function swap(command: string, concept: string, direction: 'toEnglish' | 'toDutch' = 'toEnglish'): string {
  return pairsOf(concept).reduce((text, [dutch, english]) => {
    const [from, to] = direction === 'toEnglish' ? [dutch, english] : [english, dutch];
    return text.replace(new RegExp(`(?<![\\w-])${escape(from)}(?![\\w-])`, 'g'), to);
  }, command);
}
const english = (command: string, concept: string): string => swap(command, concept);

// --- role gate runner -------------------------------------------------------------------------------------------------

const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const REPO = String(templateRepositoryVan(echteGates()));

interface Answer {
  deny: string[];
  ask: string[];
}
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue` reads are replaced forms. The answer here is that of the other
// rules, so the reviewer's flag lists stay proven on the same commands.
function answer(command: string, agent?: string): Answer {
  const decision = gate(command, agent);
  return { deny: withoutReplacedIssue(decision.deny), ask: decision.ask };
}
function gate(command: string, agent?: string): Answer {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  return { deny: decision.deny, ask: decision.ask };
}
const verdict = (command: string, agent?: string): 'allow' | 'ask' | 'deny' => {
  const given = answer(command, agent);
  if (given.deny.length > 0) return 'deny';
  return given.ask.length > 0 ? 'ask' : 'allow';
};

const ROLES: [string, string | undefined][] = [
  ['main session', undefined],
  ['developer', 'developer'],
  ['tester', 'tester'],
  ['architect', 'architect'],
  ['docs', 'docs'],
  ['reviewer', 'reviewer'],
  ['unknown role', 'unknown-role'],
];
// Only the reviewer (and a role the gate does not know, which counts as the reviewer) has a read list.
const READERS = ['reviewer', 'unknown-role'];
const isReader = (agent: string | undefined): boolean => agent !== undefined && READERS.includes(agent);

// --- --sta-wijzigingen-toe / --allow-changes ----------------------------------------------------------------------------

describe('english-conversion-expand/AC-20: --allow-changes is refused as --sta-wijzigingen-toe is', () => {
  test('english-conversion-expand/AC-20: the keymap gives --allow-changes for --sta-wijzigingen-toe', () => {
    expect(pairsOf('runnerFlags')).toStrictEqual([['--sta-wijzigingen-toe', '--allow-changes']]);
  });

  test.each(CASES.runnerRefused)(
    'english-conversion-expand/AC-20: the Dutch control %s is refused for every role with the host-check message',
    (command) => {
      for (const [role, agent] of ROLES) expect(answer(command, agent).deny, role).toContain(message('hostCheck'));
    },
  );

  test.each(CASES.runnerRefused)(
    'english-conversion-expand/AC-20: %s given with the English flag is refused for every role with the same message',
    (dutch) => {
      const command = english(dutch, 'runnerFlags');
      expect(command).not.toBe(dutch);
      for (const [role, agent] of ROLES) {
        expect(answer(dutch, agent).deny, `${role}: Dutch control`).toContain(message('hostCheck'));
        const given = answer(command, agent);
        expect(given.deny, role).toContain(message('hostCheck'));
        // The gate may quote the command it was given; every other byte is the Dutch answer.
        expect(
          given.deny.map((line) => swap(line, 'runnerFlags', 'toDutch')),
          role,
        ).toStrictEqual(answer(dutch, agent).deny);
        expect(
          given.ask.map((line) => swap(line, 'runnerFlags', 'toDutch')),
          role,
        ).toStrictEqual(answer(dutch, agent).ask);
      }
    },
  );

  test.each(CASES.runnerFree)(
    'english-conversion-expand/AC-20: the Dutch near miss %s is not refused for the main session',
    (command) => {
      expect(answer(command).deny).not.toContain(message('hostCheck'));
    },
  );

  test.each(CASES.runnerFreeEnglish)(
    'english-conversion-expand/AC-20: the English near miss %s is not refused for the main session',
    (command) => {
      expect(answer(command).deny).not.toContain(message('hostCheck'));
    },
  );

  test('english-conversion-expand/AC-20: the English flag unlocks nothing for the reviewer that the Dutch flag does not', () => {
    for (const dutch of CASES.runnerRefused) {
      const given = answer(english(dutch, 'runnerFlags'), 'reviewer').deny.length;
      expect(given, dutch).toBeGreaterThanOrEqual(answer(dutch, 'reviewer').deny.length);
    }
  });
});

// --- reviewer read lists -----------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-20: the reviewer read lists give the same answer in English', () => {
  // CHANGED (spec schaduwmodus-weg): --schaduw/--shadow is gone with shadow mode.
  test('english-conversion-expand/AC-20: the keymap names the reviewer flags --all, --base, --pr-table, --session', () => {
    expect(pairsOf('factsFlags')).toContainEqual(['--alle', '--all']);
    expect(pairsOf('readPathFlags')).toContainEqual(['--basis', '--base']);
    expect(pairsOf('metricsFlags')).toEqual(
      expect.arrayContaining([
        ['--pr-tabel', '--pr-table'],
        ['--sessie', '--session'],
      ]),
    );
  });

  test.each(CASES.reads)(
    'english-conversion-expand/AC-20: the Dutch control $command gives $reviewer for the reviewer and allow for the others',
    ({ command, reviewer, message: expected }) => {
      for (const [role, agent] of ROLES)
        expect(verdict(command, agent), role).toBe(isReader(agent) ? reviewer : 'allow');
      if (expected !== undefined) expect(answer(command, 'reviewer').deny).toStrictEqual([message(expected)]);
    },
  );

  test.each(CASES.reads)(
    'english-conversion-expand/AC-20: $command with the English flags gives the same answer for every role',
    ({ command, concept, reviewer, message: expected }) => {
      const given = english(command, concept);
      expect(given).not.toBe(command);
      for (const [role, agent] of ROLES) {
        // The Dutch control first, then the English form; the deny lines are byte-equal, the list message is Dutch.
        expect(verdict(command, agent), `${role}: Dutch control`).toBe(isReader(agent) ? reviewer : 'allow');
        expect(answer(given, agent), role).toStrictEqual(answer(command, agent));
      }
      if (expected !== undefined) expect(answer(given, 'reviewer').deny).toStrictEqual([message(expected)]);
    },
  );

  test.each(CASES.subcommands)(
    'english-conversion-expand/AC-20: the subcommand form of %s gives the same answer for every role',
    (command) => {
      const given = Object.keys(KEYMAP).reduce(
        (text, concept) => (concept.endsWith('Subcommands') ? english(text, concept) : text),
        command,
      );
      expect(given).not.toBe(command);
      for (const [role, agent] of ROLES) {
        expect(verdict(command, agent), `${role}: Dutch control`).toBe('allow');
        expect(answer(given, agent), role).toStrictEqual(answer(command, agent));
      }
    },
  );

  test.each(CASES.reviewPackage)(
    'english-conversion-expand/AC-20: %s with --base is refused for the reviewer as with --basis, and free for the others',
    (command) => {
      const given = english(command, 'reviewPackageFlags');
      expect(given).not.toBe(command);
      for (const [role, agent] of ROLES) {
        expect(verdict(command, agent), `${role}: Dutch control`).toBe(isReader(agent) ? 'deny' : 'allow');
        expect(verdict(given, agent), role).toBe(verdict(command, agent));
      }
    },
  );
});

// --- no extra allowance --------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-20: the English allowed set is exactly the Dutch one', () => {
  test.each(CASES.crossFlags)(
    'english-conversion-expand/AC-20: $command is refused, and so is its English form, with the Dutch list message',
    ({ command, concept, message: expected }) => {
      const given = english(command, concept);
      expect(given).not.toBe(command);
      for (const agent of READERS) {
        expect(answer(command, agent).deny, `${agent}: Dutch control`).toStrictEqual([message(expected)]);
        expect(answer(given, agent).deny, agent).toStrictEqual([message(expected)]);
      }
      expect(verdict(given), 'main session').toBe(verdict(command));
    },
  );

  const probes = (command: string, flag: string): string[] => [`${command} ${flag}`, `${command} ${flag} x`];
  const accepts = (command: string, flag: string): boolean =>
    probes(command, flag).some((text) => verdict(text, 'reviewer') === 'allow');

  test.each(Object.entries(CASES.allowedSets))(
    'english-conversion-expand/AC-20: the Dutch flags %s accepts are the pinned set',
    (command, expected) => {
      const given = ALL_FLAG_PAIRS.filter(([dutch]) => accepts(command, dutch)).map(([dutch]) => dutch);
      expect([...new Set(given)].sort()).toStrictEqual([...expected].sort());
    },
  );

  test.each(Object.entries(CASES.allowedSets))(
    'english-conversion-expand/AC-20: the English flags %s accepts, mapped back, are exactly the Dutch set',
    (command, expected) => {
      const own = CASES.ownByCommand[command] ?? [];
      const given = ALL_FLAG_PAIRS.filter(([, englishFlag]) => !own.includes(englishFlag))
        .filter(([, englishFlag]) => accepts(command, englishFlag))
        .map(([dutch]) => dutch);
      expect([...new Set(given)].sort()).toStrictEqual([...expected].sort());
    },
  );

  test.each(Object.entries(CASES.ownByCommand))(
    'english-conversion-expand/AC-20: %s keeps its own English flags %j, they are not rewritten',
    (command, flags) => {
      for (const flag of flags) {
        expect(accepts(command, flag), flag).toBe(true);
        const dutch = ALL_FLAG_PAIRS.find(([, englishFlag]) => englishFlag === flag)?.[0] ?? '';
        expect(dutch, `${flag} has a Dutch pair`).not.toBe('');
        const acceptedDutch = ALL_FLAG_PAIRS.filter(([nl]) => accepts(command, nl)).map(([nl]) => nl);
        expect(acceptedDutch, `the Dutch ${dutch} is no flag of ${command}`).not.toContain(dutch);
      }
    },
  );

  test.each(CASES.ownFlags.allow)(
    'english-conversion-expand/AC-20: %s is free for every role, as it is today',
    (command) => {
      for (const [role, agent] of ROLES) expect(verdict(command, agent), role).toBe('allow');
    },
  );

  test.each(CASES.ownFlags.deny)(
    'english-conversion-expand/AC-20: $command stays refused for the reviewer with the Dutch list message',
    ({ command, message: expected }) => {
      for (const agent of READERS) {
        const [line] = answer(command, agent).deny;
        expect(answer(command, agent).deny, agent).toHaveLength(1);
        expect(line?.startsWith(message(expected)), agent).toBe(true);
      }
    },
  );

  // github-route/AC-16 (R-TEST-02): `gh pr list` left the read list, so `gh issue list` carries the list-message cases;
  // the own English flag stays proven by `git log --since`.
  test('english-conversion-expand/AC-20: the list message of gh issue list names no English flag', () => {
    const [line] = answer('gh issue list --bogus', 'reviewer').deny;
    expect(line).toBe(message('ghIssueList'));
    for (const [, englishFlag] of ALL_FLAG_PAIRS) expect(line).not.toContain(englishFlag);
  });

  test.each(['factsList', 'leespadList', 'metingList'])(
    'english-conversion-expand/AC-20: the list message %s is Dutch and holds no English flag',
    (name) => {
      const line = message(name);
      for (const [, englishFlag] of ALL_FLAG_PAIRS) expect(line.split(/[\s,;`]+/)).not.toContain(englishFlag);
    },
  );

  test('english-conversion-expand/AC-20: an unknown flag after a recognised English flag gives the Dutch list message', () => {
    // CHANGED (spec schaduwmodus-weg): --pr-tabel instead of the removed --schaduw as the recognised flag.
    expect(answer(english('pnpm meting --pr-tabel --bogus', 'metricsFlags'), 'reviewer').deny).toStrictEqual([
      message('metingList'),
    ]);
    expect(answer(english('pnpm leespad --basis x --bogus', 'readPathFlags'), 'reviewer').deny).toStrictEqual([
      message('leespadList'),
    ]);
    expect(answer(english('node scripts/kit/feiten.mjs --alle --bogus', 'factsFlags'), 'reviewer').deny).toStrictEqual([
      message('factsList'),
    ]);
  });
});

// --- recept-rolhek ---------------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-20: scripts/kit/recept-rolhek.mjs runs documented commands through the same decide', () => {
  const files = ['.claude/gates.json', '.claude/settings.json', CASES.recept.file];
  const gates = readFileSync('.claude/gates.json', 'utf8');
  const settings = readFileSync('.claude/settings.json', 'utf8');
  const violations = (command: string) =>
    receptRolhekViolations(files, (file) =>
      file === '.claude/gates.json'
        ? gates
        : file === '.claude/settings.json'
          ? settings
          : `# Doc\n\n\`\`\`bash\n${command}\n\`\`\`\n`,
    );

  test('english-conversion-expand/AC-20: the Dutch control, a documented --sta-wijzigingen-toe, is reported with the gate reason', () => {
    const found = violations(CASES.recept.dutch);
    expect(found.map((violation) => violation.key)).toStrictEqual([
      `docs:recept-rolhek:${CASES.recept.file}:${CASES.recept.dutch}`,
    ]);
    expect(found[0]?.message).toContain(`${CASES.recept.refusedPrefix}${message('hostCheck')}`);
  });

  test('english-conversion-expand/AC-20: a documented --allow-changes is reported with the same gate reason', () => {
    const command = english(CASES.recept.dutch, 'runnerFlags');
    expect(command).not.toBe(CASES.recept.dutch);
    const found = violations(command);
    expect(found.map((violation) => violation.key)).toStrictEqual([
      `docs:recept-rolhek:${CASES.recept.file}:${command}`,
    ]);
    expect(found[0]?.message).toContain(`${CASES.recept.refusedPrefix}${message('hostCheck')}`);
  });

  test.each(CASES.recept.allowedOther)(
    'english-conversion-expand/AC-20: the documented command %s and its English form are not reported',
    (command) => {
      const concepts = ['factsFlags', 'readPathFlags', 'metricsFlags'];
      const given = concepts.reduce((text, concept) => english(text, concept), command);
      expect(violations(command)).toStrictEqual([]);
      expect(violations(given)).toStrictEqual([]);
    },
  );
});

// --- LEERPUNT label stays Dutch only --------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-20: the issue label allow-list stays Dutch-only (D20)', () => {
  const create = (label: string): string =>
    `gh issue create --repo ${REPO} --label ${label} --title "Leerpunt: x" --body "### Soort"`;

  // CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue create` is refused whatever the label, so there is no label
  // allow-list in the gate any more; the script sets `leerpunt` itself. Every label gets the one same refusal.
  test.each([CASES.labels.dutch, CASES.labels.control, ...CASES.labels.english])(
    'english-conversion-expand/AC-20: the label %s gets the replacement refusal and no other reason',
    (label) => {
      expect(onlyReplacedIssue(gate(create(label)).deny)).toBe(true);
      expect(gate(create(label)).ask).toStrictEqual([]);
      expect(gate(create(label)).deny).toStrictEqual(gate(create(CASES.labels.dutch)).deny);
    },
  );

  test.each(CASES.labels.english)(
    'english-conversion-expand/AC-20: the English label %s is refused for every subagent as the Dutch one is',
    (label) => {
      for (const agent of ['developer', 'tester', 'reviewer', 'architect', 'docs']) {
        expect(gate(create(label), agent).deny, agent).not.toStrictEqual([]);
        expect(gate(create(label), agent).deny, agent).toStrictEqual(gate(create(CASES.labels.dutch), agent).deny);
      }
    },
  );
});
