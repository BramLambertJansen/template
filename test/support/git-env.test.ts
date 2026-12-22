import { expect, test } from 'vitest';
import { GIT_ENV, gitFixtureEnv } from './git-env.ts';

test('Git fixtures override inherited author, committer and config paths', () => {
  expect(GIT_ENV).toStrictEqual({
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  });
});

test('a custom fixture identity keeps both config paths isolated', () => {
  expect(gitFixtureEnv('Test', 'test@example.test')).toStrictEqual({
    ...GIT_ENV,
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.test',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.test',
  });
});
