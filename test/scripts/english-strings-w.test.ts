// Part test of part W (`db/tests`, the pgTAP files: their `.sql` string units, mostly assert descriptions and test data)
// of the English conversion of strings (spec english-conversion-strings, AC-29, D5, D10, Check rule 7). The fixture
// test/scripts/fixtures/english-conversion/strings/w.json fixes the file list at the part's base; the shared helper
// test/scripts/helpers/english-part.ts registers checks a to g. Template gate: an app is created from the GitHub
// template with a fresh history, so the base commit exists only in the template.
import { registerStringsPart } from './helpers/english-part.ts';

registerStringsPart({
  letter: 'w',
  ac: 'english-conversion-strings/AC-29',
  kinds: ['string', 'testName'],
  templateGate: true,
});
