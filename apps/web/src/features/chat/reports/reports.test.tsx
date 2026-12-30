/**
 * Reporting, as a person meets it (D-479): from the menu of a message and from a profile, with a reason asked for and the
 * words kept when the server refuses; and the list of whoever decides, in Settings and in the server's administration.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { personLeft } from '../../../lib/page-person';
import { waitFor, within } from '@testing-library/react';
import type { ContentReport, Message, ReportOutcome, ReportPage } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { ApiError } from '../../../data/errors';
import type { Api } from '../../../data/api';
import { expectNoAxeViolations } from '../../../testing/axe';
import { mountChannel, page, settle, type ChannelView } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import {
  ALICE,
  BOB,
  IDS,
  ME,
  WHEN,
  aChannel,
  aMessage,
  aSession,
  aSignedInApi,
  someChannels,
} from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { pressOnBar } from '../../../testing/row-bar';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';
import { createServerClient } from '../../settings/server-client';
import { ServerClientProvider } from '../../settings/server-context';

installDom();
// What a form keeps for its person (D-520) is no other test's.
afterEach(personLeft);

const receipt = { id: IDS.api, createdAt: WHEN };
const theirs = aMessage(2, { sender: BOB, content: 'unwelcome words' });

const openMenu = async (view: ChannelView, message: Message): Promise<void> => {
  const row = view.container.querySelector<HTMLElement>(`[data-message-id="${message.id}"]`);
  if (row === null) throw new Error('no such row');
  await pressOnBar(within(row).getByRole('button', { name: 'More' }), person());
};

describe('reporting', () => {
  test('a message: says who reads it, asks for a reason, sends the note and says it went', async () => {
    const sent: unknown[] = [];
    const view = await mountChannel({
      messages: page([theirs]),
      api: {
        reportMessage: (id, input) => {
          sent.push([id, input]);
          return Promise.resolve(receipt);
        },
      },
    });
    await openMenu(view, theirs);
    await person().click(await view.findByRole('menuitem', { name: 'Report…' }));
    const dialog = within(await view.findByRole('dialog', { name: 'Report this message' }));
    expect(dialog.getByText(/They are not shown the rest of the conversation/)).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Send report' }));
    expect(dialog.getByRole('alert').textContent).toBe('Choose a reason first.');
    expect(sent).toEqual([]);
    await person().selectOptions(
      dialog.getByRole('combobox', { name: 'What is wrong?' }),
      'Harassment or bullying',
    );
    await person().type(dialog.getByRole('textbox'), '  third time today ');
    await expectNoAxeViolations(view.getByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Send report' }));
    await view.findByText('Your report was sent.');
    expect(sent).toEqual([[theirs.id, { reason: 'harassment', note: 'third time today' }]]);
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmountAll();
  });

  test('refused, the dialog stays with what was typed and says why', async () => {
    const view = await mountChannel({
      messages: page([theirs]),
      api: {
        reportMessage: () => Promise.reject(new ApiError(409, 'REPORTS_LIMIT', 'too many')),
      },
    });
    await openMenu(view, theirs);
    await person().click(await view.findByRole('menuitem', { name: 'Report…' }));
    const dialog = within(await view.findByRole('dialog'));
    await person().selectOptions(dialog.getByRole('combobox'), 'Spam or fraud');
    await person().type(dialog.getByRole('textbox'), 'again');
    await person().click(dialog.getByRole('button', { name: 'Send report' }));
    await waitFor(() => {
      expect(dialog.getByRole('alert').textContent).toBe(
        'The report was not sent. You have too many reports waiting here. Wait until some are decided on.',
      );
    });
    expect(dialog.getByRole<HTMLTextAreaElement>('textbox').value).toBe('again');
    view.unmountAll();
  });

  test('is not offered for one’s own message, an erased author’s or an incoming message’s', async () => {
    const own = aMessage(1, { sender: ME });
    const erased = aMessage(3, { sender: null });
    const hook = aMessage(4, { incomingWebhook: { name: 'n8n' } });
    const view = await mountChannel({ messages: page([own, erased, hook]) });
    for (const message of [own, erased, hook]) {
      await openMenu(view, message);
      await view.findByRole('menuitem', { name: 'Copy text' });
      expect(view.queryByRole('menuitem', { name: 'Report…' })).toBeNull();
      await person().keyboard('{Escape}');
    }
    view.unmountAll();
  });

  test('a person, from their profile, with no note where none was written', async () => {
    const sent: unknown[] = [];
    const conversation = aChannel(IDS.dm, null, { type: 'direct_message', peer: ALICE });
    const view = await mountChannel({
      channelId: IDS.dm,
      channels: [...someChannels(), conversation],
      members: [{ user: ME }, { user: ALICE }],
      messages: page([]),
      api: {
        reportMember: (...input) => {
          sent.push(input);
          return Promise.resolve(receipt);
        },
      },
    });
    await person().click(within(view.getByRole('heading', { level: 1 })).getByRole('button'));
    await person().click(await view.findByRole('button', { name: 'Report' }));
    const dialog = within(await view.findByRole('dialog', { name: `Report ${ALICE.displayName}` }));
    await person().selectOptions(dialog.getByRole('combobox'), 'Something else');
    await person().click(dialog.getByRole('button', { name: 'Send report' }));
    await view.findByText('Your report was sent.');
    expect(sent).toEqual([[IDS.workspace, ALICE.id, { reason: 'other' }]]);
    view.unmountAll();
  });
});

const id = (n: number): string => `0199155c-8100-7b7f-8c11-${String(n).padStart(12, '0')}`;
const aReport = (n: number, over: Partial<ContentReport> = {}): ContentReport => ({
  id: id(n),
  workspace: { id: IDS.workspace, name: 'Acme Engineering' },
  reason: 'hate',
  note: 'see the third line',
  createdAt: WHEN,
  overdue: false,
  reporter: ALICE,
  reported: BOB,
  reportedIsMember: true,
  reportedIsSuspended: false,
  message: {
    id: id(900 + n),
    content: 'unwelcome words',
    createdAt: WHEN,
    deleted: false,
    place: 'direct_message',
    channelName: null,
    attachments: [],
  },
  decision: null,
  ...over,
});
const aPage = (data: readonly ContentReport[], over: Partial<ReportPage> = {}): ReportPage => ({
  data: [...data],
  nextCursor: null,
  openCount: data.length,
  overdueCount: data.filter((each) => each.overdue).length,
  ...over,
});

const visit = async (
  api: Partial<Api>,
  path = '/w/acme/settings/reports',
): ReturnType<typeof renderApp> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Dismiss" />
    </>,
    { path, api: aSignedInApi(api) },
  );
  await settle();
  return view;
};

test('Cancel closes the question and sends nothing', async () => {
  const view = await mountChannel({
    messages: page([theirs]),
    api: { reportMessage: () => Promise.reject(new Error('nothing was asked for')) },
  });
  await openMenu(view, theirs);
  await person().click(await view.findByRole('menuitem', { name: 'Report…' }));
  const dialog = within(await view.findByRole('dialog', { name: 'Report this message' }));
  await person().click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => {
    expect(view.queryByRole('dialog')).toBeNull();
  });
  view.unmountAll();
});

describe('the reports of a workspace', () => {
  test('say what, why, by whom and since when, and which wait too long', async () => {
    const view = await visit({
      workspaceReports: () =>
        Promise.resolve(
          aPage([
            aReport(1, { overdue: true }),
            aReport(2, { message: null, note: '', reporter: null, reason: 'spam' }),
          ]),
        ),
    });
    const main = within(await view.findByRole('main'));
    expect(await main.findByText('2 reports are waiting · 1 for more than 24 hours')).toBeDefined();
    const [first, second] = main.getAllByRole('listitem');
    if (first === undefined || second === undefined) throw new Error('no reports');
    expect(first.textContent).toContain(`A message by ${BOB.displayName}`);
    expect(first.textContent).toContain(`Hate speech · reported by ${ALICE.displayName}`);
    expect(first.textContent).toContain('unwelcome words');
    expect(first.textContent).toContain('in a direct message');
    expect(first.textContent).toContain('Note: see the third line');
    expect(first.textContent).toContain('Waiting for more than 24 hours');
    expect(second.textContent).toContain('reported by a deleted account');
    expect(second.textContent).not.toContain('Waiting for');
    expect(within(second).queryByRole('button', { name: 'Delete message' })).toBeNull();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('a message with files and no words names its channel and opens each file; a private channel is not named', async () => {
    const message = (
      over: Partial<NonNullable<ContentReport['message']>>,
    ): NonNullable<ContentReport['message']> => ({
      id: id(900),
      content: '',
      createdAt: WHEN,
      deleted: false,
      place: 'public',
      channelName: 'api',
      attachments: [],
      ...over,
    });
    const file = {
      id: id(77),
      fileName: 'photo.png',
      mimeType: 'image/png',
      sizeBytes: 12,
      kind: 'image' as const,
      width: 2,
      height: 2,
    };
    const view = await visit({
      workspaceReports: () =>
        Promise.resolve(
          aPage([
            aReport(1, { message: message({ attachments: [file] }) }),
            aReport(2, { message: message({ place: 'private', channelName: null }) }),
          ]),
        ),
    });
    const text = (await view.findByRole('main')).textContent;
    expect(text).toContain('The message has no words.');
    expect(text).toContain('in #api');
    expect(view.getByRole('link', { name: 'photo.png' }).getAttribute('href')).toBe(
      `/api/attachments/${file.id}`,
    );
    expect(text).toContain('in a private channel');
    view.unmount();
  });

  test('removing somebody asks first, removes them, then closes the report as that', async () => {
    const did: unknown[] = [];
    const view = await visit({
      workspaceReports: () => Promise.resolve(aPage(did.length === 0 ? [aReport(1)] : [])),
      removeMember: (...input) => {
        did.push(['remove', ...input]);
        return Promise.resolve();
      },
      decideReport: (report: string, outcome: ReportOutcome) => {
        did.push(['decide', report, outcome]);
        return Promise.resolve(aReport(1));
      },
    });
    await person().click(await view.findByRole('button', { name: 'Remove from workspace' }));
    const ask = within(
      await view.findByRole('dialog', { name: `Remove ${BOB.displayName} from the workspace?` }),
    );
    expect(did).toEqual([]);
    await person().click(ask.getByRole('button', { name: 'Remove from workspace' }));
    await view.findByText('No report is waiting.');
    expect(did).toEqual([
      ['remove', IDS.workspace, BOB.id],
      ['decide', id(1), 'member_removed'],
    ]);
    view.unmount();
  });

  test('an action that is refused leaves the report open and says why; somebody else’s decision too', async () => {
    const decided: string[] = [];
    let reads = 0;
    const view = await visit({
      workspaceReports: () => {
        reads += 1;
        return Promise.resolve(aPage([aReport(1)]));
      },
      removeMember: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
      decideReport: (_report, outcome) => {
        decided.push(outcome);
        return Promise.reject(new ApiError(409, 'REPORT_DECIDED', 'late'));
      },
    });
    await person().click(await view.findByRole('button', { name: 'Remove from workspace' }));
    await person().click(
      within(await view.findByRole('dialog')).getByRole('button', {
        name: 'Remove from workspace',
      }),
    );
    await view.findByText(/The report was not closed\./);
    expect(decided).toEqual([]);
    const before = reads;
    await person().click(await view.findByRole('button', { name: 'Close without action' }));
    await view.findByText(/Somebody already decided on this report\./);
    expect(decided).toEqual(['dismissed']);
    expect(reads).toBeGreaterThan(before);
    view.unmount();
  });

  test('what is done already is only written down, with no question', async () => {
    const decided: string[] = [];
    const gone = aReport(1, { reportedIsMember: false });
    const view = await visit({
      workspaceReports: () =>
        Promise.resolve(
          aPage([
            { ...gone, message: gone.message && { ...gone.message, deleted: true, content: null } },
          ]),
        ),
      decideReport: (_report, outcome) => {
        decided.push(outcome);
        return Promise.resolve(gone);
      },
    });
    expect((await view.findByRole('main')).textContent).toContain('The words were erased.');
    await person().click(await view.findByRole('button', { name: 'Message is deleted: close' }));
    await settle();
    await person().click(
      await view.findByRole('button', { name: 'Has left the workspace: close' }),
    );
    await settle();
    expect(decided).toEqual(['message_deleted', 'member_removed']);
    view.unmount();
  });

  test('older ones, the decided ones, and a list that cannot be read', async () => {
    const asked: unknown[] = [];
    let failing = false;
    const view = await visit({
      workspaceReports: (_workspace, query) => {
        asked.push(query);
        if (failing) return Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'));
        if (query.status === 'closed') {
          return Promise.resolve(
            aPage([
              aReport(3, { decision: { outcome: 'message_deleted', by: ME, at: WHEN } }),
              aReport(4, { decision: { outcome: 'dismissed', by: null, at: WHEN } }),
            ]),
          );
        }
        return Promise.resolve(
          query.before === undefined
            ? aPage([aReport(1)], { nextCursor: id(1) })
            : aPage([aReport(2)]),
        );
      },
    });
    await person().click(await view.findByRole('button', { name: 'Show older reports' }));
    await waitFor(() => {
      expect(within(view.getByRole('main')).getAllByRole('listitem')).toHaveLength(2);
    });
    expect(asked).toEqual([{ status: 'open' }, { status: 'open', before: id(1) }]);
    await person().selectOptions(
      view.getByRole('combobox', { name: 'Which reports to show' }),
      'Decided',
    );
    await view.findByText(new RegExp(`Message deleted · ${ME.displayName}`));
    expect(view.getByText(/Closed without action · /)).toBeDefined();
    expect(view.queryByRole('button', { name: 'Close without action' })).toBeNull();
    view.unmount();

    failing = true;
    const down = await visit({
      workspaceReports: () =>
        failing
          ? Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'))
          : Promise.resolve(aPage([])),
    });
    failing = false;
    await person().click(await down.findByRole('button', { name: 'Retry' }));
    await down.findByText('No report is waiting.');
    down.unmount();
  });

  test('are not there for a member', async () => {
    const session = aSession();
    const view = await visit({
      me: () =>
        Promise.resolve({
          ...session,
          memberships: session.memberships.map((m) => ({ ...m, role: 'member' as const })),
        }),
    });
    expect(await view.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeDefined();
    view.unmount();
  });
});

describe('the reports of the server', () => {
  test('name the workspace, and suspend the account in place of removing a member', async () => {
    const did: unknown[] = [];
    const server = createServerClient((path, init) => {
      did.push([init.method, path]);
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    const view = await renderApp(
      <ServerClientProvider value={server}>
        <Outlet />
        <Toaster dismissLabel="Dismiss" />
      </ServerClientProvider>,
      {
        path: '/server/reports',
        api: aSignedInApi({
          me: () => Promise.resolve({ ...aSession(), isServerAdmin: true, memberships: [] }),
          serverReports: () => Promise.resolve(aPage([aReport(1)])),
          decideReport: (_report, outcome) => {
            did.push(outcome);
            return Promise.resolve(aReport(1));
          },
        }),
      },
    );
    await settle();
    expect((await view.findByRole('main')).textContent).toContain('Acme Engineering');
    expect(view.queryByRole('button', { name: 'Remove from workspace' })).toBeNull();
    await person().click(await view.findByRole('button', { name: 'Suspend account' }));
    await person().click(
      within(await view.findByRole('dialog')).getByRole('button', { name: 'Suspend account' }),
    );
    await view.findByText('The report is closed.');
    expect(did).toEqual([
      ['PUT', `/api/server/accounts/${BOB.id}/suspension`],
      'account_suspended',
    ]);
    view.unmount();
  });

  test('an account suspended already is only written down', async () => {
    const decided: string[] = [];
    const suspended = aReport(1, { reportedIsSuspended: true });
    const view = await renderApp(
      <ServerClientProvider
        value={createServerClient(() => Promise.reject(new Error('nothing is suspended again')))}
      >
        <Outlet />
        <Toaster dismissLabel="Dismiss" />
      </ServerClientProvider>,
      {
        path: '/server/reports',
        api: aSignedInApi({
          me: () => Promise.resolve({ ...aSession(), isServerAdmin: true, memberships: [] }),
          serverReports: () => Promise.resolve(aPage([suspended])),
          decideReport: (_report, outcome) => {
            decided.push(outcome);
            return Promise.resolve(suspended);
          },
        }),
      },
    );
    await person().click(await view.findByRole('button', { name: 'Account is suspended: close' }));
    await view.findByText('The report is closed.');
    expect(decided).toEqual(['account_suspended']);
    view.unmount();
  });

  test('are no section where the server runs no chat', async () => {
    const view = await renderApp(<Outlet />, {
      path: '/server/reports',
      api: aSignedInApi({
        me: () =>
          Promise.resolve({
            ...aSession(),
            modules: ['projects'],
            isServerAdmin: true,
            memberships: [],
          }),
      }),
    });
    expect(await view.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeDefined();
    view.unmount();
  });
});
