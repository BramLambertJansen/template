import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from './audit.ts';

// defineAuditActions (spec audit-log AC-28, ADR 0051): the registration pattern of defineErrorCodes. An app registers
// its own actions without changing core; an error in the registration throws on creation, so at startup.
const details = z.object({ reason: z.string() });

describe('defineAuditActions (extension point, ADR 0040; audit/AC-28)', () => {
  test('an app registers actions with a target type and a details schema', () => {
    const actions = defineAuditActions({
      'note.archive': { target: 'note', details },
      'note.sub_item.restore': { target: 'note_item', details },
    });

    expect(Object.keys(actions)).toStrictEqual(['note.archive', 'note.sub_item.restore']);
    expect(actions['note.archive'].target).toBe('note');
  });

  test('an empty registration is valid (the template registers no app actions)', () => {
    expect(Object.keys(defineAuditActions({}))).toStrictEqual([]);
  });

  test.each(['core.x.y', 'core.account.invite', 'core.note.archive'])(
    'refuses the key %j: the prefix core. belongs to core',
    (key) => {
      expect(() => defineAuditActions({ [key]: { target: 'note', details } })).toThrow();
    },
  );

  test.each([
    'note',
    'Note.archive',
    'note.Archive',
    'note.archive2',
    'note..archive',
    'note.archive.',
    '.note.archive',
    'note-x.archive',
    'note.archive-all',
    '',
  ])('refuses the key %j: outside the pattern ^[a-z]+(\\.[a-z_]+)+$', (key) => {
    expect(() => defineAuditActions({ [key]: { target: 'note', details } })).toThrow();
  });

  test.each(['account', 'Note', 'note-item', 'note item', 'note1', ''])(
    'refuses the target type %j: account belongs to core, the rest does not match ^[a-z_]+$',
    (target) => {
      expect(() => defineAuditActions({ 'note.archive': { target, details } })).toThrow();
    },
  );

  test('details is parsed strictly: an unknown key fails', () => {
    const actions = defineAuditActions({ 'note.archive': { target: 'note', details } });

    expect(actions['note.archive'].details.parse({ reason: 'duplicate' })).toStrictEqual({ reason: 'duplicate' });
    expect(() => actions['note.archive'].details.parse({ reason: 'duplicate', extra: 1 })).toThrow();
  });
});
