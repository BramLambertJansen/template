// The update code of `pnpm kit:update` that shows (spec kit-update): it reads the app and both releases, computes the plan
// and prints it. The launcher of an older release starts it, so its arguments, exit codes and first words never change.
// Only `node:` modules and kit files. It writes nothing but its text.
import { answer, calledWith, planOf, planShown } from './kit-plan-read.mjs';

// No `import.meta.main`: the Node of the app can be older than this release. Nothing imports this file.
answer(() => {
  const call = calledWith([]);
  if (call.words.length > 0) throw new Error('showing the plan takes no words');
  return planShown(call, planOf(call).plan);
});
