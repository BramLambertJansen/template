// Output of the role gate (spec rolhek-dicht AC-4): with `onFailure: "block"` invalid output is a failure too, so only
// exit 0 or 2, and stdout empty or one JSON object with the PreToolUse fields from the Claude Code docs.

/**
 * @param {{ deny: string[], ask: string[], context: string[], allow?: boolean, updatedInput?: Record<string, unknown> }} decision
 * @returns {{ exitCode: 0 | 2, stdout: string, stderr: string }}
 */
export function output(decision) {
  if (decision.deny.length > 0) return { exitCode: 2, stdout: '', stderr: `role gate: ${decision.deny.join('\nrole gate: ')}\n` };
  const output = {
    hookEventName: 'PreToolUse',
    ...(decision.ask.length > 0
      ? { permissionDecision: 'ask', permissionDecisionReason: decision.ask.join('; ') }
      : decision.allow === true
        ? { permissionDecision: 'allow', ...(decision.updatedInput ? { updatedInput: decision.updatedInput } : {}) }
        : {}),
    ...(decision.context.length > 0 ? { additionalContext: decision.context.join('\n') } : {}),
  };
  return { exitCode: 0, stdout: Object.keys(output).length > 1 ? JSON.stringify({ hookSpecificOutput: output }) : '', stderr: '' };
}
