// The only way out of the type system (framework §4: type assertions are forbidden). The reason is mandatory and shows up in
// code review; CI counts the number of calls (roadmap part 4). Use a zod schema or a type guard first.
export function unsafeCast<T>(value: unknown, reason: string): T;
export function unsafeCast(value: unknown, reason: string): unknown {
  if (reason.trim().length < 10) throw new Error('unsafeCast: geef een reden van minstens 10 tekens');
  return value;
}
