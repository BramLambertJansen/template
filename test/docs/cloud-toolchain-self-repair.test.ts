import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec cloud-toolchain-zelfherstel, AC-12: the documentation says that the environment cache is not invalidated by a pin
// bump, that the startup hook then repairs it if the input equals main, and what a session sees and does; R-TOOL-01 names
// ADR 0112.
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const environment = read('docs/ENVIRONMENT.md');
const framework = read('docs/framework.md');

/** The text of a ## section up to the next ## heading. */
function section(text: string, heading: string): string {
  const part = text.split(new RegExp(`^## ${heading}$`, 'm'))[1];
  if (part === undefined) throw new Error(`section "## ${heading}" is missing`);
  return part.split(/^## /m)[0] ?? '';
}

/** The heading (###) or list item (- **...**) in Problemen that covers `✗ toolchain ontbreekt` in the cloud, with its text. */
function cloudProblem(problems: string): string {
  const headings = problems.split(/^(?=### )/m).filter((part) => part.startsWith('### '));
  const heading = headings.find((part) => /^### .*✗ toolchain missing/.test(part) && /cloud/i.test(part.split('\n')[0] ?? ''));
  if (heading === undefined) throw new Error('Problemen has no heading (###) for `✗ toolchain missing` in the cloud');
  return heading;
}

describe('cloud-toolchain-zelfherstel/AC-12 docs', () => {
  test('cloud-toolchain-zelfherstel/AC-12 Opzetten: the cache does not expire on a pin-bump, the startup hook repairs when the input equals main', () => {
    const setUp = section(environment, 'Opzetten');

    expect(setUp).toMatch(/pin-bump/);
    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English; the Dutch phrases became English key words
    expect(setUp).toMatch(/does not expire on a pin-bump/);
    // CHANGED (english-conversion-docs/AC-23): "startup-hook" became "startup hook"
    expect(setUp).toMatch(/startup hook/);
    // CHANGED (english-conversion-docs/AC-23): "gelijk aan main" became "equal to main"
    expect(setUp).toMatch(/equal to `?main`?/);
  });

  test('cloud-toolchain-zelfherstel/AC-12 Problemen: a heading for ✗ toolchain missing in the cloud with cause, hook lines and repair', () => {
    const text = cloudProblem(section(environment, 'Problemen'));

    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English; the cause reads as English key words
    expect(text).toMatch(/environment cache from before a pin-bump/);
    expect(text).toContain('✓ toolchain repaired');
    expect(text).toContain('! toolchain not repaired');
    expect(text).toContain('✗ toolchain not repaired');
    // CHANGED (english-conversion-docs/AC-23): "nieuwe sessie" became "new session"
    expect(text).toMatch(/new session/);
    expect(text).toContain('Setup script');
  });

  test('cloud-toolchain-zelfherstel/AC-12 framework.md names ADR 0112 at R-TOOL-01', () => {
    const line = framework.split('\n').find((r) => r.includes('**R-TOOL-01**'));

    expect(line).toBeDefined();
    expect(line).toMatch(/0112/);
  });
});
