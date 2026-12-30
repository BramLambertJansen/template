// The guard on the flags of a kit script: a flag outside its list stops the script before it writes, starts or fetches
// something (spec english-conversion-contract, AC-7). No imports, so that it also works in the starter.

/**
 * The arguments, once every flag before a bare `--` is in `known`; otherwise a TypeError, as from `parseArgs` of Node,
 * that names the first unknown one.
 * `--flag=value` is only for a script that reads that form and lists `--flag=`; elsewhere it would pass and be ignored.
 * @param {string} script the file name in the message, e.g. `metrics.mjs`
 * @param {readonly string[]} argv @param {readonly string[]} known
 * @returns {string[]}
 */
export function knownFlags(script, argv, known) {
  const end = argv.indexOf('--');
  const head = end === -1 ? argv : argv.slice(0, end);
  for (const arg of head) {
    if (!arg.startsWith('--')) continue;
    const [flag = ''] = arg.split('=');
    if (!known.includes(flag)) throw new TypeError(`${script}: unknown flag ${flag}`);
    if (arg !== flag && !known.includes(`${flag}=`)) throw new TypeError(`${script}: ${flag} does not take "="`);
  }
  return [...argv];
}
