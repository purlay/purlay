/**
 * The workspace's day on a Projects screen (D-375, amended 2026-12-04): a moment is put on the day it was in the workspace's
 * zone, by the function the server records with, so a line, a finish and its days late read the same here, in the API and in
 * the exports. The zone is the one the server resolved and sent with the session's workspace, never the viewer's own.
 */
import { describe, expect, test } from 'bun:test';
import { dayInZone, type MeResponse } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { useWorkspaceDays } from './workspace-days';

installDom();

// 21:30 UTC on Sep 9 is 00:30 on Sep 10 in Istanbul; the test's own zone is UTC (`renderApp`).
const NEAR_MIDNIGHT = '2026-09-09T21:30:00.000Z';

const Probe = (): React.JSX.Element => {
  const days = useWorkspaceDays();
  return (
    <p>
      {days.zone} {days.dayOf(NEAR_MIDNIGHT)} {days.format.inputValue(NEAR_MIDNIGHT)}
    </p>
  );
};

const drawn = async (
  zones: { readonly timeZone?: string | null; readonly effectiveTimeZone?: string } | undefined,
): Promise<string> => {
  const session = aSession();
  const me: MeResponse = {
    ...session,
    memberships: session.memberships.map((membership) =>
      zones === undefined ? membership : { ...membership, ...zones },
    ),
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Probe />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi({ me: () => Promise.resolve(me) }) },
  );
  return (await view.findByText(/\d{4}-\d{2}-\d{2}/)).textContent;
};

describe('the workspace’s day', () => {
  test('is the zone the server resolved for the workspace: a moment just after its midnight is on the next day, at its own clock', async () => {
    expect(await drawn({ timeZone: 'Europe/Istanbul', effectiveTimeZone: 'Europe/Istanbul' })).toBe(
      'Europe/Istanbul 2026-09-10 2026-09-10T00:30',
    );
  });

  test('is the server’s day for the same moment and zone', () => {
    expect(dayInZone('Europe/Istanbul', NEAR_MIDNIGHT)).toBe('2026-09-10');
  });

  test('reads only the server’s zone, never works one out from the setting or the viewer (r5 O1)', async () => {
    // The server says Tokyo; nothing here second-guesses it.
    expect(await drawn({ timeZone: null, effectiveTimeZone: 'Asia/Tokyo' })).toBe(
      'Asia/Tokyo 2026-09-10 2026-09-10T06:30',
    );
  });

  test('is UTC when the server says nothing of it', async () => {
    expect(await drawn(undefined)).toBe('UTC 2026-09-09 2026-09-09T21:30');
  });

  test('passes over a zone this browser does not know, to UTC', async () => {
    expect(await drawn({ timeZone: 'Mars/Base', effectiveTimeZone: 'Mars/Base' })).toBe(
      'UTC 2026-09-09 2026-09-09T21:30',
    );
  });
});
