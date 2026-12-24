import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// The two files GitHub shows to a visitor (ticket 45, decision D41).
const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('LICENSE is the MIT text with a year and a holder', () => {
  const [title, , holder, , grant] = read('LICENSE').split('\n');
  expect(title).toBe('MIT License');
  expect(holder).toMatch(/^Copyright \(c\) \d{4} \S/);
  expect(grant).toMatch(/^Permission is hereby granted, free of charge/);
  expect(read('LICENSE')).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND');
});

// An app made from the template copies this file: a fixed address would send its reports to the template.
test('SECURITY.md sends a report to private vulnerability reporting and names no fixed repository or mail address', () => {
  const text = read('SECURITY.md');
  expect(text).toContain('**Report a vulnerability**');
  expect(text).toMatch(/do not open a public issue/i);
  expectAbsent(text, /github\.com\/|\S@\S/, { recognizes: ['https://github.com/owner/repo', 'security@example.com'] });
});
