import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// ADR 0046 points 16, 25 and 26: the skill `opleveren`.
// CHANGED (refactor plan step 3b, R-TEST-02): gone are the tests on the frontmatter (duplicate of
// test/hooks/agents.test.ts), `--json merged`, "modus eigenaar" (tested in test/scripts/pr-merge.test.ts), framework §8
// step 6, the CI loop in CLAUDE.md and the MCP exception in the rules. The tests of the learning loop stay (owner
// decision 2026-11-17).
const SKILL = '.claude/skills/opleveren/SKILL.md';
const skill = existsSync(SKILL) ? readFileSync(SKILL, 'utf8') : '';
const framework = readFileSync('docs/framework.md', 'utf8');

describe('skill opleveren', () => {
  test.each([
    'pnpm pr:verify',
    '--watch',
    // CHANGED (github-route/AC-16 and AC-20, R-TEST-02): `gh run view --log-failed` is refused; was those two terms.
    'pnpm pr:log',
    // GEWIJZIGD (english-conversion-rulebook/AC-18): the section heading is English; was 'Opruimen'
    'Cleanup',
    'state',
    // CHANGED (github-route/AC-20): the REST field of the card row; was 'mergedAt' of `gh pr view`.
    'merged_at',
    'git merge --ff-only origin/main',
    'git branch -D',
    'git push origin --delete',
  ])('names %s', (term) => {
    expect(skill).toContain(term);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-18): English key words, scoped to point 5 of the CI loop; was /afzwak/i,
  // /drie keer/i, /buiten de code/i and /gate-pad/i on the whole skill.
  test.each([
    { name: 'weaken', pattern: /weaken/i },
    { name: 'three times the same error', pattern: /three times/i },
    { name: 'cause outside the code', pattern: /outside the code/i },
    { name: 'gate path', pattern: /gate path/i },
  ])('reason to stop: $name (english-conversion-rulebook/AC-18)', ({ pattern }) => {
    expect(flat(section(ciLoop(skill), /^5\. /m, /^6\. /m))).toMatch(pattern);
  });
});

// Spec leerlus (docs/template/specs/leerlus.md), ADR 0059: the final step after the closing line, the signal moments
// and the documentation. The text is compared after removing backticks and collapsing whitespace (line breaks in
// markdown).
function flat(text: string): string {
  return text.replace(/`/g, '').replace(/\s+/g, ' ');
}
// GEWIJZIGD (english-conversion-rulebook/AC-18): the skill is English. The full-sentence constants SLOTREGEL (the Dutch
// closing question) and SLOTSTAP (the Dutch closing step, leerlus AC-3, lesson #560) became structure checks: the
// numbered step in the Cleanup section plus English key words and code spans (D14). The slices that started at the Dutch
// 'Loop de signaalmomenten' now take step `8. Lesson`.
/** The section `## CI loop until green` up to the next level-2 heading. */
function ciLoop(text: string): string {
  return section(text, /^## CI loop until green/m, /^## /m);
}
/** The section `## Cleanup` up to the next level-2 heading or the end. */
function cleanup(text: string): string {
  return section(text, /^## Cleanup/m, /^## /m);
}
/** Cleanup step 7 (`7. Final report`) up to step 8. */
function stap7(text: string): string {
  return section(cleanup(text), /^7\. Final report/m, /^8\. /m);
}
/** Cleanup step 8 (`8. Lesson`) up to the next heading at the start of a line, or the end. */
function stap8(text: string): string {
  return section(cleanup(text), /^8\. Lesson/m, /^#{1,3} /m);
}
const ADR_0059 = 'template/adr/0059-leerlus-van-app-naar-template.md';
const PROTOCOL = 'docs/operations/st-09-praktijkproef.md';
const protocol = existsSync(PROTOCOL) ? readFileSync(PROTOCOL, 'utf8') : '';

/** Text between two headings (the end heading does not count); empty when the start heading is missing. */
function section(text: string, start: RegExp, end: RegExp): string {
  const from = text.search(start);
  if (from === -1) return '';
  const rest = text.slice(from);
  const kop = rest.indexOf('\n') + 1;
  const to = rest.slice(kop).search(end);
  return to === -1 ? rest : rest.slice(0, kop + to);
}

/** Paragraphs, and each table row a unit of its own; whitespace collapsed. */
function units(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .flatMap((block) => (block.trimStart().startsWith('|') ? block.split('\n') : [block]))
    .map(flat);
}

describe('leerlus: final step in opleveren', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-18): structure instead of the literal Dutch sentences SLOTREGEL and SLOTSTAP.
  test('leerlus/AC-3: the closing line stays and the final step follows it directly (english-conversion-rulebook/AC-18)', () => {
    expect(flat(stap7(skill))).toMatch(/"[^"?]*spec template[^"?]*golden path[^"?]*check[^"?]*next feature[^"?]*\?"/);
    const text = flat(cleanup(skill));
    const vraag = text.search(/spec template[^?]*golden path[^?]*\?/);
    const stap = text.search(/8\. Lesson/);
    expect(vraag, 'closing line is missing').toBeGreaterThanOrEqual(0);
    expect(stap, 'final step is missing').toBeGreaterThan(vraag);
    // Between the two only formatting (quote mark, numbering), no other step.
    expect(text.slice(text.indexOf('?', vraag) + 1, stap).length).toBeLessThanOrEqual(40);
  });

  test('leerlus/AC-3: the final step reports only the issue number and says "no lesson" when there is nothing (english-conversion-rulebook/AC-18)', () => {
    const stap = flat(stap8(skill));
    expect(stap).toMatch(/^8\. Lesson \(ADR 0059\): Walk through the signal moments of this session/);
    expect(stap).toContain('report only the issue number (#<nr>), not the text');
    // CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): the closing sentence of the outcomes; was 'Nothing: say "no lesson".'
    expect(stap).toContain('Close with the outcome per lesson, or "no lesson".');
  });

  // CHANGED (templateregime AC-9, ADR 0089 point 6): the final step and spec leerlus name the folders of the app
  // instead of the range from 0100.
  // CHANGED (spec agent-recepten AC-8, lesson #807): the lesson target is template.repository, as in the role gate.
  // GEWIJZIGD (english-conversion-rulebook/AC-18): step 8 and English key words for the app exception.
  // CHANGED (issue-leerpunt/AC-8, R-TEST-02; AC-tekst klopt): the lesson is filed with the kit script, which sets the label; was
  // `gh issue create` with `--label leerpunt`.
  test('leerlus/AC-3: the final step names issue:leerpunt create, template.repository and the app exception', () => {
    const stap = flat(stap8(skill));
    expect(stap).toContain('pnpm issue:leerpunt create <title-file> <body-file>');
    expect(stap).toContain('template.repository');
    expect(stap).toMatch(
      /Only for this app: a path rule, spec or ADR \(docs\/specs\/, docs\/adr\/\) in the app, no issue\./,
    );
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-18): English reference; was /slotstap|leerpunt/i.
  test('leerlus/AC-3: reason to stop (b) points to the final step', () => {
    const text = flat(skill);
    const verwijzingen = [...text.matchAll(/\(b\)/g)].map((match) => {
      const na = text.slice(match.index, match.index + 300);
      const einde = na.indexOf('(c)');
      return einde === -1 ? na : na.slice(0, einde);
    });
    expect(verwijzingen.some((na) => /lesson step from Cleanup step 8/i.test(na))).toBe(true);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-18): the five signal moments in English within step 8; the parsed reviewer
  // token `Leerpunt: ja` stays as written (spec "Randgevallen", parsed protocol words).
  test('leerlus/AC-11: the final step names all five signal moments with their source', () => {
    const stap = flat(stap8(skill));
    expect(stap.length, 'final step is missing').toBeGreaterThan(0);
    const momenten = [
      'closing question',
      'third CI round',
      'owner correction (pnpm meting)',
      'blocking review finding (Leerpunt: ja)',
      'second failed correction attempt',
    ];
    expect(momenten.filter((moment) => !stap.includes(moment))).toStrictEqual([]);
  });
});

describe('leerlus: framework and ST-09 protocol', () => {
  test('leerlus/AC-9: framework §10 "Template updates to an app" names the label leerpunt with a link to ADR 0059 (english-conversion-rulebook/AC-9)', () => {
    // GEWIJZIGD (english-conversion-rulebook/AC-9): the §10 heading is translated; was /^### Template-updates naar een app/m
    const tekst = flat(section(framework, /^### Template updates to an app/m, /^#{2,3} /m));
    expect(tekst.length).toBeGreaterThan(0);
    expect(tekst).toContain('leerpunt');
    expect(tekst).toContain(ADR_0059);
  });

  test('leerlus/AC-9: framework §8 (role gate rule) names the lesson rules (english-conversion-rulebook/AC-9)', () => {
    const rijen = section(framework, /^## 8\. /m, /^## 9\. /m)
      .split('\n')
      // GEWIJZIGD (english-conversion-rulebook/AC-9): the row filter reads the English "role gate"; was /rolhek/i
      .filter((line) => (line.startsWith('|') || line.startsWith('- ')) && /role gate/i.test(line))
      .map(flat)
      .join('\n');
    // CHANGED (issue-leerpunt, Also affects: R-ROLE-07): was `gh issue create`.
    expect(rijen).toContain('pnpm issue:leerpunt');
    expect(rijen).toContain('leerpunt');
    expect(rijen).toContain('onderhoud.repository');
    expect(rijen).toContain('writing gh issue');
  });

  test.each(['ST09-08', 'ST09-09', 'ST09-11'])('leerlus/AC-9: the protocol names the label leerpunt at %s', (id) => {
    // CHANGED (english-conversion-docs/AC-17): the ST09-09 row names the label as "lesson issue" in English prose; the
    // label `leerpunt` stays in the rows of ST09-08 and ST09-11 (units() drops the backticks).
    const label = id === 'ST09-09' ? 'lesson issue' : 'leerpunt';
    expect(units(protocol).some((unit) => unit.includes(id) && unit.includes(label))).toBe(true);
  });

  test('leerlus/AC-9: the protocol links to ADR 0059 and names leerpunt in the final report', () => {
    expect(protocol).toContain(`../${ADR_0059}`);
    // CHANGED (english-conversion-docs/AC-17): the heading is English; was /^### 5\. Eindrapport/m.
    expect(flat(section(protocol, /^### 5\. Final report/m, /^#{2,3} /m))).toContain('leerpunt');
  });

  test('leerlus/AC-9: at ST09-09 the evidence is the chain lesson issue → roadmap item → template PR with merge commit', () => {
    // CHANGED (english-conversion-docs/AC-17): English key words; was /leerpunt-issue.*roadmap-item.*aanleiding.*template-PR.*merge-commit/.
    const keten = /lesson issue.*roadmap item.*trigger.*template PR.*merge commit/;
    expect(units(protocol).some((unit) => unit.includes('ST09-09') && keten.test(unit))).toBe(true);
  });

  test('leerlus/AC-10: the final report asks for total, picked up and repeats with the command and baseline count 0', () => {
    // CHANGED (english-conversion-docs/AC-17): English heading and key words; was /^### 5\. Eindrapport/m, /totaal/i,
    // /opgepakt/i, /herhaling/i and /nulmeting\D{0,30}\b(?:0|nul)\b/i.
    const rapport = flat(section(protocol, /^### 5\. Final report/m, /^#{2,3} /m));
    // CHANGED (issue-leerpunt/AC-8, R-TEST-02): `gh issue list` is refused; the report uses the query of the baseline count.
    expect(rapport).toContain('"Baseline count of lessons"');
    expect(protocol).toContain('issues?state=all&labels=leerpunt');
    expect(rapport).toMatch(/total/i);
    expect(rapport).toMatch(/picked up/i);
    expect(rapport).toMatch(/repeat/i);
    expect(rapport).toMatch(/baseline count\D{0,30}\b(?:0|zero)\b/i);
  });
});

describe('leerlus-bewijs/AC-8 MCP in the cloud and the section Lesson', () => {
  // CHANGED (issue-leerpunt/AC-8, R-TEST-02; AC-tekst klopt): the kit script is the write route, locally and in the cloud; was the MCP
  // issue tool in the cloud. Updating and closing (leerlus-bewijs/AC-14) use the same script.
  // CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): the shorter step 8 leaves "same in the cloud" to the card rows,
  // the refusal of `gh issue` to R-SEC-09 and the two evidence lines to the PR template.
  test('leerlus-bewijs/AC-8: the final step names the write route and the section ## Lesson', () => {
    // GEWIJZIGD (english-conversion-rulebook/AC-18): step 8 slice and the English sentence on the MCP route.
    const stap = flat(stap8(skill));
    expect(stap).toContain('pnpm issue:leerpunt create <title-file> <body-file>');
    expect(stap).toContain('## Lesson');
    const card = readFileSync('docs/operations/recepten.md', 'utf8').split('\n');
    const rows = card.filter((line) =>
      /^\| (Create|Comment on|Update the title and body of|Close) a lesson/.test(line),
    );
    expect(rows).toHaveLength(4 + 1);
    expect(rows.filter((line) => !line.endsWith('| same |'))).toStrictEqual([]);
    const rule = framework.split('\n').find((line) => line.startsWith('- **R-SEC-09**')) ?? '';
    expect(rule).toContain('only through `pnpm issue:leerpunt`; no `gh` porcelain');
    // CHANGED (leerlus-bewijs/AC-8): the section and line forms are English (spec english-conversion-strings, part Z); was '## Leerpunt',
    // '- #<nr>: trede <Type|Check|Gouden pad of generator>; bewijs <testpad>' and 'bewijs geen test: <reden>'.
    // CHANGED (spec gedragsbaseline AC-7, ADR 0107): the line with a test path names only the steps with a test.
    const template = readFileSync('.github/pull_request_template.md', 'utf8');
    expect(template).toContain('- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>');
    expect(template).toContain('evidence no test: <reason>');
  });

  test('leerlus-bewijs/AC-8: the PR template has the section ## Lesson with the line form', () => {
    const sjabloon = readFileSync('.github/pull_request_template.md', 'utf8');
    // CHANGED (leerlus-bewijs/AC-8): the section and line form are English (spec english-conversion-strings, part Z); was /^## Leerpunt$/m and
    // '- #<nr>: trede <Type|Check|Gouden pad of generator>; bewijs <testpad>'.
    expect(sjabloon).toMatch(/^## Lesson$/m);
    // CHANGED (spec gedragsbaseline AC-7, ADR 0107): Skill, Padregel and AGENTS.md prove with a baseline.
    expect(sjabloon).toContain('- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>');
  });
});

describe('leerlus-bewijs/AC-8 the MCP exception in the rules', () => {
  test('leerlus-bewijs/AC-8: mcpLezen holds no writing issue tool', () => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    const lezen = typeof gates === 'object' && gates !== null && 'mcpLezen' in gates ? gates.mcpLezen : [];
    expectAbsent(JSON.stringify(lezen), /issue_write|create_issue/, {
      recognizes: ['mcp__github__issue_write', 'mcp__github__create_issue'],
      allows: ['mcp__github__issue_read'],
    });
  });
});

// Spec agent-recepten (lessons #679 and #807): the skill works in the cloud and follows the lesson target of the role
// gate.
describe('agent-recepten/AC-8: opleveren in the cloud', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-18): the section headings are English; was /^## CI-lus/m and /^## Opruimen/m.
  // CHANGED (github-route/AC-21, "specs ... agent-recepten with their tests", R-TEST-02): the skill holds no
  // `gh api "repos/` form; it names the card row, and the row holds the endpoint. Was: the endpoint in the skill.
  const cardRow = (task: string): string =>
    readFileSync('docs/operations/recepten.md', 'utf8')
      .split('\n')
      .find((line) => line.startsWith(`| ${task}`)) ?? '';

  test('agent-recepten/AC-8: the CI loop names the log of a job via the card, which reads it with gh api', () => {
    expect(flat(ciLoop(skill))).toContain('"Log of a job"');
    expect(cardRow('Log of a job')).toContain('gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"');
  });

  test('agent-recepten/AC-8: Cleanup names the card row that says whether the PR landed', () => {
    expect(flat(cleanup(skill))).toContain('"State and head of a PR"');
    expect(cardRow('State and head of a PR')).toContain('gh api "repos/{owner}/{repo}/pulls/<nr>"');
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-18): step 8 slice; English samples beside the Dutch ones.
  test('agent-recepten/AC-8: the final step names template.repository and no longer onderhoud.repository', () => {
    expect(flat(stap8(skill))).toContain('template.repository');
    expectAbsent(skill, /onderhoud\.repository/, {
      recognizes: ['naar onderhoud.repository met', 'to onderhoud.repository with'],
      allows: ['naar template.repository met', 'to template.repository with'],
    });
  });

  test('agent-recepten/AC-8: every gh api endpoint with {owner} is between quotes', () => {
    const kaal = [...skill.matchAll(/gh api(?: -X \w+| --paginate)* ([^\s"'`]*\{owner\}[^\s`]*)/g)].map((m) => m[1]);
    expect(kaal).toStrictEqual([]);
  });
});

// Lesson #789 (limited fix): sync main with --no-commit and a separate commit, because the bare merge cannot sign in
// the cloud; on a change under .claude/skills or .claude/agents the agent stops.
describe('opleveren: sync main in the cloud', () => {
  test('step 1 names git merge --no-commit origin/main, git commit -F and the check on the paths that the sandbox shields', () => {
    // GEWIJZIGD (english-conversion-rulebook/AC-18): the section heading is English; was /^## CI-lus/m.
    const stap = flat(ciLoop(skill));
    expect(stap).toContain('git merge --no-commit origin/main');
    expect(stap).toContain('git commit -F <bestand>');
    expect(stap).toContain(
      'git diff --name-only HEAD...origin/main -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json',
    );
  });
});
