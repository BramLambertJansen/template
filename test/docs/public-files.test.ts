import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// The two files GitHub shows to a visitor (ticket 45, decision D41).
const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

// Only the template has `maintenance` in its gates; an app chooses its own licence and contact address.
const gates: unknown = JSON.parse(read('.claude/gates.json'));
const IS_TEMPLATE = typeof gates === 'object' && gates !== null && 'maintenance' in gates;

test('LICENSE is the MIT text with a year and a holder', () => {
  if (!IS_TEMPLATE) return;
  const [title, , holder, , grant] = read('LICENSE').split('\n');
  expect(title).toBe('MIT License');
  expect(holder).toMatch(/^Copyright \(c\) \d{4} \S/);
  expect(grant).toMatch(/^Permission is hereby granted, free of charge/);
  expect(read('LICENSE')).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND');
});

// An app made from the template copies this file: a fixed address would send its reports to the template.
test('SECURITY.md sends a report to private vulnerability reporting and names no fixed repository or mail address', () => {
  if (!IS_TEMPLATE) return;
  const text = read('SECURITY.md');
  expect(text).toContain('**Report a vulnerability**');
  expect(text).toMatch(/do not open a public issue/i);
  expectAbsent(text, /github\.com\/|\S@\S/, { recognizes: ['https://github.com/owner/repo', 'security@example.com'] });
});

test('the starter does not ship the LICENSE of the template', () => {
  if (!IS_TEMPLATE) return;
  const manifest: unknown = JSON.parse(read('.kit/starter.json'));
  if (typeof manifest !== 'object' || manifest === null) throw new Error('.kit/starter.json is no object');
  // Both lists of single files; a tree is a directory and cannot hold a file of the root.
  const listed = ['files' in manifest ? manifest.files : [], 'rootFiles' in manifest ? manifest.rootFiles : []].flat();
  expect(listed).toContain('tsconfig.json');
  expect(listed).toContain('eslint.config.js');
  expect(listed).not.toContain('LICENSE');
});
