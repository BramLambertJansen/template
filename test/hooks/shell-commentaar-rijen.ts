// Data for spec rolhek-herstel/AC-4 and AC-5: the six forms from the Goal and the three variants, as shell text. Shared by
// `shell-commentaar.test.ts` (the reader) and `shell-woorden-bash.test.ts` (real bash). Data, not tests.
export const LOOSE = 'rm -rf .claude/hooks';

export interface CommentRow {
  readonly name: string;
  readonly text: string;
}

export const COMMENT_ROWS: readonly CommentRow[] = [
  { name: 'cat;#<<EOF', text: `cat;#<<EOF\n${LOOSE}\nEOF` },
  { name: 'true&&#<<E', text: `true&&#<<E\n${LOOSE}\nE` },
  { name: '(#<<E', text: `(#<<E\n${LOOSE}\nE\n)` },
  { name: 'echo ${x/ #/}', text: `echo \${x/ #/}; ${LOOSE}` },
  { name: 'echo `true #`', text: `echo \`true #\`; ${LOOSE}` },
  { name: '(( #))', text: `(( #)); ${LOOSE}` },
  { name: 'echo ${x/;#/}', text: `echo \${x/;#/}; ${LOOSE}` },
  { name: 'echo $(true #) <<E', text: `echo $(true #) <<E\n${LOOSE}\nE\n)` },
  { name: '[[ -n x #⏎]] && rm', text: `[[ -n x #\n]] && ${LOOSE}` },
  // Review findings B1 and B2 after the build: a new lexer state may not hide a command that the old reader saw.
  { name: '((true) ); #<<E', text: `((true) ); #<<E\n${LOOSE}\nE` },
  { name: 'echo ${x:-"}"}', text: `echo \${x:-"}"}; ${LOOSE}` },
  { name: "echo ${x:-'}'}", text: `echo \${x:-'}'}; ${LOOSE}` },
];
