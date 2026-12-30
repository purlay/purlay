/**
 * What was begun on a page of Settings and left by accident is there again (D-520, #2483): the profile and the name, the
 * workspace's name, the forbidden words, the quiet hours. Each is left and opened again as a person does it, by the page going
 * and coming back; that signing out forgets it all is `lib/page-person.ts`'s and is held here once.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type {
  MeResponse,
  Profile,
  QuietHours,
  SetQuietHoursRequest,
  UpdateProfileRequest,
} from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { personLeft } from '../../lib/page-person';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { WORKSPACE, aSession, aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

type View = Awaited<ReturnType<typeof renderApp>>;
type Scope = BoundFunctions<typeof queries>;

const BACK = 'The draft you closed is back';
const views: View[] = [];
const closed = (view: View): void => {
  view.unmount();
  view.world.client.clear();
  views.splice(views.indexOf(view), 1);
};
beforeEach(personLeft);
afterEach(() => {
  for (const view of [...views]) closed(view);
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const PROFILE: Profile = { title: 'Engineer', timeZone: 'Europe/Istanbul', status: null };
const meWith = (profile: Profile, role: 'owner' | 'member' = 'owner'): MeResponse => {
  const session = aSession();
  return {
    ...session,
    profile,
    memberships: session.memberships.map((each) => ({ ...each, role })),
  };
};

const open = async (section: string, title: string, api: Partial<Api> = {}): Promise<View> => {
  const view = await renderApp(<Outlet />, {
    path: `/w/acme/settings/${section}`,
    api: aSignedInApi({ me: () => Promise.resolve(meWith(PROFILE)), ...api }),
  });
  views.push(view);
  await view.findByRole('heading', { level: 1, name: title });
  await settle();
  return view;
};

const box = (scope: Scope, name: string): HTMLInputElement =>
  scope.getByRole<HTMLInputElement>('textbox', { name });
const card = (view: View, name: string): Scope => within(view.getByRole('region', { name }));

describe('the profile', () => {
  const openProfile = (api?: Partial<Api>): Promise<View> => open('profile', 'Profile', api);
  const about = (view: View): Scope => card(view, 'About you');

  test('its words and choices are there again, said so, and sent as they are; then nothing comes back', async () => {
    const first = await openProfile();
    await person().type(box(about(first), 'Status'), 'Şubede çalışıyorum');
    fireEvent.change(about(first).getByRole('combobox', { name: 'Clear after' }), {
      target: { value: '1h' },
    });
    closed(first);

    const sent: UpdateProfileRequest[] = [];
    const again = await openProfile({
      updateProfile: (input) => {
        sent.push(input);
        return Promise.resolve({ ...PROFILE, status: 'Şubede çalışıyorum' });
      },
    });
    expect(box(about(again), 'Status').value).toBe('Şubede çalışıyorum');
    expect(about(again).getByText(BACK)).toBeDefined();
    await expectNoAxeViolations(again.getByRole('main'));
    await person().click(about(again).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.status).toBe('Şubede çalışıyorum');
    expect(sent[0]?.statusUntil).not.toBeNull();
    expect(sent[0]).not.toHaveProperty('title');
    expect(about(again).queryByText(BACK)).toBeNull();
    closed(again);

    expect(box(about(await openProfile()), 'Status').value).toBe('');
  });

  test('Clear puts back what is saved, and the focus in the first field', async () => {
    const first = await openProfile();
    await person().type(box(about(first), 'Title'), ' at large');
    closed(first);
    const again = await openProfile();
    await person().click(about(again).getByRole('button', { name: 'Clear' }));
    expect(box(about(again), 'Title').value).toBe('Engineer');
    expectFocusOn(box(about(again), 'Title'));
    closed(again);
    expect(about(await openProfile()).queryByText(BACK)).toBeNull();
  });

  test('a title another tab changed meanwhile is said, and only the person’s own fields are sent', async () => {
    const first = await openProfile();
    await person().type(box(about(first), 'Title'), ' at large');
    closed(first);
    const again = await openProfile({
      me: () => Promise.resolve(meWith({ ...PROFILE, title: 'Lead' })),
    });
    expect(
      about(again).getByText(/Changed meanwhile: Title\. Saving puts yours in its place\./),
    ).toBeDefined();
    expect(box(about(again), 'Title').value).toBe('Engineer at large');
  });

  test('a status line that only ran out is no change of anybody’s', async () => {
    const past = { ...PROFILE, status: 'Lunch', statusUntil: '2020-01-01T10:00:00.000Z' };
    const first = await openProfile({
      me: () =>
        Promise.resolve(
          meWith({ ...PROFILE, status: 'Lunch', statusUntil: '2099-01-01T10:00:00.000Z' }),
        ),
    });
    await person().type(box(about(first), 'Status'), ' break');
    closed(first);
    const again = await openProfile({ me: () => Promise.resolve(meWith(past)) });
    expect(box(about(again), 'Status').value).toBe('Lunch break');
    expect(about(again).getByText(BACK)).toBeDefined();
    expect(again.queryByText(/Changed meanwhile/)).toBeNull();
  });

  test('a save that was refused keeps the words for the next opening', async () => {
    const first = await openProfile({
      updateProfile: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    await person().type(box(about(first), 'Title'), '!');
    await person().click(about(first).getByRole('button', { name: 'Save' }));
    await settle();
    closed(first);
    expect(box(about(await openProfile()), 'Title').value).toBe('Engineer!');
  });

  test('an answer that comes once the page was left ends what was sent', async () => {
    const answer = Promise.withResolvers<Profile>();
    const first = await openProfile({ updateProfile: () => answer.promise });
    await person().type(box(about(first), 'Title'), '!');
    await person().click(about(first).getByRole('button', { name: 'Save' }));
    closed(first);
    answer.resolve({ ...PROFILE, title: 'Engineer!' });
    await settle();
    const again = await openProfile();
    expect(box(about(again), 'Title').value).toBe('Engineer');
    expect(about(again).queryByText(BACK)).toBeNull();
  });

  test('is forgotten with the person who leaves', async () => {
    const first = await openProfile();
    await person().type(box(about(first), 'Status'), 'mine');
    closed(first);
    personLeft();
    expect(box(about(await openProfile()), 'Status').value).toBe('');
  });

  test('the name is put back by Clear, and the focus is in its field', async () => {
    const first = await openProfile();
    await person().type(box(within(first.getByRole('main')), 'Name'), ' Bey');
    closed(first);
    const main = within((await openProfile()).getByRole('main'));
    const saved = aSession().user.displayName;
    expect(box(main, 'Name').value).toBe(`${saved} Bey`);
    await person().click(main.getByRole('button', { name: 'Clear' }));
    expect(box(main, 'Name').value).toBe(saved);
    expectFocusOn(box(main, 'Name'));
  });

  test('a name set in another tab meanwhile is said, and the person’s own is what is saved', async () => {
    const first = await openProfile();
    await person().type(box(within(first.getByRole('main')), 'Name'), ' Gül');
    closed(first);
    const sent: UpdateProfileRequest[] = [];
    const again = await openProfile({
      updateProfile: (input) => {
        sent.push(input);
        return Promise.resolve(PROFILE);
      },
    });
    const main = within(again.getByRole('main'));
    act(() => {
      again.world.client.setQueryData<MeResponse>(keys.me, (me) =>
        me === undefined ? me : { ...me, user: { ...me.user, displayName: 'Theirs' } },
      );
    });
    await settle();
    expect(main.getByText(/Changed meanwhile: Name\./)).toBeDefined();
    const wanted = `${aSession().user.displayName} Gül`;
    expect(box(main, 'Name').value).toBe(wanted);
    await person().click(main.getByRole('button', { name: 'Save name' }));
    await settle();
    expect(sent).toEqual([{ displayName: wanted }]);
    expect(main.queryByText(/Changed meanwhile/)).toBeNull();
  });

  test('the name is kept by itself, and ends as it is saved', async () => {
    const first = await openProfile();
    const name = box(within(first.getByRole('main')), 'Name');
    await person().type(name, ' Gül');
    closed(first);
    const sent: UpdateProfileRequest[] = [];
    const again = await openProfile({
      updateProfile: (input) => {
        sent.push(input);
        return Promise.resolve(PROFILE);
      },
    });
    const main = within(again.getByRole('main'));
    const wanted = `${aSession().user.displayName} Gül`;
    expect(box(main, 'Name').value).toBe(wanted);
    expect(main.getAllByText(BACK)).toHaveLength(1);
    await person().click(main.getByRole('button', { name: 'Save name' }));
    await settle();
    expect(sent).toEqual([{ displayName: wanted }]);
    expect(main.queryByText(BACK)).toBeNull();
  });
});

describe('the workspace’s name', () => {
  const openGeneral = (api: Partial<Api> = {}): Promise<View> =>
    open('general', 'General', { archivedChannels: () => Promise.resolve([]), ...api });
  const field = (view: View): HTMLInputElement => box(card(view, 'Workspace'), 'Name');

  test('is there again, and a rename by somebody else meanwhile is said', async () => {
    const first = await openGeneral();
    await person().type(field(first), ' Türkiye');
    closed(first);
    const again = await openGeneral();
    expect(field(again).value).toBe(`${WORKSPACE.name} Türkiye`);
    expect(card(again, 'Workspace').getByText(BACK)).toBeDefined();
    act(() => {
      again.world.client.setQueryData<MeResponse>(keys.me, (me) =>
        me === undefined
          ? me
          : {
              ...me,
              memberships: me.memberships.map((each) => ({
                ...each,
                workspace: { ...each.workspace, name: 'Renamed' },
              })),
            },
      );
    });
    await settle();
    expect(card(again, 'Workspace').getByText(/Changed meanwhile: Name\./)).toBeDefined();
    await person().click(card(again, 'Workspace').getByRole('button', { name: 'Clear' }));
    expect(field(again).value).toBe('Renamed');
    expectFocusOn(field(again));
  });

  test('of one workspace is not another’s', async () => {
    const first = await openGeneral();
    await person().type(field(first), '!');
    closed(first);
    const session = meWith(PROFILE);
    const other = await openGeneral({
      me: () =>
        Promise.resolve({
          ...session,
          memberships: session.memberships.map((each) => ({
            ...each,
            workspace: { ...each.workspace, id: crypto.randomUUID() },
          })),
        }),
    });
    expect(field(other).value).toBe(WORKSPACE.name);
  });
});

describe('the words to forbid', () => {
  const openGeneral = (api: Partial<Api> = {}): Promise<View> =>
    open('general', 'General', { archivedChannels: () => Promise.resolve([]), ...api });
  const words = (view: View): Scope => card(view, 'Forbidden words');

  test('typed and not added are there again; once added the field is empty and stays so', async () => {
    const first = await openGeneral();
    await person().type(box(words(first), 'Words to add'), 'çürük, darn');
    closed(first);
    const sent: unknown[] = [];
    const again = await openGeneral({
      changeForbiddenWords: (_workspaceId, change) => {
        sent.push(change);
        return Promise.resolve({ words: ['çürük', 'darn'] });
      },
    });
    expect(box(words(again), 'Words to add').value).toBe('çürük, darn');
    expect(words(again).getByText(BACK)).toBeDefined();
    await person().click(words(again).getByRole('button', { name: 'Add' }));
    await settle();
    expect(sent).toEqual([{ add: ['çürük', 'darn'] }]);
    expect(box(words(again), 'Words to add').value).toBe('');
    expect(words(again).queryByText(BACK)).toBeNull();
    closed(again);
    expect(box(words(await openGeneral()), 'Words to add').value).toBe('');
  });

  test('are kept while another word is taken off, and cleared on request', async () => {
    const api: Partial<Api> = {
      forbiddenWords: () => Promise.resolve({ words: ['heck'] }),
      changeForbiddenWords: () => Promise.resolve({ words: [] }),
    };
    const first = await openGeneral(api);
    await person().type(box(words(first), 'Words to add'), 'darn');
    await person().click(words(first).getByRole('button', { name: 'Allow “heck”' }));
    await settle();
    closed(first);
    const again = await openGeneral(api);
    expect(box(words(again), 'Words to add').value).toBe('darn');
    await person().click(words(again).getByRole('button', { name: 'Clear' }));
    expect(box(words(again), 'Words to add').value).toBe('');
    expectFocusOn(box(words(again), 'Words to add'));
  });
});

describe('the quiet hours', () => {
  const EVENINGS: QuietHours = { from: 19 * 60, to: 9 * 60, days: [1, 2, 3, 4, 5] };
  const LATER: QuietHours = { ...EVENINGS, from: 21 * 60 };
  const openHours = (
    saved: () => QuietHours | null,
    set?: (input: SetQuietHoursRequest) => void,
  ): Promise<View> =>
    open('notifications', 'Notifications', {
      quietHours: () => Promise.resolve({ quietHours: saved(), timeZone: 'Europe/Istanbul' }),
      setQuietHours: (input) => {
        set?.(input);
        return Promise.resolve({ quietHours: input.quietHours, timeZone: 'Europe/Istanbul' });
      },
    });
  const hours = (view: View): Scope => card(view, 'Quiet hours');
  const friday = (view: View): HTMLInputElement =>
    hours(view).getByRole<HTMLInputElement>('checkbox', { name: 'Friday' });

  test('chosen and not saved are there again, and Clear puts back the saved ones', async () => {
    const first = await openHours(() => EVENINGS);
    await person().click(friday(first));
    closed(first);
    const again = await openHours(() => EVENINGS);
    expect(friday(again).checked).toBe(false);
    expect(hours(again).getByText(BACK)).toBeDefined();
    await person().click(hours(again).getByRole('button', { name: 'Clear' }));
    expect(friday(again).checked).toBe(true);
    expectFocusOn(hours(again).getByRole('checkbox', { name: 'Quiet hours' }));
    closed(again);
    expect(hours(await openHours(() => EVENINGS)).queryByText(BACK)).toBeNull();
  });

  test('set in another tab while these are open: said as Save is pressed, nothing sent, and the next press sends', async () => {
    const sent: unknown[] = [];
    let saved = EVENINGS;
    const view = await openHours(
      () => saved,
      (input) => {
        sent.push(input);
      },
    );
    await person().click(friday(view));
    saved = LATER;
    await person().click(hours(view).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([]);
    expect(
      hours(view).getByText('Not saved yet: it changed meanwhile. Look it over, then save again.'),
    ).toBeDefined();
    expect(hours(view).getByText(/Changed meanwhile: Quiet hours\./)).toBeDefined();
    await person().click(hours(view).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([{ quietHours: { ...EVENINGS, days: [1, 2, 3, 4] } }]);
    expect(hours(view).getByText('Saved.')).toBeDefined();
  });

  test('are read anew as the page opens', async () => {
    let saved = EVENINGS;
    const view = await openHours(() => saved);
    saved = LATER;
    await person().click(view.getByRole('link', { name: 'Preferences' }));
    await view.findByRole('heading', { level: 1, name: 'Preferences' });
    await person().click(view.getByRole('link', { name: 'Notifications' }));
    await view.findByRole('heading', { level: 1, name: 'Notifications' });
    await settle();
    expect(hours(view).getByLabelText<HTMLInputElement>('From').value).toBe('21:00');
  });
});
