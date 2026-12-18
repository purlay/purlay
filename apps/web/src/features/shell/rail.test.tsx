/**
 * The rail as a person meets it: through the real frame, over an API the test writes (D-110).
 * Every entry is a place that already existed; what is checked is that each is reachable, named,
 * says where you are, and carries only the signal it is owed.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { MeResponse, Message } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { keys } from '../../data/keys';
import { expectNoAxeViolations } from '../../testing/axe';
import { expectFocusOn } from '../../testing/focus';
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
  test('holds chat’s door with its places under it, Inbox and Mentions at its foot, and the person last (D-437) — not the workspace’s menu (D-206)', async () => {
    const view = await open();
    const rail = within(places(view));
    // The workspace is drawn once, at the head of the sidebar; the rail is the places.
    expect(rail.queryByRole('button', { name: /Switch workspace/ })).toBeNull();
    expect(
      rail.getAllByRole('link').map((link) => link.textContent.trim().replace(/\d+$/, '')),
    ).toEqual(['Chat', 'Search', 'Saved', 'Inbox', 'Mentions']);
    expect(rail.getByRole('group', { name: 'Chat' })).toBeDefined();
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
    const serving = (
      modules: MeResponse['modules'],
      counts: { readonly myOpenCount: number; readonly noProjectCount: number } = {
        myOpenCount: 0,
        noProjectCount: 0,
      },
    ): Api =>
      aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules: [...modules] }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [], ...counts }),
        inbox: () => Promise.resolve({ data: [], nextCursor: null, unreadCount: 0 }),
      });
    const railOf = async (view: View): Promise<HTMLElement> =>
      await view.findByRole('navigation', { name: 'Places' });
    const linksOf = (rail: HTMLElement): string[] =>
      within(rail)
        .getAllByRole('link')
        .map((link) => link.textContent.trim().replace(/\d+$/, ''));

    test('with chat and projects, each door holds its own places under it, one open at a time, and the shared two at the foot (D-437)', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/inbox',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      // Chat's screen: its places are open under its door; Projects' are folded away under its own.
      expect(linksOf(rail)).toEqual(['Chat', 'Search', 'Saved', 'Projects', 'Inbox', 'Mentions']);
      const chat = within(rail).getByRole('link', { name: 'Chat' });
      const projects = within(rail).getByRole('link', { name: 'Projects' });
      expect(chat.getAttribute('aria-expanded')).toBe('true');
      expect(projects.getAttribute('aria-expanded')).toBe('false');
      const chatPlaces = within(rail).getByRole('group', { name: 'Chat' });
      expect(chat.getAttribute('aria-controls')).toBe(chatPlaces.id);
      const projectsPlaces = document.getElementById(projects.getAttribute('aria-controls') ?? '');
      expect(projectsPlaces?.hidden).toBe(true);
      // The hairline parts the doors from the places every module shares, which never move.
      const separator = within(rail).getByRole('separator');
      const inbox = within(rail).getByRole('link', { name: 'Inbox' });
      expect(projects.compareDocumentPosition(separator) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(separator.compareDocumentPosition(inbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      // The name is seen under the glyph, not only heard.
      expect(projects.textContent.trim()).toBe('Projects');
    });

    test('on a Projects screen its door opens on Overview, My work, No project and Search; chat’s fold away and the foot stays', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects',
        api: serving(['chat', 'projects'], { myOpenCount: 4, noProjectCount: 12 }),
      });
      const rail = await railOf(view);
      const group = within(rail).getByRole('group', { name: 'Projects' });
      // The count is heard in words after the name; the chip itself is not read.
      await within(group).findByRole('link', { name: /^My work ?, 4 open items$/ });
      expect(
        [...group.querySelectorAll('a, button')].map((each) => each.textContent.trim()),
      ).toEqual(['Overview', 'My work4, 4 open items', 'No project12, 12 items', 'Search']);
      expect(linksOf(rail)).toEqual([
        'Chat',
        'Projects',
        'Overview',
        'My work4, 4 open items',
        'No project12, 12 items',
        'Inbox',
        'Mentions',
      ]);
      expect(within(rail).getByRole('link', { name: 'Chat' }).getAttribute('aria-expanded')).toBe(
        'false',
      );
      expect(within(rail).getByRole('link', { name: 'Mentions' }).getAttribute('href')).toBe(
        '/w/acme/inbox?category=mentions',
      );
      // A count is a neutral chip, never the inbox's red: red is for what waits for you.
      const chip = within(group).getByText('4').closest<HTMLElement>('[data-rail-tally]');
      expect(chip?.className).toContain('bg-work-nav-count');
      expect(chip?.className).not.toContain('bg-danger-fill');
      // The ring around it is drawn outside (a border would eat the fill down to 12 tall), so the fill is the design's 16.
      expect(chip?.className).toContain('ring-2');
      expect(chip?.className).toContain('ring-nav-surface');
      expect(chip?.className).not.toContain('border-marker');
    });

    test('a count that changes lifts by a hair and settles, so the change is seen; the first one does not (MW4)', async () => {
      let mine = 4;
      const api = aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [], myOpenCount: mine, noProjectCount: 0 }),
        inbox: () => Promise.resolve({ data: [], nextCursor: null, unreadCount: 0 }),
      });
      const lifted: unknown[] = [];
      const animate = spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (
        this: HTMLElement,
        keyframes,
      ) {
        if (this.closest('[data-rail-tally]') !== null) lifted.push(keyframes);
        return Object.assign(new EventTarget(), { cancel: (): void => undefined }) as Animation;
      });
      const root = document.documentElement.style;
      root.setProperty('--space-0-5', '2px');
      root.setProperty('--duration-step', '200ms');
      try {
        const view = await renderApp(<Outlet />, { path: '/w/acme/projects', api });
        const rail = await railOf(view);
        await within(rail).findByRole('link', { name: /^My work ?, 4 open items$/ });
        expect(lifted).toEqual([]);
        mine = 5;
        await act(async () => {
          await view.world.client.invalidateQueries({ queryKey: ['work-items'] });
        });
        await within(rail).findByRole('link', { name: /^My work ?, 5 open items$/ });
        // The lift is the count's effect, run after the new number is drawn: in a later task when the machine is busy, so it
        // is waited for rather than read the moment the number is in the page.
        await waitFor(() => {
          expect(lifted).toEqual([
            [{ transform: 'translateY(-2px)' }, { transform: 'none', opacity: 1 }],
          ]);
        });
      } finally {
        animate.mockRestore();
        root.removeProperty('--space-0-5');
        root.removeProperty('--duration-step');
      }
    });

    test('Overview is current on New project too, the page it stands for', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/new',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      expect(
        within(rail).getByRole('link', { name: 'Overview' }).getAttribute('aria-current'),
      ).toBe('page');
    });

    test('Projects’ Search opens the palette, which finds work too, and leaves the screen where it is (design §6.34, G0a B5)', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      const search = within(rail).getByRole('button', { name: 'Search' });
      expect(search.getAttribute('aria-keyshortcuts')).toBe('Control+K Meta+K');
      expect(search.getAttribute('aria-haspopup')).toBe('dialog');
      await person().click(search);
      await settle();
      expect(view.getByRole('combobox')).toBeDefined();
      expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
      // Chat's Search is the messages' search page, as it was.
      const chat = await renderApp(<Outlet />, {
        path: '/w/acme/inbox',
        api: serving(['chat', 'projects']),
      });
      expect(within(await railOf(chat)).getByRole('link', { name: 'Search' })).toBeDefined();
    });

    test('on a core screen the first door’s places are open, and no door is marked', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/settings/profile',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      expect(within(rail).getByRole('link', { name: 'Chat' }).getAttribute('aria-expanded')).toBe(
        'true',
      );
      expect(rail.querySelector('[aria-current]')).toBeNull();
      expect(rail.querySelector('[data-door-tint]')).toBeNull();
    });

    test('with projects alone, one door with its places, and the core’s Updates at the foot', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none',
        api: serving(['projects']),
      });
      const rail = await railOf(view);
      expect(linksOf(rail)).toEqual(['Projects', 'Overview', 'My work', 'No project', 'Updates']);
      expect(within(rail).getByRole('separator')).toBeDefined();
    });

    test('with chat alone, one door', async () => {
      const view = await renderApp(<Outlet />, { path: '/w/acme/inbox', api: serving(['chat']) });
      const rail = await railOf(view);
      expect(within(rail).getAllByRole('link', { name: /^(Chat|Projects)$/ })).toHaveLength(1);
      expect(within(rail).queryByRole('link', { name: 'Projects' })).toBeNull();
    });

    test('the door of the module whose screen is open is marked, and only it, with its current place', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/none',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      // The door is the section; the place under it is the page.
      expect(
        [...rail.querySelectorAll('[aria-current]')].map((link) => [
          link.textContent.trim(),
          link.getAttribute('aria-current'),
        ]),
      ).toEqual([
        ['Projects', 'true'],
        ['No project', 'page'],
      ]);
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
      // happy-dom lays nothing out: each door's group stands 48px under the one before it, as the rail draws them folded.
      const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
      Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
        configurable: true,
        get(this: HTMLElement): number {
          const parent = this.parentElement;
          if (parent === null) return 0;
          const stacked = [...parent.children].filter(
            (each) =>
              !each.hasAttribute('data-door-tint') &&
              !each.hasAttribute('data-rail-tray') &&
              !each.hasAttribute('data-rail-ghosts'),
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
        // Chat is the first door, at the top; Projects is the next one down. The tint is drawn on the current door.
        expect(tint()?.style.top).toBe('0px');
        await person().click(within(rail).getByRole('link', { name: 'Projects' }));
        await settle();
        expect(tint()?.style.top).toBe('48px');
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

    describe('a change of module, in 300 ms of token lengths (D-437)', () => {
      const LENGTHS = {
        '--duration-exit': '100ms',
        '--duration-page-delay': '50ms',
        '--duration-layout': '250ms',
        '--duration-module': '250ms',
        '--duration-arrive': '200ms',
        '--duration-calm': '100ms',
        '--space-2': '8px',
      } as const;

      interface Play {
        readonly what: string;
        readonly keyframes: Keyframe[];
        readonly delay: number;
        readonly duration: number;
      }

      /** Chat's places, then Projects chosen; what each part of the rail was asked to play. */
      const switchModule = async (
        reduce: boolean,
        then?: (rail: HTMLElement, plays: Play[]) => Promise<void>,
      ): Promise<{ plays: Play[]; rail: HTMLElement }> => {
        const plays: Play[] = [];
        const animate = spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (
          this: HTMLElement,
          keyframes,
          options,
        ) {
          const timing = options as KeyframeAnimationOptions;
          // The page has motion of its own on a change of module; what is asked here is the rail's.
          if (this.closest('[data-shell="rail"]') === null)
            return Object.assign(new EventTarget(), { cancel: (): void => undefined }) as Animation;
          const what = this.hasAttribute('data-rail-ghost')
            ? 'leaving'
            : this.hasAttribute('data-door-tint')
              ? 'tint'
              : this.hasAttribute('data-rail-tray')
                ? 'tray'
                : this.hasAttribute('data-rail-places')
                  ? 'arriving'
                  : (this.getAttribute('data-rail-group') ?? this.tagName);
          plays.push({
            what,
            keyframes: keyframes as Keyframe[],
            delay: timing.delay ?? 0,
            duration: Number(timing.duration),
          });
          return Object.assign(new EventTarget(), { cancel: (): void => undefined }) as Animation;
        });
        const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
        // Folded, each group stands 48px under the one before it; open, chat's holds 96px more.
        Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
          configurable: true,
          get(this: HTMLElement): number {
            if (!this.hasAttribute('data-rail-group')) return 0;
            const chatOpen =
              this.parentElement
                ?.querySelector('[data-rail-group="chat"] [data-rail-places]')
                ?.hasAttribute('hidden') === false;
            return this.dataset['railGroup'] === 'projects' ? (chatOpen ? 144 : 48) : 0;
          },
        });
        for (const [name, value] of Object.entries(LENGTHS))
          document.documentElement.style.setProperty(name, value);
        const matchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
        Object.defineProperty(window, 'matchMedia', {
          configurable: true,
          value: (query: string): Pick<MediaQueryList, 'matches'> & Record<string, unknown> => ({
            matches: reduce && query === '(prefers-reduced-motion: reduce)',
            addEventListener: (): void => undefined,
            removeEventListener: (): void => undefined,
          }),
        });
        try {
          const view = await renderApp(<Outlet />, {
            path: '/w/acme/inbox',
            api: serving(['chat', 'projects']),
          });
          const rail = await railOf(view);
          plays.length = 0;
          await person().click(within(rail).getByRole('link', { name: 'Projects' }));
          await settle();
          await then?.(rail, plays);
          return { plays, rail };
        } finally {
          animate.mockRestore();
          if (offsetTop !== undefined)
            Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
          for (const name of Object.keys(LENGTHS))
            document.documentElement.style.removeProperty(name);
          if (matchMedia === undefined) Reflect.deleteProperty(window, 'matchMedia');
          else Object.defineProperty(window, 'matchMedia', matchMedia);
        }
      };

      const end = (play: Play): number => play.delay + play.duration;

      test('what leaves lifts out first; the doors and the tint move up next; what arrives drops in last', async () => {
        const { plays, rail } = await switchModule(false);
        const of = (what: string): Play | undefined => plays.find((play) => play.what === what);
        // Chat's places leave as a copy that cannot be reached, upward, over the exit's 100 ms.
        expect(of('leaving')).toEqual({
          what: 'leaving',
          keyframes: [{ opacity: 0, transform: 'translateY(-8px)' }],
          delay: 0,
          duration: 100,
        });
        // The old tray under the old places, which paint over it.
        const [trayCopy, placesCopy] = [...rail.querySelectorAll('[data-rail-ghost]')];
        expect(trayCopy?.hasAttribute('data-rail-tray')).toBe(true);
        expect(placesCopy?.querySelectorAll('a').length).toBeGreaterThan(0);
        const ghost = placesCopy;
        expect(ghost?.hasAttribute('inert')).toBe(true);
        expect(ghost?.getAttribute('aria-hidden')).toBe('true');
        expect(ghost?.querySelector('[data-rove], [id]')).toBeNull();
        // Projects' door rises 96px to its new place, and the tint comes with it from Chat's door, after the page's 50 ms.
        expect(of('projects')).toMatchObject({
          keyframes: [{ transform: 'translateY(96px)' }, { transform: 'none' }],
          delay: 50,
          duration: 250,
        });
        expect(of('tint')).toMatchObject({
          keyframes: [{ transform: 'translateY(-48px)' }, { transform: 'none' }],
          delay: 50,
          duration: 250,
        });
        expect(of('tray')).toMatchObject({ delay: 50, duration: 250 });
        // Projects' places drop in once the old ones are gone.
        expect(of('arriving')).toEqual({
          what: 'arriving',
          keyframes: [
            { opacity: 0, transform: 'translateY(-8px)' },
            { transform: 'none', opacity: 1 },
          ],
          delay: 100,
          duration: 200,
        });
        expect(Math.max(...plays.map(end))).toBe(300);
      });

      test('a change that interrupts another starts from where things are drawn, not from where they would rest', async () => {
        const { rail } = await switchModule(false, async (inRail) => {
          // Projects' change is still running: its door 40px under its place, its places 4px over theirs and half in.
          const projects = inRail.querySelector<HTMLElement>('[data-rail-group="projects"]');
          const places = projects?.querySelector<HTMLElement>('[data-rail-places]');
          const tray = inRail.querySelector<HTMLElement>('[data-rail-tray]:not([data-rail-ghost])');
          projects?.style.setProperty('transform', 'matrix(1, 0, 0, 1, 0, 40)');
          tray?.style.setProperty('transform', 'matrix(1, 0, 0, 1, 0, 40)');
          // Folded away the places have no box, and a browser reads their transform as none: where their motion draws them
          // is read from the motion itself, halfway from 8px over their place.
          if (places)
            places.getAnimations = (): Animation[] => [
              {
                effect: {
                  getKeyframes: (): ComputedKeyframe[] => [
                    {
                      transform: 'translateY(-8px)',
                      offset: 0,
                      computedOffset: 0,
                      composite: 'auto',
                      easing: 'linear',
                    },
                    {
                      transform: 'none',
                      offset: 1,
                      computedOffset: 1,
                      composite: 'auto',
                      easing: 'linear',
                    },
                  ],
                  getComputedTiming: (): ComputedEffectTiming => ({ progress: 0.5 }),
                },
                commitStyles: (): void => undefined,
                cancel: (): void => undefined,
              } as unknown as Animation,
            ];
          places?.style.setProperty('opacity', '0.5');
          await person().click(within(inRail).getByRole('link', { name: 'Chat' }));
          await settle();
        });
        // What leaves now is Projects', copied where it is drawn: its places at 48 + 40 − 4, its tray at 48 + 40.
        const [trayCopy, placesCopy, ...more] = [
          ...rail.querySelectorAll<HTMLElement>('[data-rail-ghost]'),
        ];
        expect(more).toEqual([]);
        expect(trayCopy?.style.top).toBe('88px');
        expect(placesCopy?.style.top).toBe('84px');
        expect(placesCopy?.style.opacity).toBe('0.5');
      });

      test('a change turned back before it is done carries on from what is drawn: what was leaving comes back from there', async () => {
        const { plays, rail } = await switchModule(false, async (inRail, asked) => {
          // 50 ms in: Chat's copies are half gone, its places 3px up; then Chat is chosen again.
          const [trayCopy, placesCopy] = [
            ...inRail.querySelectorAll<HTMLElement>('[data-rail-ghost]'),
          ];
          trayCopy?.style.setProperty('opacity', '0.59');
          placesCopy?.style.setProperty('opacity', '0.59');
          placesCopy?.style.setProperty('transform', 'matrix(1, 0, 0, 1, 0, -3)');
          asked.length = 0;
          await person().click(within(inRail).getByRole('link', { name: 'Chat' }));
          await settle();
        });
        // Chat's own places take over from their copy where it is drawn, at once: no frame where they are gone.
        expect(plays.find((play) => play.what === 'arriving')).toEqual({
          what: 'arriving',
          keyframes: [
            { opacity: 0.59, transform: 'translateY(-3px)' },
            { transform: 'none', opacity: 1 },
          ],
          delay: 0,
          duration: 200,
        });
        expect(plays.find((play) => play.what === 'tray')?.keyframes[0]).toMatchObject({
          opacity: 0.59,
        });
        // Only Projects' copies leave; Chat's are gone, its places being drawn again.
        const copies = [...rail.querySelectorAll<HTMLElement>('[data-rail-ghost]')];
        expect(copies).toHaveLength(2);
        expect(copies.every((copy) => copy.dataset['railGhost'] === 'projects')).toBe(true);
      });

      test('under reduced motion nothing slides: what leaves and what arrives fade over 100 ms, the doors and tint jump', async () => {
        const { plays } = await switchModule(true);
        // The old places and their tray fade out where they were, the new tray and places fade in at theirs.
        expect(plays.map((play) => play.what).sort()).toEqual([
          'arriving',
          'leaving',
          'leaving',
          'tray',
        ]);
        for (const play of plays) {
          expect(play.duration).toBe(100);
          expect(play.delay).toBe(0);
          for (const frame of play.keyframes) expect(frame['transform'] ?? 'none').toBe('none');
        }
      });
    });

    test('exactly one place on the screen is the current page: the rail’s, the sidebar no longer lists it (D-437)', async () => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/mine',
        api: serving(['chat', 'projects']),
      });
      const rail = await railOf(view);
      await view.findByRole('navigation', { name: 'Projects' });
      const pages = [...document.querySelectorAll('[aria-current="page"]')];
      expect(pages).toHaveLength(1);
      expect(rail.contains(pages[0] ?? null)).toBe(true);
      expect(pages[0]?.textContent).toMatch(/^My work/);
      // The door is the section the page is in.
      expect(
        within(rail).getByRole('link', { name: 'Projects' }).getAttribute('aria-current'),
      ).toBe('true');
      const sidebar = view.getByRole('navigation', { name: 'Projects' });
      expect(
        within(sidebar).queryByRole('link', { name: /^(Overview|My work|No project)/ }),
      ).toBeNull();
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
  const nameOf = (element: Element | null): string =>
    element?.getAttribute('aria-label') ?? element?.textContent.trim().replace(/\d+$/, '') ?? '';

  test('the rail is one Tab stop: it enters on the current place, ↑ ↓ Home End walk it, Tab leaves it (D-437)', async () => {
    const view = await open(aSignedInApi(), '/w/acme/saved');
    const rail = places(view);
    // Exactly one of the rail's controls is in the Tab order: the current place.
    const stops = [...rail.querySelectorAll<HTMLElement>('a, button')].filter(
      (each) => each.tabIndex === 0,
    );
    expect(stops.map(nameOf)).toEqual(['Saved']);
    act(() => {
      stops[0]?.focus();
    });
    const walked: string[] = [];
    for (const key of [
      '{ArrowDown}',
      '{ArrowDown}',
      '{ArrowDown}',
      '{ArrowDown}',
      '{Home}',
      '{ArrowUp}',
    ]) {
      await person().keyboard(key);
      walked.push(nameOf(document.activeElement));
    }
    expect(walked).toEqual([
      'Inbox',
      'Mentions',
      expect.stringMatching(/^Account: Dogancan @dogancan/) as unknown as string,
      // The end stops the walk; the person's menu does not open on the arrow.
      expect.stringMatching(/^Account: Dogancan @dogancan/) as unknown as string,
      'Chat',
      'Chat',
    ]);
    expect(view.queryByRole('menu')).toBeNull();
    await person().keyboard('{End}');
    expect(nameOf(document.activeElement)).toMatch(/^Account: Dogancan/);
  });

  test('a module changed under focus on its places moves focus to its door, not to the page’s body', async () => {
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/search',
      api: aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
      }),
    });
    await settle();
    const rail = places(view);
    await person().click(within(rail).getByRole('link', { name: 'Projects' }));
    await settle();
    act(() => {
      within(rail).getByRole('link', { name: 'Overview' }).focus();
    });
    act(() => {
      view.world.history.back();
    });
    await settle();
    expectFocusOn(within(rail).getByRole('link', { name: 'Projects' }));
    expect(within(rail).getByRole('link', { name: 'Projects' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  test('Tab runs from the rail’s one stop to the sidebar from the workspace’s name', async () => {
    const view = await open();
    act(() => {
      within(places(view)).getByRole('link', { name: 'Chat' }).focus();
    });
    const names: string[] = [];
    for (let step = 0; step < 4; step++) {
      await person().tab();
      names.push(nameOf(document.activeElement));
    }
    expect(names).toEqual([
      // The name, then what the button does; the workspace's mark is the rail's picture, not part of it.
      expect.stringMatching(/^acme-eng.* Switch workspace$/) as unknown as string,
      // The shell's own control in every module's band (left menu v1, decision 7).
      'Hide sidebar',
      // Beside the name, before the jump field: the person's own arrangement of the column (D-195).
      'Sidebar options',
      expect.stringMatching(/^Jump to…/) as unknown as string,
    ]);
  });

  test('the rail passes the accessibility audit, in chat and with Projects’ places open', async () => {
    const view = await open();
    await expectNoAxeViolations(places(view));
    view.unmount();
    const projects = await open(
      aSignedInApi({
        me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 3, myOpenCount: 2 }),
      }),
      '/w/acme/projects/mine',
    );
    await within(places(projects)).findByText('2');
    await expectNoAxeViolations(places(projects));
  });
});
