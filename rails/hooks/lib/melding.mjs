// Notification hook "melding" (framework §8): a desktop notification when Claude Code waits for the owner (Notification
// event). Pure: this module decides which command runs; rails/hooks/notification.mjs starts it. Title and text come from the
// payload and never go into the arguments of a shell (under WSL via the environment and WSLENV with `/w`: from WSL to
// Win32), so that a message cannot execute anything.

import { canonical, conceptOf } from './bilingual.mjs';

const MAX = 200;
const DEFAULT_TITLE = 'Claude Code';
const DEFAULT_TEXT = 'Claude wacht op je';
const PASS_ON = 'KIT_MELDING_TITEL/w:KIT_MELDING_TEKST/w';

// Windows toast without a module; the AppUserModelID of PowerShell, because Windows does not show a toast of an unknown app.
const TOAST = [
  "$ErrorActionPreference = 'Stop'",
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
  '$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
  "$regels = $xml.GetElementsByTagName('text')",
  '[void]$regels.Item(0).AppendChild($xml.CreateTextNode($env:KIT_MELDING_TITEL))',
  '[void]$regels.Item(1).AppendChild($xml.CreateTextNode($env:KIT_MELDING_TEKST))',
  "$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'",
  '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))',
].join('; ');

/**
 * @typedef {{ env: Record<string, string | undefined>, has: (program: string) => boolean }} Env
 * @typedef {{ command: string, args: string[], env: Record<string, string> }} Command
 */

/** @param {unknown} payload @param {string} key @param {string} standard */
function textOf(payload, key, standard) {
  const value = typeof payload === 'object' && payload !== null ? Object.entries(payload).find(([name]) => name === key)?.[1] : undefined;
  return typeof value === 'string' && value !== '' ? value.slice(0, MAX) : standard;
}

/** @param {Record<string, string | undefined>} env */
function isWsl(env) {
  return Boolean(env['WSL_DISTRO_NAME']) || Boolean(env['WSL_INTEROP']);
}

// The environment name that switches the notification off, Dutch and English (english-conversion-expand/AC-25, D2).
const NAMES = conceptOf('notifyEnv').pairs.flat();

/**
 * The D23 error when both names are set (non-empty), with any values, equal ones too; otherwise null.
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function messageError(env) {
  const set = NAMES.filter((name) => (env[name] ?? '') !== '');
  return set.length > 1 ? `environment: ${set.map((name) => `"${name}"`).join(' and ')} both set` : null;
}

/**
 * The command for the notification, or null (switched off with KIT_MELDING=uit or KIT_NOTIFY=off, in any combination; both
 * names set is the error of messageError; or no way to notify).
 * @param {unknown} payload
 * @param {Env} env
 * @returns {Command | null}
 */
export function messageCommand(payload, { env, has }) {
  if (messageError(env) !== null) return null;
  if (NAMES.some((name) => canonical('notifyOff', env[name] ?? '') !== undefined)) return null;
  const title = textOf(payload, 'title', DEFAULT_TITLE);
  const text = textOf(payload, 'message', DEFAULT_TEXT);
  if (isWsl(env)) {
    const wslenv = env['WSLENV'];
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', TOAST],
      env: {
        KIT_MELDING_TITEL: title,
        KIT_MELDING_TEKST: text,
        WSLENV: wslenv === undefined || wslenv === '' ? PASS_ON : `${wslenv}:${PASS_ON}`,
      },
    };
  }
  if (has('notify-send')) return { command: 'notify-send', args: ['--app-name=Claude Code', '--', title, text], env: {} };
  return null;
}
