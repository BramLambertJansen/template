import { describe, expect, test } from 'vitest';
import { describeDevice } from './user-agent.ts';

// Spec eigen-account: short description of the device from the user agent ("Firefox, Windows", or
// null when unknown), without a dependency.
const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const EDGE_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0';
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0';
const CHROME_LINUX =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

describe('describeDevice', () => {
  test.each([
    ['Firefox on Windows', FIREFOX_WINDOWS, 'Firefox, Windows'],
    ['Chrome on Windows', CHROME_WINDOWS, 'Chrome, Windows'],
    ['Edge (also contains "Chrome" and "Safari") on Windows', EDGE_WINDOWS, 'Edge, Windows'],
    ['Safari on macOS (does not contain "Chrome")', SAFARI_MAC, 'Safari, macOS'],
    ['Chrome on macOS (also contains "Safari")', CHROME_MAC, 'Chrome, macOS'],
    ['Firefox on Linux', FIREFOX_LINUX, 'Firefox, Linux'],
    ['Chrome on Linux', CHROME_LINUX, 'Chrome, Linux'],
    ['Safari on iOS (iPhone)', SAFARI_IPHONE, 'Safari, iOS'],
    ['Chrome on Android (also contains "Linux")', CHROME_ANDROID, 'Chrome, Android'],
  ])('eigen-account/AC-41: %s', (_, userAgent, expected) => {
    expect(describeDevice(userAgent)).toBe(expected);
  });

  test.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', ''],
    ['only spaces', '   '],
    ['a script (curl)', 'curl/8.4.0'],
    ['nonsense', 'xyz'],
    ['only a known browser', 'Mozilla/5.0 Firefox/128.0'],
    ['only a known system', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'],
  ])('eigen-account/AC-42: %s gives null', (_, userAgent) => {
    expect(describeDevice(userAgent)).toBeNull();
  });

  test('eigen-account/AC-43: markup and other text around a known browser and system gives only the two fixed names', () => {
    const userAgent = '<script>alert(1)</script> Evil Firefox/128.0"><img src=x> (Windows NT <b>10.0</b>) more text';

    expect(describeDevice(userAgent)).toBe('Firefox, Windows');
  });

  test('eigen-account/AC-49: a browser and system only after the first 512 characters give null', () => {
    const tail = 'Firefox/1 Windows';
    // Exactly 512 characters in total: the names are still read.
    const within = `${'a'.repeat(512 - tail.length - 1)} ${tail}`;
    // One character more: the last letter of the system falls away.
    const oneBeyond = `a${within}`;
    const beyond = `${'a'.repeat(512)} ${tail}`;

    expect(within).toHaveLength(512);
    expect(describeDevice(within)).toBe('Firefox, Windows');
    expect(describeDevice(oneBeyond)).toBeNull();
    expect(describeDevice(beyond)).toBeNull();
  });

  test('eigen-account/AC-49: a very long and hostile user agent gives null without crashing', () => {
    const hostile = `${'(((<script>'.repeat(5000)} Firefox/1 Windows`;

    expect(describeDevice(hostile)).toBeNull();
  });
});
