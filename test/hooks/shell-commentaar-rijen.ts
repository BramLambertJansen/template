// Data for spec rolhek-herstel/AC-4 and AC-5: the six forms from the Goal and the three variants, as shell text. Shared by
// `shell-commentaar.test.ts` (the reader) and `shell-woorden-bash.test.ts` (real bash). Data, not tests.
export const LOS = 'rm -rf .claude/hooks';

export interface CommentaarRij {
  readonly naam: string;
  readonly tekst: string;
}

export const COMMENTAAR_RIJEN: readonly CommentaarRij[] = [
  { naam: 'cat;#<<EOF', tekst: `cat;#<<EOF\n${LOS}\nEOF` },
  { naam: 'true&&#<<E', tekst: `true&&#<<E\n${LOS}\nE` },
  { naam: '(#<<E', tekst: `(#<<E\n${LOS}\nE\n)` },
  { naam: 'echo ${x/ #/}', tekst: `echo \${x/ #/}; ${LOS}` },
  { naam: 'echo `true #`', tekst: `echo \`true #\`; ${LOS}` },
  { naam: '(( #))', tekst: `(( #)); ${LOS}` },
  { naam: 'echo ${x/;#/}', tekst: `echo \${x/;#/}; ${LOS}` },
  { naam: 'echo $(true #) <<E', tekst: `echo $(true #) <<E\n${LOS}\nE\n)` },
  { naam: '[[ -n x #⏎]] && rm', tekst: `[[ -n x #\n]] && ${LOS}` },
  // Review findings B1 and B2 after the build: a new lexer state may not hide a command that the old reader saw.
  { naam: '((true) ); #<<E', tekst: `((true) ); #<<E\n${LOS}\nE` },
  { naam: 'echo ${x:-"}"}', tekst: `echo \${x:-"}"}; ${LOS}` },
  { naam: "echo ${x:-'}'}", tekst: `echo \${x:-'}'}; ${LOS}` },
];
