// A lesson in the form of spec app-lessons, for the tests of the command and of the linter.
export type Section = readonly [heading: string, value: string];

export const TITLE = 'Lesson: a check stops on a clean tree';

/** A full lesson. Its own text holds none of the words app, source, lesson, template or ratio (app-lessons/AC-25). */
export const SECTIONS: readonly Section[] = [
  ['Kind', 'Missed error'],
  ['Source', '- signal: check+kit; the check; it stopped twice on a clean tree'],
  ['Cost', 'not measured'],
  ['Generic reproduction', '1. Start from a fresh starter.\n2. Run the check.\n3. It stops without a reason.'],
  ['Proposed place', 'Check'],
  ['Template SHA of the app', 'unknown'],
];

export const bodyOf = (sections: readonly Section[]): string =>
  sections.map(([heading, value]) => `### ${heading}\n\n${value}\n`).join('\n');

export const BODY = bodyOf(SECTIONS);

/** `sections` with another value under `heading`. */
export const withValue = (heading: string, value: string, sections: readonly Section[] = SECTIONS): Section[] =>
  sections.map(([name, old]) => [name, name === heading ? value : old]);

export const RATIONALE = 'Metrics: unknown, not counted\nTakeover: the type covers it\nFallback: bring the check back';

/** A lesson with the place `Remove or simplify`, its rationale and an earlier one. */
export const removal = (rationale: string = RATIONALE): Section[] => {
  const sections = withValue('Proposed place', 'Remove or simplify');
  sections.splice(5, 0, ['Rationale', rationale]);
  return [...sections, ['Earlier', 'earlier: #12']];
};
