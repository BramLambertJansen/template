// Part test of part G (the other `src/core/api` directories: `dev`, `integrations`, `jobs`, `mail`, `obs`, `outbound`,
// `privacy`, `storage`) of the English conversion of strings and test names (spec english-conversion-strings, AC-13,
// D5, D9, D10, Check rule 7). The fixture `strings/g.json` fixes the file list at the part's base; the shared helper
// test/scripts/helpers/english-part.ts registers the checks a to g of rule 7 over it. The mail texts of
// `src/core/api/mail` are UI text (D9) and stay as kept `ui-text` entries.
import { registerStringsPart } from './helpers/english-part.ts';

registerStringsPart({
  letter: 'g',
  ac: 'english-conversion-strings/AC-13',
  kinds: ['string', 'testName'],
  templateGate: true,
});
