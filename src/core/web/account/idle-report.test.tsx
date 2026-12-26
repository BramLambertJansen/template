import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { accountTexts } from '../copy/account.ts';
import {
  advance,
  advanceUntil,
  createServer,
  emit,
  GET_ME,
  held,
  IDLE,
  json,
  ME,
  press,
  renderIdle,
  SIGN_OUT,
  setupIdleHarness,
} from './testing.tsx';

setupIdleHarness();

// R at 1800 s is 150 s: within this many seconds after an input a report has been due.
const WITHIN = 320;

// Some time in, then input: from here on a report is due until one succeeds that was sent at or after A + R.
async function startWithInput() {
  const server = createServer();
  const rendered = await renderIdle();
  await advance(600);
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Veld' }), { key: 'a' });
  server.clear();
  return { server, ...rendered };
}

describe('the activity report', () => {
  test('idle-sign-out/AC-42: a due report sends its own GET /api/me although /me was fetched 1 s earlier', async () => {
    const { server, client } = await startWithInput();
    let reports = 0;

    for (let second = 0; second < WITHIN && reports === 0; second += 1) {
      await client.refetchQueries({ queryKey: ['me'] });
      const fetched = server.count(GET_ME);
      await advance(1);
      reports = server.count(GET_ME) - fetched;
    }

    expect(reports).toBe(1);
  });

  test('idle-sign-out/AC-43: "Ingelogd blijven" sends its own GET /api/me although /me was fetched 1 s earlier', async () => {
    const server = createServer();
    const { client } = await renderIdle();
    await advance(IDLE - 115);
    await client.refetchQueries({ queryKey: ['me'] });
    await advance(1);
    server.clear();

    await press(accountTexts.idleSignOut.stay);

    expect(server.calls()).toStrictEqual([GET_ME]);
  });

  test('idle-sign-out/AC-44: a due report does not wait for a running meQuery fetch', async () => {
    const { server, client } = await startWithInput();
    const running = held();
    server.on(GET_ME, running.reply);
    void client.refetchQueries({ queryKey: ['me'] });
    await advance(0);
    expect(server.count(GET_ME)).toBe(1);

    await advanceUntil(() => server.count(GET_ME) > 1, WITHIN);

    expect(server.count(GET_ME)).toBeGreaterThan(1);
    expect(client.isFetching({ queryKey: ['me'] })).toBe(1);
  });

  test('idle-sign-out/AC-45: a report while offline does not count; at online one goes out at once', async () => {
    const { server, client } = await startWithInput();
    const inputAt = Date.now();
    // The first report after the input gets through, before A + R; the one that fails is the next, at or after A + R.
    await advanceUntil(() => server.count(GET_ME) > 0, 10);
    expect(server.count(GET_ME)).toBe(1);
    server.clear();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    server.on(GET_ME, () => Promise.reject(new TypeError('Failed to fetch')));
    await emit(window, new Event('offline'));
    await advanceUntil(() => server.count(GET_ME) > 0, WITHIN);
    expect(server.count(GET_ME)).toBe(1);
    // R at 1800 s.
    expect((server.lastAt(GET_ME) ?? 0) - inputAt).toBeGreaterThanOrEqual(150_000);
    await advance(10);

    onLine.mockReturnValue(true);
    server.on(GET_ME, () => json(200, ME));
    server.clear();
    // Fresh data, so the query library itself has nothing to refetch on reconnect.
    client.setQueryData(['me'], ME);
    await emit(window, new Event('online'));

    expect(server.calls()).toStrictEqual([GET_ME]);
  });

  test('idle-sign-out/AC-68: after a 500 on the report of "Ingelogd blijven" the next goes out within 10 s, then none until R', async () => {
    const server = createServer();
    await renderIdle();
    await advance(IDLE - 115);
    server.clear();
    server.on(GET_ME, () => json(500, { code: 'INTERNAL_ERROR', requestId: 'r1' }));

    await press(accountTexts.idleSignOut.stay);
    expect(server.calls()).toStrictEqual([GET_ME]);
    const firstAt = server.lastAt(GET_ME) ?? 0;
    server.on(GET_ME, () => json(200, ME));
    await advanceUntil(() => server.count(GET_ME) > 1, 10);

    expect(server.count(GET_ME)).toBe(2);
    const secondAt = server.lastAt(GET_ME) ?? 0;
    expect(secondAt - firstAt).toBeLessThanOrEqual(10_000);
    // R at 1800 s is 150 s.
    await advance(149 - (Date.now() - secondAt) / 1000);
    expect(server.count(GET_ME)).toBe(2);
    // Control: the report that is still due (sent before A + R) does come once R has passed.
    await advance(10);
    expect(server.count(GET_ME)).toBe(3);
  });

  // A report is waiting and the user signs out from the menu; from then on the server refuses /me, so a fetch of the
  // screen itself cannot put me back either.
  async function signOutWithReportWaiting() {
    const rendered = await startWithInput();
    const { server } = rendered;
    const report = held();
    server.on(GET_ME, report.reply);
    await advanceUntil(() => server.count(GET_ME) > 0, WITHIN);
    expect(server.count(GET_ME)).toBe(1);
    server.on(GET_ME, () => json(401, { code: 'UNAUTHENTICATED', requestId: 'r1' }));
    await press('menu-uitloggen');
    expect(server.count(SIGN_OUT)).toBe(1);
    return { report, ...rendered };
  }

  test('idle-sign-out/AC-57: a late answer to a report does not put me back while the screens are still there', async () => {
    const { report, client } = await signOutWithReportWaiting();
    expect(screen.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeDefined();
    expect(client.getQueryData(['me'])).toBeUndefined();

    report.answer(200, ME);
    await advance(10);

    expect(client.getQueryData(['me'])).toBeUndefined();
  });

  test('idle-sign-out/AC-57: a late answer to a report does not put me back after the screens are gone', async () => {
    const { report, client, leaveScreens } = await signOutWithReportWaiting();
    leaveScreens();
    await advance(0);

    report.answer(200, ME);
    await advance(10);

    expect(client.getQueryData(['me'])).toBeUndefined();
  });

  // The other half of "only while the clock that sent the report is still mounted" (spec, "The report").
  test('idle-sign-out/AC-57: after the screens are gone a late answer does not replace who signed in since', async () => {
    const { report, client, leaveScreens } = await signOutWithReportWaiting();
    leaveScreens();
    await advance(0);
    const other = { ...ME, id: 'b2', name: 'Cas', email: 'cas@example.test' };
    client.setQueryData(['me'], other);

    report.answer(200, ME);
    await advance(10);

    expect(client.getQueryData(['me'])).toStrictEqual(other);
  });
});
