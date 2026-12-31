/**
 * Letters failing to leave, as the console says it (#3045): on the mail card and among the server's problems, since
 * when and why, and gone once a letter goes again.
 */
import { describe, expect, test } from 'bun:test';
import type { ServerMailStatus, ServerSettingsAnswer } from '@purlay/types';
import {
  adminJson,
  ADMIN_SETTINGS,
  renderAdministration,
  type AdministrationCall,
} from '../../testing/administration';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';

installDom();

const WITH_RELAY: ServerSettingsAnswer = {
  ...ADMIN_SETTINGS,
  settings: {
    ...ADMIN_SETTINGS.settings,
    smtp: {
      address: { set: true, host: 'mail.test:587' },
      from: 'a@mail.test',
      allowPlaintext: false,
    },
  },
  channels: { ...ADMIN_SETTINGS.channels, email: true },
};
const FAILING: ServerMailStatus = {
  lastTest: null,
  failing: { since: '2026-11-06T21:42:00.000Z', reason: 'auth-failed' },
};
const mail =
  (status: () => ServerMailStatus) =>
  (call: AdministrationCall): Response | undefined =>
    call.path === '/api/server/mail-test' && call.method === 'GET'
      ? adminJson(status())
      : undefined;

const BADGE = 'Emails are not being sent';
const SINCE = /^First email that could not be sent: .+\. None has gone since\./;
const WHY = /The mail server accepted the connection and refused the login\./;

describe('letters failing to leave', () => {
  test('the mail card says since when and why, and stops once a test letter goes', async () => {
    let status = FAILING;
    const view = await renderAdministration(
      'email',
      (call) => {
        if (call.path === '/api/server/mail-test' && call.method === 'POST') {
          status = { lastTest: null, failing: null };
          return adminJson({
            testedAt: '2026-11-07T08:00:00.000Z',
            accepted: true,
            host: 'mail.test:587',
            reason: null,
          });
        }
        return mail(() => status)(call);
      },
      { settings: WITH_RELAY },
    );
    expect(await view.findByText(BADGE)).toBeDefined();
    expect(view.getByText(SINCE)).toBeDefined();
    expect(view.getByText(WHY)).toBeDefined();
    expect(view.queryByText('Connected')).toBeNull();
    await person().click(view.getByRole('button', { name: 'Send test email' }));
    expect(await view.findByText('Connected')).toBeDefined();
    expect(view.queryByText(BADGE)).toBeNull();
    view.unmount();
  });

  test('while letters go, the card says connected and nothing more', async () => {
    const view = await renderAdministration(
      'email',
      mail(() => ({ lastTest: null, failing: null })),
      { settings: WITH_RELAY },
    );
    expect(await view.findByText('Connected')).toBeDefined();
    expect(view.queryByText(BADGE)).toBeNull();
    view.unmount();
  });

  test('the overview counts it among the server’s problems and leads to the mail settings', async () => {
    const view = await renderAdministration(
      'overview',
      mail(() => FAILING),
    );
    expect(await view.findByRole('heading', { name: BADGE })).toBeDefined();
    expect(view.getByText(/^First email that could not be sent: /)).toBeDefined();
    expect(view.getByText(WHY)).toBeDefined();
    expect(view.getByRole('link', { name: 'View email settings' })).toBeDefined();
    view.unmount();
  });
});
