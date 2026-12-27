// The entry of `pnpm kit:update <tag> --apply` that writes (spec kit-update-apply, "The commit"). The launcher of an older
// release starts it, so its arguments, exit codes and first words never change. Only `node:` modules and kit files.

// Not built yet: exit 2 is "no answer" in the contract between releases.
process.exitCode = 2;
