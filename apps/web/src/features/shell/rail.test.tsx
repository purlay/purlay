/**
 * The rail as a person meets it: through the real frame, over an API the test writes (D-110).
 * Every entry is a place that already existed; what is checked is that each is reachable, named,
 * says where you are, and carries only the signal it is owed.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { MeResponse, Message } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { keys } from '../../data/keys';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import {
  IDS,
  aChannel,
  aMessage,
  aSession,
  aSignedInApi,
  someChannels,
} from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import type { Api } from '../../data/api';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

type View = Awaited<ReturnType<typeof renderApp>>;

const open = async (api: Api = aSignedInApi(), path = `/w/acme/c/${IDS.api}`): Promise<View> => {
  const view = await renderApp(<Outlet />, { path, api });
  await settle();
  return view;
};

const places = (view: View): HTMLElement => view.getByRole('navigation', { name: 'Places' });
const chatSidebar = (view: View): HTMLElement =>
  view.getByRole('complementary', { name: 'Workspace' });

const root = (n: number): Message =>
  aMessage(n, {
    thread: { replyCount: 1, lastReplyAt: null, resolvedAt: null, resolvedBy: null },
  });

describe('the rail', () => {
  test('holds chat’s door, then the design’s four places, each named, and the person at its foot (approved design) — not the workspace’s menu (D-206)', async () => {
    const view = await open();
    const rail = within(places(view));
    // The workspace is drawn once, at the head of the sidebar; the rail is the places.
    expect(rail.queryByRole('button', { name: /Switch workspace/ })).toBeNull();
    expect(
      rail.getAllByRole('link').map((link) => link.textContent.trim().replace(/\d+$/, '')),
    ).toEqual(['Chat', 'Inbox', 'Search', 'Mentions', 'Saved']);
    // The inbox is the link to its page on every width (D-208, amended): the one button on the rail is the person's menu.
    expect(rail.getAllByRole('button').map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^Account: Dogancan @dogancan/) as unknown as string,
    ]);
  });

  test('the person at the rail’s foot opens their menu, whose Settings opens their Profile page (D-146)', async () => {
    const view = await open();
    await person().click(
      within(places(view)).getByRole('button', { name: /^Account: Dogancan @/ }),
    );
    await person().click(view.getByRole('menuitem', { name: /^Settings/ }));
    expect(await view.findByRole('heading', { level: 1, name: 'Profile' })).toBeDefined();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/settings/profile');
  });

  test('the workspace’s one door is its name, outside the rail, and opens the switcher; its mark heads the rail as a picture', async () => {
    const view = await open();
    const doors = view.getAllByRole('button', { name: /Switch workspace/ });
    expect(doors).toHaveLength(1);
    const [door] = doors as [HTMLElement];
    expect(places(view).contains(door)).toBe(false);
    expect(door.textContent).toContain('acme-eng');
    // The mark is the workspace's first letter, hidden from a screen reader: the name beside it says it.
    expect(places(view).firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(places(view).firstElementChild?.textContent).toBe('A');
    await person().click(door);
    expect(view.getByRole('menuitemradio', { name: 'acme-eng' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    const items = view.getAllByRole('menuitem').map((item) => item.textContent);
    // Signing out is the person's, in the account menu, not the workspace's (D-124).
    expect(items).not.toContain('Sign out');
  });

  test.each([
    ['/w/acme/inbox', 'Inbox'],
    ['/w/acme/inbox?category=mentions', 'Mentions'],
    ['/w/acme/search', 'Search'],
    ['/w/acme/saved', 'Saved'],
  ])(
    'on %s, %s is the current page, inside chat’s door, and nothing else is',
    async (path, current) => {
      const view = await open(
        aSignedInApi({ saved: () => Promise.resolve({ data: [], nextCursor: null }) }),
        path,
      );
      // Whichever place says where the person is; the door says which product it is in.
      const marked = [...places(view).querySelectorAll('[aria-current]')].map((link) => [
        link.textContent.trim().replace(/\d+$/, ''),
        link.getAttribute('aria-current'),
      ]);
      expect(marked).toEqual([
        ['Chat', 'true'],
        [current, 'page'],
      ]);
    },
  );

  describe('the product doors (design §6.10)', () => {
    const serving = (modules: MeResponse['modules']): Api =>
      aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules: [...modules] }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
        inbox: () => Promise.resolve({ data: [], nextCursor: null, unreadCount: 0 }),
      });
    const railOf = async (view: View): Promise<HTMLElement> =>
      await view.findByRole('navigation', { name: 'Places' });
    const linksOf = (rail: HTMLElement): string[] =>
      within(rail)
        .getAllByRole('link')
        .map((link) => link.textContent.trim().replace(/\d+$/, ''));

    test('with chat and projects, Chat and Projects come first, a hairline after them, then chat’s places', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/inbox',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      expect(linksOf(rail).slice(0, 3)).toEqual(['Chat', 'Projects', 'Inbox']);
      const separator = within(rail).getByRole('separator');
      const projects = within(rail).getByRole('link', { name: 'Projects' });
      expect(projects.compareDocumentPosition(separator) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      // The name is seen under the glyph, not only heard.
      expect(projects.textContent.trim()).toBe('Projects');
    });

    test('on a Projects screen the design’s same four places are under the hairline, Mentions opening the inbox on them', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      expect(linksOf(rail)).toEqual(['Chat', 'Projects', 'Inbox', 'Mentions', 'Saved']);
      expect(within(rail).getByRole('link', { name: 'Mentions' }).getAttribute('href')).toBe(
        '/w/acme/inbox?category=mentions',
      );
    });

    test('on a Projects screen Search opens the palette, which finds work too, and leaves the screen where it is (design §6.34, G0a B5)', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      const search = within(rail).getByRole('button', { name: 'Search' });
      expect(search.getAttribute('aria-keyshortcuts')).toBe('Control+K Meta+K');
      await person().click(search);
      await settle();
      expect(view.getByRole('combobox')).toBeDefined();
      expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
      // In chat it is the messages' search page, as it was.
      const chat = await renderApp(<Outlet />, {
        path: '/w/acme/inbox',
        api: serving(['chat', 'projects']),
      });
      expect(within(await railOf(chat)).getByRole('link', { name: 'Search' })).toBeDefined();
    });

    test('with projects alone, one door, no place of chat, and the core’s Updates under the hairline', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none',
        api: serving(['projects']),
      });
      const rail = await railOf(view);
      expect(linksOf(rail)).toEqual(['Projects', 'Updates']);
      expect(within(rail).getByRole('separator')).toBeDefined();
    });

    test('with chat alone, one door', async () => {
      const view = await renderApp(<Outlet />, { path: '/w/acme/inbox', api: serving(['chat']) });
      const rail = await railOf(view);
      expect(within(rail).getAllByRole('link', { name: /^(Chat|Projects)$/ })).toHaveLength(1);
      expect(within(rail).queryByRole('link', { name: 'Projects' })).toBeNull();
    });

    test('the door of the module whose screen is open is marked, and only it', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      // A section while another of its screens is open; the page itself when the door's own screen is.
      expect(
        within(rail).getByRole('link', { name: 'Projects' }).getAttribute('aria-current'),
      ).not.toBeNull();
      expect(
        [...rail.querySelectorAll('[aria-current]')].map((link) => link.textContent.trim()),
      ).toEqual(['Projects']);
    });

    test('is still marked at an address the router reads the same, with a trailing slash', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none/',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      expect(
        within(rail).getByRole('link', { name: 'Projects' }).getAttribute('aria-current'),
      ).not.toBeNull();
    });

    test('Projects opens where it was last left, as Chat opens the channel you were last in', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none?view=board',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      await person().click(within(rail).getByRole('link', { name: 'Inbox' }));
      await act(async () => {
        await Promise.resolve();
      });
      const door = within(rail).getByRole('link', { name: 'Projects' });
      expect(door.getAttribute('href')).toBe('/w/acme/projects/none?view=board');
      await person().click(door);
      expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none?view=board');
    });

    test('a door pressed with a modifier or another button is left to the browser: the page does not move', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none?view=board',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      await person().click(within(rail).getByRole('link', { name: 'Inbox' }));
      await settle();
      const door = within(rail).getByRole('link', { name: 'Projects' });
      expect(door.getAttribute('href')).toBe('/w/acme/projects/none?view=board');
      const where = view.world.history.stack.length;
      for (const press of [
        { ctrlKey: true },
        { metaKey: true },
        { shiftKey: true },
        { altKey: true },
        { button: 1 },
      ]) {
        act(() => {
          fireEvent.click(door, press);
        });
      }
      expect(view.world.history.stack.length).toBe(where);
      expect(view.world.history.stack.at(-1)).toBe('/w/acme/inbox');
    });

    test('the current door’s tint slides from the door it was on to the one chosen', async () => {
      // happy-dom lays nothing out: each door stands 48px under the one before it, as the rail draws them.
      const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
      Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
        configurable: true,
        get(this: HTMLElement): number {
          const parent = this.parentElement;
          if (parent === null) return 0;
          const stacked = [...parent.children].filter(
            (each) => !each.hasAttribute('data-door-tint'),
          );
          return Math.max(0, stacked.indexOf(this)) * 48;
        },
      });
      const played: { keyframes: Keyframe[]; tint: boolean }[] = [];
      const animate = spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (
        this: HTMLElement,
        keyframes,
      ) {
        played.push({
          keyframes: keyframes as Keyframe[],
          tint: this.hasAttribute('data-door-tint'),
        });
        return Object.assign(new EventTarget(), { cancel: (): void => undefined }) as Animation;
      });
      document.documentElement.style.setProperty('--duration-module', '200ms');
      try {
        const view = await renderApp(<Outlet />, {
          path: '/w/acme/inbox',
          api: serving(['chat', 'projects']),
        });
        const rail = await railOf(view);
        const tint = (): HTMLElement | null => rail.querySelector<HTMLElement>('[data-door-tint]');
        // Chat is the first door, at the top; Projects is the next one down.
        const before = tint()?.style.top;
        await person().click(within(rail).getByRole('link', { name: 'Projects' }));
        await settle();
        const after = tint()?.style.top;
        expect([before, after]).toEqual(['0px', '48px']);
        expect(played.filter((each) => each.tint)).toEqual([
          {
            keyframes: [
              { transform: 'translateY(-48px)', opacity: 1 },
              { transform: 'none', opacity: 1 },
            ],
            tint: true,
          },
        ]);
      } finally {
        animate.mockRestore();
        document.documentElement.style.removeProperty('--duration-module');
        if (offsetTop !== undefined)
          Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
      }
    });

    test('is not marked on another module’s page', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/search',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      expect(
        within(rail).getByRole('link', { name: 'Projects' }).hasAttribute('aria-current'),
      ).toBe(false);
    });
  });

  describe('a workspace that is not granted a module (D-289)', () => {
    /** The server runs chat and projects, and each workspace says which of them it may use. */
    const granted = (modules: MeResponse['memberships'][number]['modules']): Api =>
      aSignedInApi({
        me: () => {
          const session = aSession();
          return Promise.resolve({
            ...session,
            modules: ['chat', 'projects'],
            memberships: session.memberships.map((membership) =>
              modules === undefined ? membership : { ...membership, modules },
            ),
          });
        },
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
      });

    test('draws no place for it, though the server runs it', async () => {
      const view = await renderApp(<Outlet />, { path: '/w/acme/search', api: granted(['chat']) });
      const rail = await view.findByRole('navigation', { name: 'Places' });
      expect(within(rail).queryByRole('link', { name: 'Projects' })).toBeNull();
    });

    test('draws it where the workspace is granted it', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/search',
        api: granted(['chat', 'projects']),
      });
      const rail = await view.findByRole('navigation', { name: 'Places' });
      expect(within(rail).getByRole('link', { name: 'Projects' })).toBeDefined();
    });

    test('answers its address as not found', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none',
        api: granted(['chat']),
      });
      expect(await view.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeDefined();
    });

    test('takes what the server runs when the server says nothing of the workspace', async () => {
      const view = await renderApp(<Outlet />, { path: '/w/acme/search', api: granted(undefined) });
      const rail = await view.findByRole('navigation', { name: 'Places' });
      expect(within(rail).getByRole('link', { name: 'Projects' })).toBeDefined();
    });
  });

  test('Chat marks a section, not a page: the open channel’s row is the page', async () => {
    const view = await open();
    expect(
      within(places(view)).getByRole('link', { name: 'Chat' }).getAttribute('aria-current'),
    ).toBe('true');
    // In the navigation; the channel's own Feed tab is a page of the channel, and says so there.
    const pages = [places(view), view.getByRole('complementary', { name: 'Workspace' })]
      .flatMap((region) => [...region.querySelectorAll('[aria-current="page"]')])
      .map((link) => link.textContent.trim());
    expect(pages).toEqual(['api']);
  });

  test('Chat goes to the workspace, which opens the channel you were last in', async () => {
    const view = await open(aSignedInApi(), '/w/acme/inbox');
    expect(within(places(view)).getByRole('link', { name: 'Chat' }).getAttribute('href')).toBe(
      '/w/acme',
    );
  });

  test('Chat takes you back to the channel you were last in, not the first in the list', async () => {
    const view = await open(aSignedInApi(), `/w/acme/c/${IDS.deploys}`);
    await person().click(within(places(view)).getByRole('link', { name: 'Saved' }));
    await settle();
    await person().click(within(places(view)).getByRole('link', { name: 'Chat' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/c/${IDS.deploys}`);
  });
});

describe('the inbox', () => {
  test('carries how many wait for you, as the design counts it', async () => {
    const [first, ...rest] = someChannels();
    if (first === undefined) throw new Error('no channels');
    const waiting = { lastReadMessageId: null, unreadCount: 2, unreadMentionCount: 2 };
    const view = await open(
      aSignedInApi({
        channels: () => Promise.resolve([{ ...first, state: waiting }, ...rest]),
      }),
    );
    // How many wait, as the design draws the inbox's count: the mentions the channels hold.
    expect(within(places(view)).getByRole('link', { name: /Inbox/ }).textContent.trim()).toBe(
      'Inbox2',
    );
  });

  test('in Deep Work it carries nothing, as the badges draw nothing (D-15)', async () => {
    const [first, ...rest] = someChannels();
    if (first === undefined) throw new Error('no channels');
    const waiting = { lastReadMessageId: null, unreadCount: 2, unreadMentionCount: 2 };
    const me = aSession();
    const quiet: MeResponse = {
      ...me,
      memberships: me.memberships.map((m) => ({ ...m, deepWorkUntil: '2026-09-09T13:00:00.000Z' })),
    };
    const view = await open(
      aSignedInApi({
        me: () => Promise.resolve(quiet),
        channels: () => Promise.resolve([{ ...first, state: waiting }, ...rest]),
      }),
    );
    // The same channels, out of Deep Work, carry their count: the test above.
    expect(within(places(view)).getByRole('link', { name: /Inbox/ }).textContent.trim()).toBe(
      'Inbox',
    );
  });

  test('carries nothing when nothing does — unread messages alone are not a reason', async () => {
    const view = await open(
      aSignedInApi({
        channels: () =>
          Promise.resolve([
            aChannel(IDS.api, 'api', {
              state: { lastReadMessageId: null, unreadCount: 5, unreadMentionCount: 0 },
            }),
          ]),
      }),
    );
    expect(within(places(view)).getByRole('link', { name: /Inbox/ }).textContent.trim()).toBe(
      'Inbox',
    );
  });
});

// Open questions is a row at the top of chat's sidebar (owner, 2026-12-01): the rail holds the design's four places.
describe('the open questions', () => {
  test('say how many there are', async () => {
    const view = await open(
      aSignedInApi({
        unresolved: () => Promise.resolve({ data: [root(1), root(2), root(3)], nextCursor: null }),
      }),
    );
    const link = within(chatSidebar(view)).getByRole('link', { name: /Open questions/ });
    expect(link.textContent).toContain('3');
    expect(link.getAttribute('href')).toBe('/w/acme/questions');
  });

  test('say nothing while they load or when there are none — never a wrong zero', async () => {
    const quiet = await open(aSignedInApi());
    expect(
      within(chatSidebar(quiet))
        .getByRole('link', { name: /Open questions/ })
        .textContent.trim(),
    ).toBe('Open questions');
    quiet.unmount();
    const waiting = await open(aSignedInApi({ unresolved: () => new Promise(() => undefined) }));
    expect(
      within(chatSidebar(waiting))
        .getByRole('link', { name: /Open questions/ })
        .textContent.trim(),
    ).toBe('Open questions');
  });

  test('say "99+" when there are more pages than that is willing to count', async () => {
    const view = await open(
      aSignedInApi({
        unresolved: () => Promise.resolve({ data: [root(1)], nextCursor: aMessage(1).id }),
      }),
    );
    expect(
      within(chatSidebar(view)).getByRole('link', { name: /Open questions/ }).textContent,
    ).toContain('99+');
  });

  test('change the moment a thread is resolved: the count follows the cache', async () => {
    const view = await open(
      aSignedInApi({
        unresolved: () => Promise.resolve({ data: [root(1), root(2)], nextCursor: null }),
      }),
    );
    const link = (): HTMLElement =>
      within(chatSidebar(view)).getByRole('link', { name: /Open questions/ });
    expect(link().textContent).toContain('2');
    await act(async () => {
      view.world.client.setQueryData(keys.unresolved(IDS.workspace), {
        pageParams: [undefined],
        pages: [{ data: [root(1)], nextCursor: null }],
      });
      await Promise.resolve();
    });
    await settle();
    expect(link().textContent).toContain('1');
    expect(link().textContent).not.toContain('2');
  });
});

describe('the keyboard', () => {
  test('Tab runs chat’s door, its four places and the person, then the sidebar from the workspace’s name', async () => {
    const view = await open();
    act(() => {
      within(places(view)).getByRole('link', { name: 'Chat' }).focus();
    });
    const names: string[] = [];
    for (let step = 0; step < 9; step++) {
      await person().tab();
      const active = document.activeElement;
      names.push(
        active?.getAttribute('aria-label') ?? active?.textContent.trim().replace(/\d+$/, '') ?? '',
      );
    }
    expect(names).toEqual([
      'Inbox',
      'Search',
      'Mentions',
      'Saved',
      expect.stringMatching(/^Account: Dogancan @dogancan/) as unknown as string,
      // The name, then what the button does; the workspace's mark is the rail's picture, not part of it.
      expect.stringMatching(/^acme-eng.* Switch workspace$/) as unknown as string,
      // The shell's own control in every module's band (left menu v1, decision 7).
      'Hide sidebar',
      // Beside the name, before the jump field: the person's own arrangement of the column (D-195).
      'Sidebar options',
      expect.stringMatching(/^Jump to…/) as unknown as string,
    ]);
  });

  test('the rail passes the accessibility audit', async () => {
    const view = await open();
    await expectNoAxeViolations(places(view));
  });
});
