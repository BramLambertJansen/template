// Spread after process.env for fixture commits that need a fixed identity even when the host sets one.
export function gitFixtureEnv(name: string, email: string) {
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  };
}

export const GIT_ENV = gitFixtureEnv('t', 't@example.com');
