// The only way out of the type system (framework §4: type assertions are forbidden). The reason is mandatory and shows up in
// code review; CI counts the number of calls (roadmap part 4). Use a zod schema or a type guard first.
export function unsafeCast<T>(value: unknown, reason: string): T;
export function unsafeCast(value: unknown, reason: string): unknown {
  if (reason.trim().length < 10) throw new Error('unsafeCast: give a reason of at least 10 characters');
  return value;
}
