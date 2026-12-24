// The Claude Code status line (framework §8): branch, how far behind main, changed files, the local stack, the share of
// context in use and the model. Pure; rails/hooks/statusregel.mjs gathers the facts without network.

/** Ports as scripts/doctor.sh reads them: from .env.local (`NAAM=<cijfers>`, last one wins), otherwise the default. */
const STACK = [
  { naam: 'Postgres', sleutel: 'PG_PORT', standaard: 54322 },
  { naam: 'Mailpit', sleutel: 'MAIL_UI_PORT', standaard: 54324 },
  { naam: 'API', sleutel: 'API_PORT', standaard: 8787 },
  { naam: 'Web', sleutel: 'WEB_PORT', standaard: 5173 },
];

/**
 * @param {string | null} envLocal the content of .env.local, or null
 * @returns {{ naam: string, poort: number }[]}
 */
export function poorten(envLocal) {
  const regels = (envLocal ?? '').split('\n');
  return STACK.map(({ naam, sleutel, standaard }) => {
    const waarden = regels.flatMap((regel) => {
      const gevonden = new RegExp(`^${sleutel}=([0-9]+)$`).exec(regel.trimEnd());
      return gevonden?.[1] === undefined ? [] : [Number(gevonden[1])];
    });
    return { naam, poort: waarden.at(-1) ?? standaard };
  });
}

/**
 * @param {{ branch: string, achter: number | null, gewijzigd: number, uit: readonly string[], context?: number, model?: string }} feiten `context`: percentage of context in use
 * @returns {string}
 */
export function statusregel({ branch, achter, gewijzigd, uit, context, model }) {
  return [
    branch,
    achter !== null && achter > 0 ? `${String(achter)} behind main` : '',
    gewijzigd > 0 ? `${String(gewijzigd)} changed` : '',
    uit.length === 0 ? 'stack ✓' : `stack ✗ (${uit.join(', ')})`,
    typeof context === 'number' && Number.isFinite(context) ? `${String(Math.round(context))}% context` : '',
    model ?? '',
  ]
    .filter((deel) => deel !== '')
    .join(' · ');
}
