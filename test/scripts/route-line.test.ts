import { describe, expect, test } from 'vitest';
import { parseRoute, routeLine } from '../../scripts/kit/route.mjs';

// Spec minimum-route/AC-1: the `Route:` line of a PR description.
const one = (route: string, reason: string) => ({ route, reason });

describe('minimum-route/AC-1: exactly one valid line', () => {
  test.each([
    ['lite', 'Route: lite: a typo', one('lite', 'a typo')],
    ['full', 'Route: full: a new page', one('full', 'a new page')],
    ['ultra', 'Route: ultra: touches auth', one('ultra', 'touches auth')],
    ['a reason with a colon', 'Route: full: spec: the script', one('full', 'spec: the script')],
    ['with a dash list mark', '- Route: full: a new page', one('full', 'a new page')],
    ['with a star list mark', '* Route: ultra: rights', one('ultra', 'rights')],
    ['between other text', '## What and why\n\nText.\n\nRoute: lite: a typo\n\nMore text.\n', one('lite', 'a typo')],
    ['with CRLF', '## What\r\n\r\nRoute: full: a new page\r\nMore.\r\n', one('full', 'a new page')],
  ])('minimum-route/AC-1: %s gives the route and reason', (_name, body, expected) => {
    expect(routeLine(body)).toStrictEqual(expected);
  });

  test.each([
    ['a line in a comment next to it', '<!-- Route: ultra: no -->\nRoute: lite: yes'],
    ['a line in a multi-line comment next to it', '<!--\nRoute: ultra: no\n-->\nRoute: lite: yes'],
    ['a line in a backtick fence next to it', '```\nRoute: ultra: no\n```\nRoute: lite: yes'],
    ['a line in a tilde fence next to it', '~~~\nRoute: ultra: no\n~~~\nRoute: lite: yes'],
    ['a line in a longer fence next to it', '````text\nRoute: ultra: no\n````\nRoute: lite: yes'],
    // Comments go first, then fences: the fence that only exists inside a comment opens nothing.
    ['a fence that opens inside a comment', '<!--\n```\n-->\nRoute: lite: yes'],
  ])('minimum-route/AC-1: %s does not count', (_name, body) => {
    expect(routeLine(body)).toStrictEqual(one('lite', 'yes'));
  });
});

describe('minimum-route/AC-1: no route', () => {
  test.each([
    ['an empty description', '', 'missing'],
    ['a description without a line', '## What and why\n\nThe route is full.', 'missing'],
    ['a line only in a comment', '<!-- Route: full: x -->', 'missing'],
    ['a line only in an unclosed comment', '<!--\nRoute: full: x', 'missing'],
    ['a line only in a backtick fence', '```\nRoute: full: x\n```', 'missing'],
    ['a line only in a tilde fence', '~~~\nRoute: full: x\n~~~', 'missing'],
    ['a line only in an unclosed fence', '```\nRoute: full: x', 'missing'],
    ['an unknown name', 'Route: quick: x', 'malformed'],
    ['a capital in the name', 'Route: Ultra: x', 'malformed'],
    ['an empty reason', 'Route: full:', 'malformed'],
    ['a reason of spaces', 'Route: full:   ', 'malformed'],
    ['the placeholder as reason', 'Route: full: <reason>', 'malformed'],
    ['the unfilled template line', 'Route: <lite|full|ultra>: <reason>', 'malformed'],
    ['a control character', 'Route: full: a\u0007b', 'malformed'],
    ['two different lines', 'Route: lite: a\nRoute: ultra: b', 'double'],
    ['two equal lines', 'Route: full: a\nRoute: full: a', 'double'],
    ['a valid line and an indented one', 'Route: lite: a\n Route: ultra: b', 'double'],
    ['a valid line and one in lower case', 'Route: lite: a\nroute: ultra: b', 'double'],
    ['a valid line and a bold one', 'Route: lite: a\n**Route: ultra: b**', 'double'],
    ['a valid line and one with a bold name', 'Route: lite: a\n**Route**: ultra: b', 'double'],
    ['a valid line and a quoted one', 'Route: lite: a\n> Route: ultra: b', 'double'],
    ['a valid line and one with a plus mark', 'Route: lite: a\n+ Route: ultra: b', 'double'],
    ['a valid line and one after a bare CR', 'Route: lite: a\ntext\rRoute: ultra: b', 'double'],
    ['only an indented line', ' Route: lite: a', 'malformed'],
    ['only a line in lower case', 'route: lite: a', 'malformed'],
    ['a reason of a zero-width space', 'Route: lite: \u200B', 'malformed'],
    ['a reason with a hidden character', 'Route: lite: a\u202Eb', 'malformed'],
    ['a reason without a letter or digit', 'Route: lite: ...', 'malformed'],
    ['a valid and a malformed line', 'Route: full: a\nRoute: Ultra: b', 'double'],
  ])('minimum-route/AC-1: %s gives no route', (_name, body, problem) => {
    expect(routeLine(body)).toStrictEqual({ problem });
  });
});

describe('minimum-route/AC-1: parseRoute, the value after `Route:`', () => {
  test.each([
    ['ultra: touches auth', one('ultra', 'touches auth')],
    ['Ultra: x', null],
    ['full: ', null],
    ['full: <reason>', null],
    ['full: a\u0007b', null],
    ['full', null],
  ])('minimum-route/AC-1: parseRoute(%j)', (value, expected) => {
    expect(parseRoute(value)).toStrictEqual(expected);
  });
});
