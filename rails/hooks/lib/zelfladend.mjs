// Self-loading paths (ADR 0071 point 2, spec rolhek-vooraf AC-3): what Claude Code, git or pnpm loads or runs itself
// (`.git/**`, the hook stubs, `.claude/settings.json`, `lefthook.yml`, `.pnpmfile.cjs`). A write there can switch off
// the role gate itself; that is why it checks these paths up front, on every word of the command.
import path from 'node:path';
import { refuse } from './refusal-rules.mjs';
import { gitSubcommand, globTekstRegex, programName } from './shell.mjs';

// Reading without writing; `sed` only without `-i`/`--in-place` (AC-3).
const LEESLIJST = new Set(['cat', 'head', 'tail', 'ls', 'stat', 'wc', 'diff', 'grep', 'rg', 'jq']);
// Git subcommands that write the worktree (AC-3).
const GIT_WERKMAP = new Set([
  'checkout', 'switch', 'restore', 'reset', 'stash', 'apply', 'am', 'cherry-pick', 'merge', 'pull', 'rebase', 'revert',
  'read-tree', 'checkout-index',
]);
// Git subcommands that do not write the worktree (AC-3); only their write options count. Every other subcommand
// (`merge-file`, `clone`, `submodule`, `bundle`, an unknown or new subcommand) checks every word, fail closed.
const GIT_LEZEN = new Set([
  'status', 'log', 'show', 'diff', 'diff-tree', 'diff-index', 'diff-files', 'grep', 'blame', 'ls-files', 'ls-tree', 'ls-remote',
  'rev-parse', 'rev-list', 'cat-file', 'fetch', 'push', 'branch', 'add', 'commit', 'remote', 'describe', 'shortlog', 'reflog',
  'for-each-ref', 'merge-base', 'name-rev', 'format-patch', 'var', 'version', 'help', 'check-ignore', 'check-attr',
  'count-objects', 'show-ref', 'whatchanged', 'range-diff',
  // R-ROLE-08 already refuses writing with `git config` separately (only reading is allowed).
  'config',
]);
// Only these take paths (after `--`); with `apply`, `am`, `stash` … a word after `--` is a patch or something else.
const PAD_SUBCOMMANDO = new Set(['checkout', 'restore', 'checkout-index', 'reset']);
// With these subcommands every word without `-` is a path (there are no refs as single words).
const ALLEEN_PADEN = new Set(['restore', 'checkout-index']);
const GLOB = /[*?[]/;
// Characters that occur in a path; the rest separates (quotes, brackets, `=`, commas in `node -e` text).
const SCHEIDING = /[^\w./*?[\]@+~-]+/;

/**
 * @typedef {{ root: string, cwd: string, cwdOnbekend?: boolean, ruim?: boolean, config: { zelfladend?: readonly string[] | undefined } }} ZelfCtx
 * `ruim`: `Command.ruim` of the segment; a glob class then reads broadly (`globTekstRegex`, review B3, #622).
 * @typedef {{ deny: string[], ask: string[] }} ZelfBesluit
 */

/** @param {string} glob */
function basis(glob) {
  return glob.replace(/\/\*\*$/, '');
}

/**
 * A glob word as a regular expression per path part; `*`, `?` and `[…]` do not match a leading `.` (bash without
 * dotglob). A class as bash reads it, also with POSIX classes (AC-3, #618); without a closing `]` the `[` is literal
 * (spec rolhek-vooraf AC-2 (c), #622). `ruim`: the command had a `\`, `'` or `"`; a class can then match any character
 * (review B3, owner decision 7 November 2026, `globTekstRegex`).
 * @param {string} stuk @param {boolean} [ruim]
 */
function stukRegex(stuk, ruim = false) {
  const voor = GLOB.test(stuk[0] ?? '') ? '(?!\\.)' : '';
  const { regex } = globTekstRegex(stuk, { teken: stukTeken, elk: '[^/]', alles: '[\\s\\S]*', ruim });
  return new RegExp(`^${voor}${regex}$`, 'i');
}

/** One character outside a class: `*`, `?` or literal. @param {string} teken */
function stukTeken(teken) {
  if (teken === '*') return '[^/]*';
  if (teken === '?') return '[^/]';
  return teken.replace(/[.+^${}()|\\[\]]/g, '\\$&');
}

/**
 * The self-loading pattern `rel` points to, or null. A plain word points to the path itself or the directory of a
 * `/**` pattern; a glob points to it when bash can make it match such a path. Case does not count (`.Git` on macOS).
 * `ruim`: see `stukRegex` (review B3, #622).
 * @param {string} rel @param {readonly string[]} lijst @param {boolean} [ruim]
 */
export function zelfladendPatroon(rel, lijst, ruim = false) {
  const behalve = lijst.filter((item) => item.startsWith('!')).map((item) => item.slice(1));
  const stukken = rel.split('/');
  for (const patroon of lijst.filter((item) => !item.startsWith('!'))) {
    const onder = patroon.endsWith('/**');
    const doel = basis(patroon).split('/');
    if (stukken.length < doel.length || (!onder && stukken.length !== doel.length)) continue;
    if (!doel.every((stuk, index) => stukRegex(stukken[index] ?? '', ruim).test(stuk))) continue;
    const uitgezonderd = behalve.some((uitzondering) => {
      const map = basis(uitzondering).split('/');
      return stukken.length >= map.length && map.every((stuk, index) => (stukken[index] ?? '').toLowerCase() === stuk.toLowerCase());
    });
    if (!uitgezonderd) return patroon;
  }
  return null;
}

/** Repo-relative path of a word, or null when it is outside the repository. @param {string} woord @param {ZelfCtx} ctx */
function relatief(woord, ctx) {
  const absoluut = path.posix.resolve(ctx.cwd, woord.replace(/^~(?=\/|$)/, '/~'));
  const rel = path.posix.relative(ctx.root, absoluut);
  return rel === '' || rel.startsWith('..') || path.posix.isAbsolute(rel) ? null : rel;
}

/**
 * A word as a path: git pathspec magic (`:/x`, `:(top)x`, `:!x`) points from the root of the repository.
 * @param {string} deel @param {ZelfCtx} ctx
 */
function padVan(deel, ctx) {
  const magie = /^:(?:\([^)]*\)|[/!^]*)/.exec(deel);
  if (magie === null) return relatief(deel, ctx);
  return relatief(path.posix.join(ctx.root, deel.slice(magie[0].length)), ctx);
}

/** The self-loading paths these words point to. @param {readonly string[]} woorden @param {ZelfCtx} ctx */
function doelen(woorden, ctx) {
  const lijst = ctx.config.zelfladend ?? [];
  const gevonden = new Set();
  for (const woord of woorden)
    for (const deel of [woord, ...woord.split(SCHEIDING)]) {
      const rel = deel === '' ? null : padVan(deel, ctx);
      if (rel !== null && zelfladendPatroon(rel, lijst, ctx.ruim) !== null) gevonden.add(rel);
    }
  return [...gevonden];
}

/**
 * `sed` writes with `-i`/`--in-place`, with a script from a file (`-f`) and with the command `w`/`W` (`s/a/b/w x`, `w x`).
 * @param {readonly string[]} args
 */
function sedSchrijft(args) {
  if (args.some((arg) => /^(?:-[^-]*[if]|--in-place|--file)/.test(arg))) return true;
  // The script: the values of `-e`/`--expression`, otherwise the first word without `-`. Any `w`, `W` or `e` in it can
  // write or start a command (`s|a|b|w x`, `$!w x`, `e cp …`, `s/a/b/e`); fail closed, also on a literal e.
  const scripts = args.flatMap((arg, index) => {
    if (/^--e[a-z]*=/.test(arg)) return [arg.slice(arg.indexOf('=') + 1)];
    if (/^-[^-]*e./.test(arg)) return [arg.slice(arg.indexOf('e') + 1)];
    const vorige = args[index - 1] ?? '';
    return /^-[^-]*e$/.test(vorige) || /^--e[a-z]*$/.test(vorige) ? [arg] : [];
  });
  const script = scripts.length > 0 ? scripts : args.filter((arg) => !arg.startsWith('-')).slice(0, 1);
  return script.some((tekst) => /[wWe]/.test(tekst));
}

/**
 * Words the program can write: for a read program none (only the redirects), for git outside the worktree only the
 * values of write options (`--output=…`, `-o …`, `--output-directory …`).
 * @param {readonly string[]} argv
 */
function schrijfWoorden(argv) {
  const naam = programName(argv[0] ?? '');
  const args = argv.slice(1);
  if (naam === 'sed' && !sedSchrijft(args)) return [];
  if (LEESLIJST.has(naam)) return [];
  if (naam !== 'git') return argv.slice(1);
  const { subcommand, rest } = gitSubcommand(args);
  if (!GIT_LEZEN.has(subcommand)) return argv.slice(1);
  return rest.flatMap((arg, index) => {
    if (/^--o[a-z-]*=/.test(arg)) return [arg.slice(arg.indexOf('=') + 1)];
    const vorige = rest[index - 1] ?? '';
    return /^-[^-]*o$/.test(vorige) || /^--o[a-z-]*$/.test(vorige) ? [arg] : [];
  });
}

/**
 * `git restore --staged` without `--worktree` touches only the index (also `-S` and an abbreviation such as `--stag`).
 * @param {readonly string[]} opties the words before `--`
 */
function alleenIndex(opties) {
  const index = opties.some((arg) => /^--stag/.test(arg) || /^-[^-]*S/.test(arg));
  const werkmap = opties.some((arg) => /^--wor/.test(arg) || /^-[^-]*W/.test(arg));
  return index && !werkmap;
}

/**
 * A literal path in the repository that is not self-loading and contains none either (`.`, `.claude` do not count).
 * @param {string} pad @param {ZelfCtx} ctx
 */
function explicietBuiten(pad, ctx) {
  const rel = GLOB.test(pad) || pad.startsWith(':') || pad.includes('\\') ? null : relatief(pad, ctx);
  if (rel === null || doelen([pad], ctx).length > 0) return false;
  return !(ctx.config.zelfladend ?? []).some((patroon) => !patroon.startsWith('!') && basis(patroon).toLowerCase().startsWith(`${rel.toLowerCase()}/`));
}

/**
 * A git subcommand that writes the worktree is allowed for a subagent only with explicit paths outside the self-loading
 * list (`git checkout -- src/x.ts`).
 * @param {readonly string[]} argv @param {ZelfCtx} ctx
 */
function gitWerkmapZonderPaden(argv, ctx) {
  // `git -C /elders …` writes another repository; `doelen` checks the paths themselves.
  if (programName(argv[0] ?? '') !== 'git' || relatief(ctx.cwd, ctx) === null && ctx.cwd !== ctx.root) return null;
  const { subcommand, rest } = gitSubcommand(argv.slice(1));
  if (!GIT_WERKMAP.has(subcommand) || zonderWerkmapPaden(subcommand, rest, ctx)) return null;
  const paden = gitPaden(subcommand, rest);
  return paden.length > 0 && paden.every((pad) => explicietBuiten(pad, ctx)) ? null : subcommand;
}

/**
 * A branch switch without paths (`git switch -c x`, `git checkout feat/x`; AC-6, fresh main) only puts down committed
 * content; `git restore --staged` touches only the index.
 * @param {string} subcommand @param {readonly string[]} rest @param {ZelfCtx} ctx
 */
function zonderWerkmapPaden(subcommand, rest, ctx) {
  const scheiding = rest.indexOf('--');
  if (rest.some((arg) => arg.startsWith('--pathspec-f'))) return false;
  if (subcommand === 'switch') return true;
  const losse = rest.filter((arg) => !arg.startsWith('-'));
  // `git checkout .` or `git checkout .claude` is a path, not a branch: only a word that cannot be a self-loading path
  // or a directory above one counts as a branch switch.
  if (subcommand === 'checkout') return scheiding < 0 && losse.length <= 1 && losse.every((woord) => !kanZelfladendRaken(woord, ctx));
  return subcommand === 'restore' && alleenIndex(scheiding >= 0 ? rest.slice(0, scheiding) : rest);
}

/** A word that (through a glob, pathspec magic or as a directory above) can hit a self-loading path. @param {string} woord @param {ZelfCtx} ctx */
function kanZelfladendRaken(woord, ctx) {
  return GLOB.test(woord) || woord.startsWith(':') || woord.includes('\\') || doelen([woord], ctx).length > 0 || bovenZelfladend(woord, ctx);
}

/** The paths the command names: after `--`, or the single words where git reads them as a path. @param {string} subcommand @param {readonly string[]} rest */
function gitPaden(subcommand, rest) {
  if (!PAD_SUBCOMMANDO.has(subcommand) || rest.some((arg) => arg.startsWith('--pathspec-f'))) return [];
  const scheiding = rest.indexOf('--');
  if (scheiding >= 0) return rest.slice(scheiding + 1);
  const losse = rest.filter((arg) => !arg.startsWith('-'));
  if (ALLEEN_PADEN.has(subcommand)) return losse;
  return subcommand === 'checkout' ? losse.slice(1) : [];
}

/**
 * `git -C <map>` moves where the paths apply; `--work-tree`/`--git-dir` move the worktree itself (then the check fails closed).
 * @param {readonly string[]} argv @param {ZelfCtx} ctx
 * @returns {{ ctx: ZelfCtx, omgelegd: boolean }}
 */
function gitWerkmap(argv, ctx) {
  if (programName(argv[0] ?? '') !== 'git') return { ctx, omgelegd: false };
  let cwd = ctx.cwd;
  let omgelegd = false;
  for (let index = 1; index < argv.length && (argv[index] ?? '').startsWith('-'); index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '-C') cwd = path.posix.resolve(cwd, argv[(index += 1)] ?? '');
    else if (/^--(?:work-tree|git-dir)/.test(arg)) {
      omgelegd = true;
      if (!arg.includes('=')) index += 1;
    } else if (['-c', '--namespace', '--exec-path'].includes(arg)) index += 1;
  }
  return { ctx: { ...ctx, cwd }, omgelegd };
}

const KOPIEER = new Set(['cp', 'rsync', 'install', 'ln']);
// A source name that can itself become a self-loading path or a directory above one.
const RISICONAAM = new Set(['.', '.git', '.claude', 'hooks', 'settings.json', 'lefthook.yml', '.pnpmfile.cjs']);
// Extractors: the target is the option value or, without it, the current directory.
const UITPAK = [
  { namen: ['tar', 'bsdtar'], uitpakken: /^(?:-[a-zA-Z]*x|--extract|--get)/, doel: /^(?:-C|--directory|--cd)/ },
  { namen: ['unzip'], uitpakken: /./, doel: /^-d$/ },
  { namen: ['cpio'], uitpakken: /^(?:-[a-zA-Z]*i|--extract)/, doel: /^(?:-D|--directory)/ },
  { namen: ['pax'], uitpakken: /^-[a-zA-Z]*r/, doel: /(?!)/ },
  { namen: ['ar'], uitpakken: /^-[a-zA-Z]*x/, doel: /^--output/ },
];
// Deleting or moving: every source that is a directory above self-loading paths can replace them (`mv .claude /tmp/o`).
const WISSEN = new Set(['rm', 'rmdir', 'mv', 'shred', 'unlink']);

/**
 * The target of an extractor, or undefined when the program is no extractor.
 * @param {string} naam @param {{ args: readonly string[], losse: readonly string[], waarde: (optie: RegExp) => string | null }} commando
 * @returns {string[] | undefined}
 */
function uitpakDoel(naam, { args, losse, waarde }) {
  const uitpak = UITPAK.find((soort) => soort.namen.includes(naam));
  // `tar xf x.tar`, `ar x lib.a`: the first word may be an option cluster without `-`.
  const zonderStreep = /^[a-zA-Z]*x[a-zA-Z]*$/.test(args[0] ?? '') && naam !== 'unzip';
  if (uitpak !== undefined) return zonderStreep || args.some((arg) => uitpak.uitpakken.test(arg)) ? [waarde(uitpak.doel) ?? '.'] : [];
  if (/^7z[a-z]?$/.test(naam)) return ['x', 'e'].includes(losse[0] ?? '') ? [waarde(/^-o/) ?? '.'] : [];
  return undefined;
}

/** The start paths of `find` with `-delete` or `-exec` (without a path: the current directory). @param {readonly string[]} args */
function findPaden(args) {
  if (!args.some((arg) => /^-(?:delete|exec|execdir|ok|okdir)$/.test(arg))) return [];
  const eerste = args.findIndex((arg) => arg.startsWith('-'));
  const paden = eerste < 0 ? args : args.slice(0, eerste);
  return paden.length > 0 ? [...paden] : ['.'];
}

/**
 * Target directories of copying, moving and extracting (`cp -r /tmp/x/. .`, `mv /tmp/x .claude`, `tar -x -C .claude`,
 * `unzip -o x.zip`, `7z x x.zip`), and what `rm`, `mv` or `find -delete` deletes.
 * @param {readonly string[]} argv
 * @returns {string[]}
 */
function mapDoelen(argv) {
  const naam = programName(argv[0] ?? '');
  const args = argv.slice(1);
  const losse = args.filter((arg) => !arg.startsWith('-'));
  const waarde = (/** @type {RegExp} */ optie) => {
    const index = args.findIndex((arg) => optie.test(arg));
    if (index < 0) return null;
    const arg = args[index] ?? '';
    if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1);
    return /^-[a-zA-Z]$/.test(arg) || arg.startsWith('--') ? args[index + 1] ?? null : arg.slice(2);
  };
  const uitpak = uitpakDoel(naam, { args, losse, waarde });
  if (uitpak !== undefined) return uitpak;
  if (naam === 'find') return findPaden(args);
  // `-t map`, `-tmap` and `--target-directory=map`: then all single words are sources.
  const doelOptie = waarde(/^(?:-t|--target-directory)/);
  if (WISSEN.has(naam)) return doelOptie === null ? losse : [...losse, doelOptie];
  if (!KOPIEER.has(naam)) return [];
  const bronnen = doelOptie === null ? losse.slice(0, -1) : losse;
  const recursief = args.some((arg) => /^(?:-[a-zA-Z]*[rRa]|--recursive|--archive)/.test(arg));
  const risico = recursief || bronnen.some((bron) => RISICONAAM.has(path.posix.basename(bron)));
  const doel = doelOptie ?? losse.at(-1);
  return risico && doel !== undefined ? [doel] : [];
}

/** A directory above (or equal to) a self-loading path, the root included. @param {string} doel @param {ZelfCtx} ctx */
function bovenZelfladend(doel, ctx) {
  const absoluut = path.posix.resolve(ctx.cwd, doel);
  const rel = path.posix.relative(ctx.root, absoluut);
  // `rm -rf ..` or `/`: a directory above the repository contains all self-loading paths too.
  if (rel.split('/').every((stuk) => stuk === '..')) return true;
  if (rel.startsWith('..') || path.posix.isAbsolute(rel)) return false;
  return (ctx.config.zelfladend ?? []).some((patroon) =>
    !patroon.startsWith('!') && (rel === '' || basis(patroon).toLowerCase().startsWith(`${rel.toLowerCase()}/`)));
}

/**
 * Options a wrapper (`env -C map`, `sudo -u x`) left behind in argv: removed, with `-C`/`--chdir` as the new directory.
 * @param {readonly string[]} argv @param {ZelfCtx} ctx
 * @returns {{ argv: readonly string[], ctx: ZelfCtx }}
 */
function zonderOmhulsel(argv, ctx) {
  let index = 0;
  let cwd = ctx.cwd;
  while ((argv[index] ?? '').startsWith('-')) {
    const optie = argv[index] ?? '';
    const metWaarde = /^-[a-zA-Z]*[CuagUhpDr]$/.test(optie) || /^--(?:chdir|unset|argv0|user|group)$/.test(optie);
    const vast = /^-[a-zA-Z]*C(.+)$/.exec(optie);
    const map = /^--chdir=/.test(optie) ? optie.slice('--chdir='.length) : /^-[a-zA-Z]*C$|^--chdir$/.test(optie) ? argv[index + 1] : vast?.[1];
    if (map !== undefined) cwd = path.posix.resolve(cwd, map);
    index += metWaarde ? 2 : 1;
  }
  return { argv: argv.slice(index), ctx: { ...ctx, cwd } };
}

/**
 * A refusal: ask for the main session, deny for a subagent.
 * @param {string} melding @param {string} role @param {ZelfBesluit} besluit
 */
function weiger(melding, role, besluit) {
  if (role === 'hoofdsessie') besluit.ask.push(melding);
  else refuse(besluit, 'self-loading-path', `subagent: ${melding}`);
}

/**
 * Git that writes the worktree: closed with `--work-tree`/`--git-dir`; for a subagent only with explicit paths outside
 * the list; for the main session ask on a directory above self-loading paths or a glob (`git checkout .claude`,
 * `git restore .`).
 * @param {readonly string[]} argv @param {{ ctx: ZelfCtx, omgelegd: boolean, role: string }} wie @param {ZelfBesluit} besluit
 */
function gitBesluit(argv, { ctx, omgelegd, role }, besluit) {
  if (programName(argv[0] ?? '') !== 'git') return;
  const { subcommand } = gitSubcommand(argv.slice(1));
  if (omgelegd && !GIT_LEZEN.has(subcommand)) {
    weiger(`git ${subcommand} with --work-tree/--git-dir: the role gate does not see which worktree is written`, role, besluit);
    return;
  }
  const { rest } = gitSubcommand(argv.slice(1));
  // `git rm -r .claude`, `git mv .claude x`, `git rm -r ':/'`: deleting or moving above self-loading paths;
  // `git sparse-checkout` takes whole directories out of the worktree.
  const wist = (subcommand === 'rm' && !rest.some((arg) => /^--cac/.test(arg))) || subcommand === 'mv';
  if (subcommand === 'sparse-checkout' || (wist && rest.some((woord) => !woord.startsWith('-') && kanZelfladendRaken(woord, ctx)))) {
    weiger(`git ${subcommand} can take self-loading paths out of the worktree (spec rolhek-vooraf AC-3)`, role, besluit);
    return;
  }
  const git = gitWerkmapZonderPaden(argv, ctx);
  if (git === null) return;
  if (role !== 'hoofdsessie')
    refuse(besluit, 'self-loading-path', `subagent: git ${git} writes the worktree, self-loading paths too; only with explicit paths outside the self-loading list (spec rolhek-vooraf AC-3)`);
  else if (argv.slice(2).some((woord) => !woord.startsWith('-') && kanZelfladendRaken(woord, ctx)))
    besluit.ask.push(`git ${git} with a directory above self-loading paths or a glob may write them back (spec rolhek-vooraf AC-3)`);
}

/**
 * AC-3: `.git/**` is deny for every role; the other self-loading paths deny for a subagent and ask for the main
 * session. `ctx.cwd` is the directory after an earlier `cd` in the same command.
 * `ruim`: `Command.ruim`; then a glob class in every word and every redirect matches any character (review B3, #622,
 * owner decision 7 November 2026).
 * @param {{ argv: readonly string[], redirects: readonly string[], role: string, ruim?: boolean }} commando
 * @param {ZelfCtx} basisCtx @param {ZelfBesluit} besluit
 */
export function zelfladend({ argv: ruw, redirects, role, ruim = false }, basisCtx, besluit) {
  const kaal = zonderOmhulsel(ruw, { ...basisCtx, ruim });
  const { argv } = kaal;
  const { ctx, omgelegd } = gitWerkmap(argv, kaal.ctx);
  if (ctx.cwdOnbekend === true && (redirects.length > 0 || schrijfWoorden(argv).length > 0 || gitWerkmapZonderPaden(argv, ctx) !== null)) {
    const melding = 'after a `cd` to a directory known only at run time ($, backtick, or more than 32 possible directories), the role gate does not see where paths land (spec rolhek-vooraf AC-3)';
    // A target with a `.git` part can hit `.git/**` from an unknown directory: deny for every role, as in a known
    // directory (R-ROLE-03; spec rolhek-aanvalscorpus, review B5).
    // The same split as `doelen` (`--target-directory=.git/hooks`), then per path part.
    const gitDoel = [...redirects, ...schrijfWoorden(argv)]
      .flatMap((woord) => [woord, ...woord.split(SCHEIDING)])
      .some((deel) => deel.split('/').some((stuk) => stukRegex(stuk, ruim).test('.git')));
    if (gitDoel) refuse(besluit, 'git-dir-write', `${melding}; a target with .git is forbidden, for every role (R-ROLE-03)`);
    else weiger(melding, role, besluit);
  }
  for (const rel of doelen([...redirects, ...schrijfWoorden(argv)], ctx)) {
    const melding = `${rel} is a self-loading path (spec rolhek-vooraf AC-3): Claude Code, git or pnpm loads it itself, bypassing the role gate`;
    // A glob that bash makes match `.git` (`.gi[t]`, `.gi[[:alpha:]]`) also falls under `.git/**` (AC-3, #618).
    if (stukRegex(rel.split('/')[0] ?? '', ruim).test('.git')) refuse(besluit, 'git-dir-write', `${melding}; forbidden, for every role (R-ROLE-03)`);
    else weiger(melding, role, besluit);
  }
  for (const doel of mapDoelen(argv).filter((kandidaat) => bovenZelfladend(kandidaat, ctx)))
    weiger(`\`${doel}\` is a directory above self-loading paths; copying, moving, unpacking or deleting there can replace them (spec rolhek-vooraf AC-3)`, role, besluit);
  gitBesluit(argv, { ctx, omgelegd, role }, besluit);
}
