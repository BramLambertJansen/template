import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The Postgres patch is a choice in db/docker/Dockerfile (R-DB-18). A plain apt install of pgTAP upgraded the server from
// 17.11 to 17.12 without a change in the repo.
const dockerfile = readFileSync(new URL('../../db/docker/Dockerfile', import.meta.url), 'utf8');

/** The words after `apt-get install` up to the next command, without quotes. */
function installedPackages(): string[] {
  const command = /apt-get install([^&;]*)/.exec(dockerfile.replaceAll('\\\n', ' '))?.[1] ?? '';
  return command
    .replaceAll('"', '')
    .split(/\s+/)
    .filter((word) => word !== '' && !word.startsWith('-'));
}

test('the base image is an exact Postgres 17 patch with a digest', () => {
  expect(dockerfile).toMatch(/^FROM postgres:17\.\d+-[a-z]+@sha256:[0-9a-f]{64}$/m);
});

test('installing pgTAP cannot move the server or the client off the version of the image', () => {
  const packages = installedPackages();
  // A pgTAP build that asks for a newer server would otherwise stop every fresh build.
  expect(packages.filter((name) => /^postgresql-17-pgtap=\d/.test(name))).toHaveLength(1);
  // The official image sets PG_VERSION to its exact package version; apt refuses to upgrade past it.
  expect(packages).toContain('postgresql-17=$PG_VERSION');
  expect(packages).toContain('postgresql-client-17=$PG_VERSION');
});
