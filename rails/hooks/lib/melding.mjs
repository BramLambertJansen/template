// Notification hook "melding" (framework §8): a desktop notification when Claude Code waits for the owner (Notification
// event). Pure: this module decides which command runs; rails/hooks/melding.mjs starts it. Title and text come from the
// payload and never go into the arguments of a shell (under WSL via the environment and WSLENV with `/w`: from WSL to
// Win32), so that a message cannot execute anything.

import { canonical, conceptOf } from './bilingual.mjs';

const MAX = 200;
const STANDAARD_TITEL = 'Claude Code';
const STANDAARD_TEKST = 'Claude wacht op je';
const DOORGEVEN = 'KIT_MELDING_TITEL/w:KIT_MELDING_TEKST/w';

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
 * @typedef {{ env: Record<string, string | undefined>, heeft: (programma: string) => boolean }} Omgeving
 * @typedef {{ command: string, args: string[], env: Record<string, string> }} Opdracht
 */

/** @param {unknown} payload @param {string} sleutel @param {string} standaard */
function tekstVan(payload, sleutel, standaard) {
  const waarde = typeof payload === 'object' && payload !== null ? Object.entries(payload).find(([naam]) => naam === sleutel)?.[1] : undefined;
  return typeof waarde === 'string' && waarde !== '' ? waarde.slice(0, MAX) : standaard;
}

/** @param {Record<string, string | undefined>} env */
function isWsl(env) {
  return Boolean(env['WSL_DISTRO_NAME']) || Boolean(env['WSL_INTEROP']);
}

// The environment name that switches the notification off, Dutch and English (english-conversion-expand/AC-25, D2).
const NAMEN = conceptOf('notifyEnv').pairs.flat();

/**
 * The D23 error when both names are set (non-empty), with any values, equal ones too; otherwise null.
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function meldingFout(env) {
  const gezet = NAMEN.filter((naam) => (env[naam] ?? '') !== '');
  return gezet.length > 1 ? `environment: ${gezet.map((naam) => `"${naam}"`).join(' and ')} both set` : null;
}

/**
 * The command for the notification, or null (switched off with KIT_MELDING=uit or KIT_NOTIFY=off, in any combination; both
 * names set is the error of meldingFout; or no way to notify).
 * @param {unknown} payload
 * @param {Omgeving} omgeving
 * @returns {Opdracht | null}
 */
export function meldingOpdracht(payload, { env, heeft }) {
  if (meldingFout(env) !== null) return null;
  if (NAMEN.some((naam) => canonical('notifyOff', env[naam] ?? '') !== undefined)) return null;
  const titel = tekstVan(payload, 'title', STANDAARD_TITEL);
  const tekst = tekstVan(payload, 'message', STANDAARD_TEKST);
  if (isWsl(env)) {
    const wslenv = env['WSLENV'];
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', TOAST],
      env: {
        KIT_MELDING_TITEL: titel,
        KIT_MELDING_TEKST: tekst,
        WSLENV: wslenv === undefined || wslenv === '' ? DOORGEVEN : `${wslenv}:${DOORGEVEN}`,
      },
    };
  }
  if (heeft('notify-send')) return { command: 'notify-send', args: ['--app-name=Claude Code', '--', titel, tekst], env: {} };
  return null;
}
