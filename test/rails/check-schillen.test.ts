import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { receptFouten, schillenFouten } from '../../scripts/kit/check-schillen.mjs';

// Spec schillen, AC-11, AC-13 and AC-14: the check that links every shell to the contract test (schillenFouten) and the
// test of the recipe "Een tweede schil" in docs/gouden-pad.md (receptFouten). The fixture repos are in a temporary
// directory under TMPDIR (test/setup/tmp-root.ts cleans up), as .tsx text, so that no fixtures end up in typecheck,
// lint or depcruise.

const repo = path.join(import.meta.dirname, '../..');
const VERWIJZING = 'Een tweede schil';

function emptyRoot(): string {
  return mkdtempSync(path.join(tmpdir(), 'check-schillen-'));
}

function put(root: string, rel: string, text: string): void {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

// --- Fixtures for schillenFouten -------------------------------------------------------------------------------------
const frameImport = "import { ShellFrame } from '#core/web/ui/shell-frame.tsx';\n";
const schilSource = (name: string) =>
  `${frameImport}export function ${name}({ children }) {\n  return <ShellFrame header={null} nav={null}>{children}</ShellFrame>;\n}\n`;
const suiteSource = (name: string, file: string) =>
  `import { shellContract } from '#core/web/ui/testing.tsx';\nimport { ${name} } from './${file}';\nshellContract(${name}, { props: {} });\n`;
const routeSource = (id: string, component: string, from: string) =>
  `import { createFileRoute } from '@tanstack/react-router';\nimport { ${component} } from '${from}';\nimport { guard } from '#web/lib/session.ts';\nexport const Route = createFileRoute('${id}')({ beforeLoad: guard('app.use'), component: ${component} });\n`;
const layoutWith = (component: string, body: string) =>
  `import { Outlet } from '@tanstack/react-router';\nexport function ${component}() {\n  return ${body};\n}\n`;

function meldingenVoor(errors: readonly string[], ...bestanden: string[]): string[] {
  return errors.filter((fout) => bestanden.some((bestand) => fout.includes(bestand)));
}

describe('schillen/AC-11: a shell without a contract test', () => {
  test('schillen/AC-11: ShellFrame in src/web/ui/ without a test file with shellContract fails with file and reference', () => {
    const root = emptyRoot();
    put(root, 'src/web/ui/mijn-schil.tsx', schilSource('MijnSchil'));

    const errors = schillenFouten(root);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/web/ui/mijn-schil.tsx');
    expect(errors[0]).toContain(VERWIJZING);
  });

  test('schillen/AC-11: a suite on another shell does not count for this shell', () => {
    const root = emptyRoot();
    put(root, 'src/web/ui/mijn-schil.tsx', schilSource('MijnSchil'));
    put(root, 'src/web/ui/andere-schil.tsx', schilSource('AndereSchil'));
    put(root, 'src/web/ui/mijn-schil.test.tsx', suiteSource('AndereSchil', 'andere-schil.tsx'));

    const errors = schillenFouten(root);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/web/ui/mijn-schil.tsx');
    expect(errors[0]).toContain(VERWIJZING);
  });

  test('schillen/AC-11: the same shell in src/core/web/ui/ without a suite fails too', () => {
    const root = emptyRoot();
    put(root, 'src/core/web/ui/kern-schil.tsx', schilSource('KernSchil'));

    const errors = schillenFouten(root);

    expect(meldingenVoor(errors, 'src/core/web/ui/kern-schil.tsx')).toHaveLength(1);
    expect(errors.join('\n')).toContain(VERWIJZING);
  });

  test('schillen/AC-11: a shell with a suite that runs shellContract on it gives []', () => {
    const root = emptyRoot();
    put(root, 'src/web/ui/mijn-schil.tsx', schilSource('MijnSchil'));
    put(root, 'src/web/ui/mijn-schil.test.tsx', suiteSource('MijnSchil', 'mijn-schil.tsx'));

    expect(schillenFouten(root)).toStrictEqual([]);
  });
});

describe('schillen/AC-11: a layout route without a registered shell', () => {
  test('schillen/AC-11: a layout route with a layout component with a raw main fails with file and reference', () => {
    const root = emptyRoot();
    put(
      root,
      'src/web/routes/_portaal.tsx',
      routeSource('/_portaal', 'PortaalLayout', '#web/features/layout/portaal-layout.tsx'),
    );
    put(root, 'src/web/features/layout/portaal-layout.tsx', layoutWith('PortaalLayout', '<main><Outlet /></main>'));

    const errors = schillenFouten(root);

    expect(errors).toHaveLength(1);
    expect(meldingenVoor(errors, 'portaal-layout.tsx', '_portaal.tsx')).toHaveLength(1);
    expect(errors[0]).toContain(VERWIJZING);
  });

  test('schillen/AC-11: a layout route with a relative import of a layout with a raw main fails too', () => {
    const root = emptyRoot();
    put(
      root,
      'src/web/routes/_portaal.tsx',
      routeSource('/_portaal', 'PortaalLayout', '../features/layout/portaal-layout.tsx'),
    );
    put(root, 'src/web/features/layout/portaal-layout.tsx', layoutWith('PortaalLayout', '<main><Outlet /></main>'));

    expect(meldingenVoor(schillenFouten(root), 'portaal-layout.tsx', '_portaal.tsx')).toHaveLength(1);
  });

  test('schillen/AC-11: the existing shape gives []: _app with SidebarShell and child routes under /_app', () => {
    const root = emptyRoot();
    put(root, 'src/web/routes/__root.tsx', 'export const Route = createRootRoute({ component: Outlet });\n');
    put(root, 'src/web/routes/_app.tsx', routeSource('/_app', 'AppLayout', '#web/features/layout/app-layout.tsx'));
    put(
      root,
      'src/web/features/layout/app-layout.tsx',
      layoutWith('AppLayout', '<SidebarShell nav={[]} userName="x" menuItems={[]}><Outlet /></SidebarShell>'),
    );
    put(
      root,
      'src/web/routes/_app/account.tsx',
      routeSource('/_app/account', 'AccountPage', '#web/features/account/account-page.tsx'),
    );
    put(root, 'src/web/features/account/account-page.tsx', layoutWith('AccountPage', '<main>account</main>'));
    // A nested layout without a path falls outside the check on purpose.
    put(
      root,
      'src/web/routes/_app/_stap.tsx',
      routeSource('/_app/_stap', 'StapLayout', '#web/features/layout/stap-layout.tsx'),
    );
    put(root, 'src/web/features/layout/stap-layout.tsx', layoutWith('StapLayout', '<main><Outlet /></main>'));

    expect(schillenFouten(root)).toStrictEqual([]);
  });

  test('schillen/AC-11: TopbarShell and AppShell count as a registered shell', () => {
    for (const schil of ['TopbarShell', 'AppShell']) {
      const root = emptyRoot();
      put(
        root,
        'src/web/routes/_portaal.tsx',
        routeSource('/_portaal', 'PortaalLayout', '#web/features/layout/portaal-layout.tsx'),
      );
      put(
        root,
        'src/web/features/layout/portaal-layout.tsx',
        layoutWith('PortaalLayout', `<${schil} nav={[]} userName="x" menuItems={[]}><Outlet /></${schil}>`),
      );

      expect(schillenFouten(root), schil).toStrictEqual([]);
    }
  });

  test('schillen/AC-11: an own shell with a suite in a layout route gives []', () => {
    const root = emptyRoot();
    put(root, 'src/web/ui/mijn-schil.tsx', schilSource('MijnSchil'));
    put(root, 'src/web/ui/mijn-schil.test.tsx', suiteSource('MijnSchil', 'mijn-schil.tsx'));
    put(
      root,
      'src/web/routes/_portaal.tsx',
      routeSource('/_portaal', 'PortaalLayout', '#web/features/layout/portaal-layout.tsx'),
    );
    put(
      root,
      'src/web/features/layout/portaal-layout.tsx',
      layoutWith('PortaalLayout', '<MijnSchil><Outlet /></MijnSchil>'),
    );

    expect(schillenFouten(root)).toStrictEqual([]);
  });

  test('schillen/AC-11: an own shell without a suite is no registered shell for the layout route', () => {
    const root = emptyRoot();
    put(root, 'src/web/ui/mijn-schil.tsx', schilSource('MijnSchil'));
    put(
      root,
      'src/web/routes/_portaal.tsx',
      routeSource('/_portaal', 'PortaalLayout', '#web/features/layout/portaal-layout.tsx'),
    );
    put(
      root,
      'src/web/features/layout/portaal-layout.tsx',
      layoutWith('PortaalLayout', '<MijnSchil><Outlet /></MijnSchil>'),
    );

    const errors = schillenFouten(root);

    expect(meldingenVoor(errors, 'src/web/ui/mijn-schil.tsx')).toHaveLength(1);
    expect(meldingenVoor(errors, 'portaal-layout.tsx', '_portaal.tsx')).toHaveLength(1);
  });

  test('schillen/AC-11: the real repo gives []', () => {
    expect(schillenFouten(repo)).toStrictEqual([]);
  });
});

describe('schillen/AC-14: ShellFrame outside the shell directories', () => {
  test('schillen/AC-14: <ShellFrame in a feature fails with that path and the reference', () => {
    const root = emptyRoot();
    put(root, 'src/web/features/x/scherm.tsx', schilSource('Scherm'));

    const errors = schillenFouten(root);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/web/features/x/scherm.tsx');
    expect(errors[0]).toContain(VERWIJZING);
  });

  test('schillen/AC-14: the same in a test file does not fail', () => {
    const root = emptyRoot();
    put(root, 'src/web/features/x/scherm.test.tsx', schilSource('Scherm'));

    expect(schillenFouten(root)).toStrictEqual([]);
  });
});

// --- Fixtures for receptFouten ---------------------------------------------------------------------------------------
const GOUDEN_PAD = 'docs/gouden-pad.md';
const SKILL = '.claude/skills/nieuw-scherm/SKILL.md';
const VEREIST = [
  'ShellFrame',
  'shellContract',
  'src/shared/permissions.ts',
  'src/web/lib/nav.ts',
  'e2e/shell.spec.ts',
  'src/web/features/layout/twee-schillen.test.tsx',
] as const;
const BESTANDEN = [
  'src/shared/permissions.ts',
  'src/web/lib/nav.ts',
  'e2e/shell.spec.ts',
  'src/web/features/layout/twee-schillen.test.tsx',
];
const goedeSkill = 'A new layout route: follow `docs/gouden-pad.md`, section "Een tweede schil".\n';

interface ReceptOptions {
  readonly weg?: string;
  readonly extra?: string;
  readonly skill?: string;
  readonly zonderSectie?: boolean;
}

// A root with all files from the recipe and a section that names the required references (each in backticks).
function receptRoot({ weg, extra, skill = goedeSkill, zonderSectie = false }: ReceptOptions = {}): string {
  const root = emptyRoot();
  for (const file of BESTANDEN) put(root, file, '// fixture\n');
  const regels = VEREIST.filter((ref) => ref !== weg).map((ref) => `- \`${ref}\``);
  regels.push('- A route: `src/web/routes/_<naam>.tsx`, with line `docs/gouden-pad.md:3`.');
  if (extra !== undefined) regels.push(`- ${extra}`);
  const sectie = zonderSectie ? '' : `## ${VERWIJZING}\n\n${regels.join('\n')}\n\n`;
  // A path outside the section does not count.
  put(root, GOUDEN_PAD, `# Golden path\n\n${sectie}## Next section\n\n\`src/bestaat/niet.ts\`\n`);
  put(root, SKILL, skill);
  return root;
}

describe('schillen/AC-13: the recipe "Een tweede schil" in the golden path', () => {
  test('schillen/AC-13: the real repo gives []', () => {
    expect(receptFouten(repo)).toStrictEqual([]);
  });

  test('schillen/AC-13: a complete fixture gives [] (a path with <, a line suffix and a path outside the section do not count)', () => {
    expect(receptFouten(receptRoot())).toStrictEqual([]);
  });

  test('schillen/AC-13: without the section the test fails and the message names the section', () => {
    const errors = receptFouten(receptRoot({ zonderSectie: true }));

    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join('\n')).toContain(VERWIJZING);
  });

  test.each(VEREIST)('schillen/AC-13: without a reference to %s the test fails with that reference', (ref) => {
    const errors = receptFouten(receptRoot({ weg: ref }));

    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join('\n')).toContain(ref);
  });

  test('schillen/AC-13: a path in backticks that does not exist fails with that path', () => {
    const errors = receptFouten(receptRoot({ extra: '`src/web/features/layout/bestaat-niet.tsx`' }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/web/features/layout/bestaat-niet.tsx');
  });

  test('schillen/AC-13: a path with < is skipped', () => {
    expect(receptFouten(receptRoot({ extra: '`src/web/routes/_<naam>/index.tsx`' }))).toStrictEqual([]);
  });

  test('schillen/AC-13: a skill without a reference to the golden path fails with that reference', () => {
    const errors = receptFouten(receptRoot({ skill: 'Follow section "Een tweede schil".\n' }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(GOUDEN_PAD);
  });

  test('schillen/AC-13: a skill without a reference to the section fails with that reference', () => {
    const errors = receptFouten(receptRoot({ skill: 'Follow `docs/gouden-pad.md`.\n' }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(VERWIJZING);
  });

  test('english-conversion-rulebook/AC-16: nieuw-scherm still quotes "Een tweede schil" together with docs/gouden-pad.md', () => {
    const skill = readFileSync(path.join(repo, '.claude/skills/nieuw-scherm/SKILL.md'), 'utf8');

    expect(skill).toContain('docs/gouden-pad.md');
    expect(skill).toContain(`"${VERWIJZING}"`);
  });
});
