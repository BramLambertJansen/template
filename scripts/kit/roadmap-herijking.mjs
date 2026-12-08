// Recalibration gets a trigger (ADR 0070 point 5, meting-stuurt/AC-7, R-DOC-08): when a PR closes a roadmap phase,
// check:roadmap demands a recalibration line in docs/roadmap-archief.md. A phase closes when it had at least one open item
// on the base (`- [ ]` under `## Nu` or `## Volgende`, phase from the first line via `faseVan`) and none left in the
// worktree (ticked, parked or moved). The line sits under the heading `### Fase <n>`, starts with `Herijking fase <n>:` and
// names an ISO date, `leespad` with a number in KB and `trend`; it is new against the base. Items without a phase do not count.
// Pure core without git or fs; check-roadmap.mjs supplies the texts.
import { faseVan } from './feiten-tekst.mjs';
import { roadmapSection } from './roadmap-words.mjs';

const ARCHIEF = 'docs/roadmap-archief.md';
const OPEN = /^- \[ \] (.*)$/;
const KOP2 = /^## (.+?)\s*$/;

/**
 * Per phase number the count of open items under `## Nu` and `## Volgende`.
 * @param {string | null} roadmap
 * @returns {Map<number, number>}
 */
export function openPerFase(roadmap) {
  /** @type {Map<number, number>} */
  const per = new Map();
  let sectie = '';
  for (const regel of (roadmap ?? '').split('\n')) {
    const kop = KOP2.exec(regel);
    // `## Now` and `## Next` count as `## Nu` and `## Volgende` (spec english-conversion-expand/AC-14).
    if (kop !== null) sectie = roadmapSection(kop[1] ?? '');
    const item = OPEN.exec(regel);
    if (item === null || !['Nu', 'Volgende'].includes(sectie)) continue;
    const fase = faseVan(item[1] ?? '');
    if (fase !== null) per.set(fase.nummer, (per.get(fase.nummer) ?? 0) + 1);
  }
  return per;
}

/**
 * The lines under `### Fase <n>` (followed by a space or the end of the line), up to the next `## ` or `### ` heading.
 * @param {string | null} archief @param {number} n
 */
function onderFase(archief, n) {
  const regels = (archief ?? '').split('\n');
  const kop = new RegExp(`^### Fase ${String(n)}(?: |$)`);
  const start = regels.findIndex((regel) => kop.test(regel));
  if (start === -1) return [];
  const rest = regels.slice(start + 1);
  const eind = rest.findIndex((regel) => /^#{2,3} /.test(regel));
  return eind === -1 ? rest : rest.slice(0, eind);
}

/** @param {string} regel @param {number} n */
function isHerijking(regel, n) {
  return (
    regel.startsWith(`Herijking fase ${String(n)}:`) &&
    /\b\d{4}-\d{2}-\d{2}\b/.test(regel) &&
    /\bleespad\b[^\n]*?\d+(?:[.,]\d+)?\s*KB\b/.test(regel) &&
    /\btrend\b/.test(regel)
  );
}

/**
 * Notices for every phase this PR closes without a new recalibration line.
 * @param {{ basisRoadmap: string | null, roadmap: string | null, basisArchief: string | null, archief: string | null }} teksten
 * @returns {{ key: string, message: string }[]}
 */
export function herijkingMeldingen({ basisRoadmap, roadmap, basisArchief, archief }) {
  const voor = openPerFase(basisRoadmap);
  const na = openPerFase(roadmap);
  return [...voor.keys()]
    .filter((n) => (na.get(n) ?? 0) === 0)
    .sort((a, b) => a - b)
    .filter((n) => {
      const eerder = new Set(onderFase(basisArchief, n).filter((regel) => isHerijking(regel, n)));
      return !onderFase(archief, n).some((regel) => isHerijking(regel, n) && !eerder.has(regel));
    })
    .map((n) => ({
      key: `roadmap:herijking:${String(n)}`,
      message: `deze PR sluit fase ${String(n)} (geen open item meer onder ## Nu of ## Volgende); zet onder ### Fase ${String(n)} in ${ARCHIEF} een nieuwe regel "Herijking fase ${String(n)}: <datum JJJJ-MM-DD>, leespad <n> KB, trend <uitslag>" (R-DOC-08, ADR 0070)`,
    }));
}
