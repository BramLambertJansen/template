// One numbering per ADR directory (ADR 0089 point 6): `docs/adr/` (of the app, with the archive while it exists) and
// `docs/template/adr/` (of the template) each count separately; no separate historical register.

/** The ADR directories, app first. */
export const ADR_DIRS = /** @type {const} */ (['docs/adr/', 'docs/template/adr/']);

const ADR_FILE = /^docs\/(?:(template\/adr)|adr(?:\/archief)?)\/(\d{4})-[^/]+\.md$/;

/** @param {string} file */
export function adrNumber(file) {
  return ADR_FILE.exec(file)?.[2];
}

/**
 * The directory in which the number of an ADR counts (`docs/adr/archief/` counts in `docs/adr/`), or undefined for
 * another path.
 * @param {string} file @returns {(typeof ADR_DIRS)[number] | undefined}
 */
export function adrMap(file) {
  const match = ADR_FILE.exec(file);
  if (match === null) return undefined;
  return match[1] === undefined ? 'docs/adr/' : 'docs/template/adr/';
}

/**
 * Every `.md` file in docs/adr/ (and archief/) and docs/template/adr/ is named `NNNN-slug.md`, otherwise it falls
 * outside the numbering (`0040_x.md`, `00400-x.md`). Excepted: README.md and templates (name starts with `_`).
 * @param {readonly string[]} files @returns {{ key: string, message: string }[]}
 */
export function invalidAdrNames(files) {
  return files
    .filter(
      (file) =>
        /^docs\/(?:template\/adr|adr(?:\/archief)?)\/(?!README\.md$|_)[^/]+\.md$/.test(file) &&
        adrNumber(file) === undefined,
    )
    .map((file) => ({
      key: `docs:${file}:adr-name`,
      message: `${file}: an ADR is named NNNN-slug.md (four digits, a hyphen, a slug); README.md and the _ templates excepted`,
    }));
}

/**
 * The number in the heading (`# NNNN — titel`) is the number of the file (ADR 0089 point 4).
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {{ key: string, message: string }[]}
 */
export function adrHeadingViolations(files, read) {
  return files.flatMap((file) => {
    const number = adrNumber(file);
    if (number === undefined) return [];
    const heading = /^# (.*)$/m.exec(read(file))?.[1];
    if (heading?.startsWith(`${number} `) === true) return [];
    return [
      {
        key: `docs:${file}:adr-heading`,
        message: `${file}: the heading does not start with the file number; write "# ${number} — <title>"`,
      },
    ];
  });
}

/**
 * A number is unique per directory (ADR 0089 point 6): the same number in `docs/adr/` and `docs/template/adr/` is no
 * duplicate. `docs/adr/` keeps the key `docs:adr:<number>:duplicate`, the template directory gets
 * `docs:template/adr:<number>:duplicate`.
 * @param {readonly string[]} files @returns {{ key: string, message: string }[]}
 */
export function duplicateAdrNumbers(files) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const file of files) {
    const number = adrNumber(file);
    const group = `${adrMap(file) ?? ''}:${number ?? ''}`;
    if (number !== undefined) groups.set(group, [...(groups.get(group) ?? []), file]);
  }
  return [...groups]
    .filter(([, paths]) => paths.length > 1)
    .map(([group, paths]) => {
      const [map = '', number = ''] = group.split(':');
      const names = paths.map((file) => file.replace('docs/adr/archief/', 'docs/adr/')).sort();
      const legacy =
        names.join('\n') ===
        ['docs/adr/0039-lokale-gate-hergebruik.md', 'docs/adr/0039-stack-provider-neutraal-en-toolchain.md'].join('\n');
      // The existing ratchet key applies exclusively to this historical pair, never to new misuse of 0039.
      const suffix = number === '0039' && !legacy ? `:${[...paths].sort().join('|')}` : '';
      return {
        key: `docs:${map.slice('docs/'.length, -1)}:${number}:duplicate${suffix}`,
        message: `ADR number ${number} is already used in more than one file: ${paths.join(', ')}`,
      };
    });
}
