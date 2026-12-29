// The Claude Code status line (framework §8): branch, how far behind main, changed files, the local stack, the share of
// context in use and the model. Pure; rails/hooks/status-line.mjs gathers the facts without network.

/** Ports as scripts/doctor.sh reads them: from .env.local (`NAAM=<cijfers>`, last one wins), otherwise the default. */
const STACK = [
  { name: 'Postgres', key: 'PG_PORT', standard: 54322 },
  { name: 'Mailpit', key: 'MAIL_UI_PORT', standard: 54324 },
  { name: 'API', key: 'API_PORT', standard: 8787 },
  { name: 'Web', key: 'WEB_PORT', standard: 5173 },
];

/**
 * @param {string | null} envLocal the content of .env.local, or null
 * @returns {{ name: string, port: number }[]}
 */
export function ports(envLocal) {
  const lines = (envLocal ?? '').split('\n');
  return STACK.map(({ name, key, standard }) => {
    const values = lines.flatMap((line) => {
      const found = new RegExp(`^${key}=([0-9]+)$`).exec(line.trimEnd());
      return found?.[1] === undefined ? [] : [Number(found[1])];
    });
    return { name, port: values.at(-1) ?? standard };
  });
}

/**
 * @param {{ branch: string, behind: number | null, changed: number, out: readonly string[], context?: number, model?: string }} facts `context`: percentage of context in use
 * @returns {string}
 */
export function statusLine({ branch, behind, changed, out, context, model }) {
  return [
    branch,
    behind !== null && behind > 0 ? `${String(behind)} behind main` : '',
    changed > 0 ? `${String(changed)} changed` : '',
    out.length === 0 ? 'stack ✓' : `stack ✗ (${out.join(', ')})`,
    typeof context === 'number' && Number.isFinite(context) ? `${String(Math.round(context))}% context` : '',
    model ?? '',
  ]
    .filter((part) => part !== '')
    .join(' · ');
}
