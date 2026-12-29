// Short description of the device from the user agent, without a dependency (spec eigen-account): "Firefox, Windows",
// or null when not both are recognised. No word of a language: the web has its own text for null.
// Only fixed names from these lists come into the output, never text from the user agent itself.
// A user agent of a browser is shorter; longer is nonsense or an attack on the regular expressions.
const MAX_USER_AGENT_LENGTH = 512;

// Order matters: Edge and Opera also contain "Chrome" and "Safari"; Chrome also contains "Safari".
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

// Order matters: Android also contains "Linux"; iPhone and iPad also contain "Mac OS X".
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/\bWindows\b/, 'Windows'],
  [/\bAndroid\b/, 'Android'],
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b|\bX11\b/, 'Linux'],
];

function firstMatch(table: readonly (readonly [RegExp, string])[], text: string): string | null {
  for (const [pattern, name] of table) {
    if (pattern.test(text)) return name;
  }
  return null;
}

export function describeDevice(userAgent: string | null | undefined): string | null {
  if (userAgent === null || userAgent === undefined) return null;
  const text = userAgent.slice(0, MAX_USER_AGENT_LENGTH);
  const browser = firstMatch(BROWSERS, text);
  const system = firstMatch(SYSTEMS, text);
  if (browser === null || system === null) return null;
  return `${browser}, ${system}`;
}
