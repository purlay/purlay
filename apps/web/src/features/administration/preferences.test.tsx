import { describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { en } from '../../i18n/catalogue/en';
import { ALLOWED_EMAIL_DOMAINS_MAX } from '@purlay/types';
import {
  ADMIN_PREFERENCES,
  adminError,
  adminJson,
  renderAdministration,
} from '../../testing/administration';
installDom();

describe('server identity and admission forms', () => {
  test('identity saves only identity fields, keeps confirmed values, and reports a refused change', async () => {
    let saves = 0;
    const view = await renderAdministration('overview', (call) => {
      if (call.method === 'POST' && call.path === '/api/server/preferences') {
        saves++;
        expect(call.body).toEqual({
          displayName: 'Research server',
          supportUrl: 'mailto:help@example.test',
        });
        return saves === 1 ? new Response(null, { status: 204 }) : adminError();
      }
      return undefined;
    });
    const card = within(await view.findByRole('region', { name: 'Server identity' }));
    const name = card.getByLabelText('Server display name');
    const support = card.getByLabelText('Support address');
    await person().clear(name);
    await person().type(name, '  Research server  ');
    await person().type(support, 'mailto:help@example.test');
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText('Change saved')).toBeDefined();
    expect((name as HTMLInputElement).value).toBe('Research server');
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByRole('alert')).toBeDefined();
    view.unmount();
  });
  test('the button stands in the card’s foot, as the other cards’ save does, and still sends its form', async () => {
    const view = await renderAdministration('overview');
    const card = within(await view.findByRole('region', { name: 'Server identity' }));
    const save = card.getByRole<HTMLButtonElement>('button', { name: 'Save settings' });
    expect(save.closest('footer')).not.toBeNull();
    expect(save.form).toBe(card.getByLabelText('Server display name').closest('form'));
    view.unmount();
  });
  test('a name is required, domain lists are validated, and approval can be turned on and back off', async () => {
    const view = await renderAdministration('overview');
    const identity = within(await view.findByRole('region', { name: 'Server identity' }));
    await person().clear(identity.getByLabelText('Server display name'));
    await person().keyboard('{Backspace}');
    await person().click(identity.getByRole('button', { name: 'Save settings' }));
    expect(await identity.findByRole('alert')).toBeDefined();
    expect(view.calls.some((call) => call.method === 'POST')).toBe(false);
    view.unmount();
    const security = await renderAdministration('security');
    const card = within(await security.findByRole('region', { name: 'New account admission' }));
    await person().type(card.getByLabelText('Allowed email domains'), '*.example.test');
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByRole('alert')).toBeDefined();
    await person().clear(card.getByLabelText('Allowed email domains'));
    await person().type(card.getByLabelText('Allowed email domains'), 'EXAMPLE.TEST, example.test');
    await person().click(card.getByRole('checkbox'));
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText('Change saved')).toBeDefined();
    expect(security.calls.find((call) => call.method === 'POST')?.body).toEqual({
      allowedEmailDomains: ['example.test'],
      requireAccountApproval: true,
    });
    await person().click(card.getByRole('checkbox'));
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText('Change saved')).toBeDefined();
    expect(security.calls.filter((call) => call.method === 'POST').at(-1)?.body).toEqual({
      allowedEmailDomains: ['example.test'],
      requireAccountApproval: false,
    });
    security.unmount();
  });
  test('an address the server refuses is said at its own field, which has the focus, until it is changed', async () => {
    const view = await renderAdministration('overview', (call) =>
      call.method === 'POST' && call.path === '/api/server/preferences'
        ? adminJson(
            {
              error: {
                code: 'VALIDATION_FAILED',
                message: 'Check the server identity.',
                details: { fields: { supportUrl: 'Use an HTTPS address.', termsUrl: 'Use one.' } },
              },
            },
            400,
          )
        : undefined,
    );
    const card = within(await view.findByRole('region', { name: 'Server identity' }));
    const support = card.getByLabelText('Support address');
    await person().type(support, 'http://x');
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText(en['admin.identity.supportWrong'])).toBeDefined();
    expect(card.getByText(en['admin.identity.legalWrong'])).toBeDefined();
    expect(card.getAllByRole('alert')).toHaveLength(2);
    expect(support.getAttribute('aria-invalid')).toBe('true');
    expect(card.getByLabelText('Privacy policy address').getAttribute('aria-invalid')).toBeNull();
    expectFocusOn(support);
    await expectNoAxeViolations(view.container);
    // Emptied, not left typed: a form that was begun is there again when it is opened next.
    await person().clear(support);
    expect(card.queryByRole('alert')).toBeNull();
    view.unmount();
  });
  test('the entries of the domain list that are not taken are named, and nothing is sent', async () => {
    const view = await renderAdministration('security');
    const card = within(await view.findByRole('region', { name: 'New account admission' }));
    const domains = card.getByLabelText('Allowed email domains');
    const save = card.getByRole('button', { name: 'Save settings' });
    await person().type(domains, 'example.test, *.example.test');
    await person().click(save);
    expect((await card.findByRole('alert')).textContent).toStartWith('Not taken: *.example.test. ');
    expectFocusOn(domains);
    fireEvent.change(domains, {
      target: {
        value: Array.from(
          { length: ALLOWED_EMAIL_DOMAINS_MAX + 1 },
          (_, n) => `d${String(n)}.test`,
        ).join(),
      },
    });
    await person().click(save);
    expect((await card.findByRole('alert')).textContent).toBe('At most 50 domains.');
    expect(view.calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.change(domains, { target: { value: 'ışık.com.tr' } });
    await person().click(save);
    expect(await card.findByText('Change saved')).toBeDefined();
    expect(view.calls.find((call) => call.method === 'POST')?.body).toEqual({
      allowedEmailDomains: ['xn--k-ekaa7p.com.tr'],
      requireAccountApproval: false,
    });
    view.unmount();
  });
  test('a saved list of domains has the settings read again: it decides whether people can be added by a link', async () => {
    const view = await renderAdministration('security');
    const card = within(await view.findByRole('region', { name: 'New account admission' }));
    const reads = (): number =>
      view.calls.filter((call) => call.method === 'GET' && call.path === '/api/server/settings')
        .length;
    const before = reads();
    await person().type(card.getByLabelText('Allowed email domains'), 'example.test');
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText('Change saved')).toBeDefined();
    expect(reads()).toBe(before + 1);
    view.unmount();
  });
  test('saves and clears the server legal addresses in the identity card', async () => {
    const privacyUrl = 'https://operator.example.test/privacy';
    const termsUrl = 'https://operator.example.test/terms';
    const view = await renderAdministration('overview', (call) =>
      call.path === '/api/server/preferences' && call.method === 'GET'
        ? adminJson({ ...ADMIN_PREFERENCES, privacyUrl, termsUrl: null })
        : undefined,
    );
    const card = within(await view.findByRole('region', { name: 'Server identity' }));
    const privacy = card.getByRole('textbox', { name: 'Privacy policy address' });
    const terms = card.getByRole('textbox', { name: 'Terms of service address' });
    expect((privacy as HTMLInputElement).value).toBe(privacyUrl);
    expect((terms as HTMLInputElement).value).toBe('');
    await person().clear(privacy);
    await person().keyboard('{Backspace}');
    await person().type(terms, ` ${termsUrl} `);
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText('Change saved')).toBeDefined();
    expect(view.calls.find((call) => call.method === 'POST')?.body).toEqual({
      displayName: 'Purlay',
      supportUrl: null,
      privacyUrl: null,
      termsUrl,
    });
    expect((privacy as HTMLInputElement).value).toBe('');
    expect((terms as HTMLInputElement).value).toBe(termsUrl);
    view.unmount();
  });
  test('clearing support removes it without altering joining rules', async () => {
    const view = await renderAdministration('overview', (call) =>
      call.path === '/api/server/preferences' && call.method === 'GET'
        ? adminJson({ ...ADMIN_PREFERENCES, supportUrl: 'https://support.example.test' })
        : undefined,
    );
    const card = within(await view.findByRole('region', { name: 'Server identity' }));
    await person().clear(card.getByLabelText('Support address'));
    await person().keyboard('{Backspace}');
    await person().click(card.getByRole('button', { name: 'Save settings' }));
    expect(await card.findByText('Change saved')).toBeDefined();
    expect(view.calls.find((call) => call.method === 'POST')?.body).toEqual({
      displayName: 'Purlay',
      supportUrl: null,
    });
    view.unmount();
  });
});
