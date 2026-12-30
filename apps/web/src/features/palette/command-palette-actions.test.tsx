/**
 * The palette's item actions (D-420), from the palette's side: a module's first group under its subject's heading, an action off
 * with its reason said once, Move to… going on to a second list and back on Backspace or Escape, an action that opens a field run
 * once the palette has gone, the focus given back to where it came from, and the current option kept by identity while a late
 * source adds rows above it (#1795). A place is played by a component publishing as a List does (`usePaletteActions`).
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { useState } from 'react';
import type { FindHit, ProjectOverview } from '@purlay/types';
import type { Api } from '../../data/api';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { ALICE, BOB, ME, WHEN, aSession, aSignedInApi, NO_PROFILE } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import type { ItemAction, ItemActionId } from '../projects/item-actions';
import { usePaletteActions, type ActionGroup, type PaletteAsk } from '../projects/palette-actions';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { Toaster } from '../../ui/toast';
import { CommandPalette } from './command-palette';
import type { PaletteItem } from './rank';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const action = (id: ItemActionId, label: string, over: Partial<ItemAction> = {}): ItemAction => ({
  id,
  group: 'item',
  label,
  glyph: 'check',
  shortcut: null,
  state: { on: true },
  afterClose: false,
  danger: false,
  copy: false,
  run: () => undefined,
  ...over,
});

const group = (over: Partial<ActionGroup> = {}): ActionGroup => ({
  id: 'item:7',
  heading: 'Actions for KMY-7',
  weight: 3,
  found: false,
  itemIds: ['7'],
  actions: [],
  steps: {},
  ...over,
});

const Publisher = ({
  groups,
}: {
  readonly groups: (ask: PaletteAsk) => readonly ActionGroup[];
}): null => {
  usePaletteActions(groups);
  return null;
};

const Harness = ({
  groups,
  closed,
}: {
  readonly groups: (ask: PaletteAsk) => readonly ActionGroup[];
  readonly closed: boolean[];
}): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(true);
  return (
    <>
      {shown ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
        >
          KMY-7 row
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => {
          setShown(false);
        }}
      >
        take the row away
      </button>
      <input aria-label="elsewhere" />
      <Toaster dismissLabel="Close" />
      <Publisher groups={groups} />
      <CommandPalette
        open={open}
        onOpenChange={(next) => {
          closed.push(next);
          setOpen(next);
        }}
      />
    </>
  );
};

const members = (): Awaited<ReturnType<Api['members']>> => [
  { user: ME, role: 'owner', joinedAt: WHEN, profile: NO_PROFILE },
  { user: ALICE, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
  { user: BOB, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
];

const NO_OVERVIEW: ProjectOverview = { rows: [], noProjectCount: 0, myOpenCount: 0 };

const apiWith = (over: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    members: () => Promise.resolve(members()),
    channels: () => Promise.resolve([]),
    find: () => Promise.resolve({ groups: [], skipped: [], partial: false }),
    projectOverview: () => Promise.resolve(NO_OVERVIEW),
    ...over,
  });

/** What a screen reader gets from a row: its text without what is hidden from it. */
const spoken = (node: Element | null): string => {
  if (node === null) return '';
  const copy = node.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent;
};

const mount = async (
  groups: (ask: PaletteAsk) => readonly ActionGroup[],
  api: Api = apiWith(),
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly input: () => HTMLInputElement;
  readonly options: () => string[];
  readonly selected: () => string;
  readonly closed: boolean[];
  readonly open: () => Promise<void>;
}> => {
  const closed: boolean[] = [];
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <Harness groups={groups} closed={closed} />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api, path: '/w/acme/projects' },
  );
  await settle();
  const input = (): HTMLInputElement => view.getByRole('combobox') as HTMLInputElement;
  return {
    view,
    input,
    options: () => view.queryAllByRole('option').map(spoken),
    selected: () =>
      spoken(document.getElementById(input().getAttribute('aria-activedescendant') ?? '')),
    closed,
    open: async (): Promise<void> => {
      await person().click(view.getByRole('button', { name: 'KMY-7 row' }));
      await settle();
    },
  };
};

describe('the item in focus', () => {
  test('its actions are the first group, under its heading, the first of them current; the place is asked with what had the focus', async () => {
    const asked: (Element | null)[] = [];
    const palette = await mount((ask) => {
      asked.push(ask.from);
      return [
        group({
          actions: [
            action('open', 'Open', { shortcut: '↵' }),
            action('assign-me', 'Assign to me', { shortcut: 'I' }),
            action('copy-id', 'Copy ID'),
          ],
        }),
      ];
    });
    await palette.open();
    // The module's source is loaded with the palette, from its own chunk: the group arrives a moment after it opens.
    await palette.view.findByText('Actions for KMY-7');
    const first = palette.view.getAllByRole('group')[0];
    expect(first?.getAttribute('aria-labelledby')).not.toBeNull();
    expect(document.getElementById(first?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
      'Actions for KMY-7',
    );
    expect(palette.options().slice(0, 3)).toEqual(['Open', 'Assign to me', 'Copy ID']);
    expect(palette.selected()).toBe('Open');
    // The foot says what Enter does to the current row: Open opens, an action runs.
    expect(palette.view.getByText('open')).toBeDefined();
    await person().keyboard('{ArrowDown}');
    expect(palette.view.getByText('run')).toBeDefined();
    expect(palette.view.queryByText('open')).toBeNull();
    // Its key is printed as a cap at its end, never read as part of its name.
    expect(palette.view.getAllByRole('option')[1]?.querySelector('kbd')?.textContent).toBe('I');
    // The page under the open palette is hidden from assistive technology, each part by itself (the toasts are not, D-494), so the
    // row has no name there: it is found by its words.
    expect(asked.at(-1)).toBe(palette.view.getByText('KMY-7 row', { selector: 'button' }));
  });

  test('typing narrows the actions as it narrows everything else', async () => {
    const palette = await mount(() => [
      group({ actions: [action('open', 'Open'), action('copy-id', 'Copy ID')] }),
    ]);
    await palette.open();
    await person().type(palette.input(), 'copy');
    await settle();
    expect(palette.options()[0]).toBe('Copy ID');
    expect(palette.options()).not.toContain('Open');
  });

  test('Enter runs the action, closes the palette and gives the focus back to the row', async () => {
    const ran: string[] = [];
    const palette = await mount(() => [
      group({ actions: [action('copy-id', 'Copy ID', { run: () => ran.push('copy') })] }),
    ]);
    await palette.open();
    await person().keyboard('{Enter}');
    await settle();
    expect(ran).toEqual(['copy']);
    expect(palette.closed).toEqual([false]);
    expectFocusOn(palette.view.getByRole('button', { name: 'KMY-7 row' }));
  });

  test('what an action put the focus on keeps it, and a row gone meanwhile takes nothing', async () => {
    const elsewhere = await mount(() => [
      group({
        actions: [
          action('delete', 'Delete', {
            run: () => {
              // As Delete's question takes the focus into its dialog.
              document.querySelector<HTMLInputElement>('input[aria-label="elsewhere"]')?.focus();
            },
          }),
        ],
      }),
    ]);
    await elsewhere.open();
    await person().keyboard('{Enter}');
    await settle();
    expectFocusOn(elsewhere.view.getByRole('textbox', { name: 'elsewhere' }));
    elsewhere.view.unmount();

    const gone = await mount(() => [
      group({
        actions: [
          action('mark-done', 'Mark done', {
            run: () => {
              // As a row done is drawn elsewhere: the element the palette came from is gone.
              fireEvent.click(gone.view.getByRole('button', { name: 'take the row away' }));
            },
          }),
        ],
      }),
    ]);
    await gone.open();
    await person().keyboard('{Enter}');
    await settle();
    expect(gone.view.queryByRole('button', { name: 'KMY-7 row' })).toBeNull();
    expect(gone.closed).toEqual([false]);
  });

  test('an action that opens a field runs once the palette has gone, and the focus is not taken back from it', async () => {
    const order: string[] = [];
    const palette = await mount(() => [
      group({
        actions: [
          action('change-due', 'Change due date', {
            afterClose: true,
            run: () => {
              order.push(palette.view.queryByRole('dialog') === null ? 'after' : 'during');
              document.querySelector<HTMLInputElement>('input[aria-label="elsewhere"]')?.focus();
            },
          }),
        ],
      }),
    ]);
    await palette.open();
    await person().keyboard('{Enter}');
    await settle();
    expect(order).toEqual(['after']);
    expectFocusOn(palette.view.getByRole('textbox', { name: 'elsewhere' }));
  });

  test('an action that fails once the palette has gone says so in a toast, in the words the palette would have used', async () => {
    const palette = await mount(() => [
      group({
        actions: [
          action('copy-id', 'Copy ID', {
            run: () => {
              throw new Error('the clipboard said no');
            },
          }),
        ],
      }),
    ]);
    await palette.open();
    await person().keyboard('{Enter}');
    await settle();
    expect(palette.closed).toEqual([false]);
    expect(await palette.view.findByText(/^That did not open\./)).toBeDefined();
  });
});

describe('an action that is off', () => {
  const refusal = 'Sorted by due date: Move up changes nothing';
  const offGroup = (ran: string[]): ActionGroup =>
    group({
      actions: [
        action('assign-me', 'Assign to me', {
          state: { on: false, reason: 'Already assigned to you' },
          run: () => ran.push('assign'),
        }),
        action('copy-id', 'Copy ID'),
        action('move-up', 'Move up', { state: { on: false, reason: refusal } }),
        action('move-down', 'Move down', { state: { on: false, reason: refusal } }),
        action('add-sub-item', 'Add sub-item', { state: { on: false, reason: null } }),
        action('delete', 'Delete', { danger: true }),
      ],
    });

  test('is shown with its reason, reached by the arrows, and does nothing when chosen', async () => {
    const ran: string[] = [];
    const palette = await mount(() => [offGroup(ran)]);
    await palette.open();
    const [assign] = palette.view.getAllByRole('option');
    expect(assign?.getAttribute('aria-disabled')).toBe('true');
    expect(palette.selected()).toBe('Assign to meAlready assigned to you');
    await person().keyboard('{Enter}');
    if (assign !== undefined) await person().click(assign);
    await settle();
    expect(ran).toEqual([]);
    expect(palette.closed).toEqual([]);
    await expectNoAxeViolations(palette.view.getByRole('dialog'));
  });

  test('two off for one reason say it once, on the last, as a menu’s note does; each still names it for a screen reader', async () => {
    const palette = await mount(() => [offGroup([])]);
    await palette.open();
    const options = palette.view.getAllByRole('option');
    const seen = (option: Element | undefined): number =>
      [...(option?.querySelectorAll('span') ?? [])].filter(
        (span) => span.textContent === refusal && span.style.position !== 'absolute',
      ).length;
    expect(seen(options[2])).toBe(0);
    expect(seen(options[3])).toBe(1);
    expect(spoken(options[2] ?? null)).toBe(`Move up${refusal}`);
    expect(spoken(options[3] ?? null)).toBe(`Move down${refusal}`);
  });

  test('one off with nothing to say is passed by, as a menu passes it', async () => {
    const palette = await mount(() => [offGroup([])]);
    await palette.open();
    await person().keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(palette.selected()).toBe('Delete');
    await person().keyboard('{ArrowUp}');
    expect(palette.selected()).toBe(`Move down${refusal}`);
  });
});

describe('a second step', () => {
  const choice = (
    id: string,
    label: string,
    run: () => void,
    over: Partial<PaletteItem> = {},
  ): PaletteItem => ({
    id,
    group: 'actions',
    section: { id: 'step', label: 'Move to stage…' },
    label,
    glyph: 'confirm',
    recency: '',
    run,
    ...over,
  });
  const stepped = (moved: string[]): ActionGroup =>
    group({
      actions: [action('copy-id', 'Copy ID'), action('move-to-place', 'Move to stage…')],
      steps: {
        'move-to-place': {
          title: 'Move to stage…',
          subject: 'KMY-7',
          items: () => [
            choice('place:out', 'No stage', () => moved.push('out'), { checked: true }),
            choice('place:design', 'Design', () => moved.push('design'), { hint: 'KMY-2' }),
            choice('place:launch', 'Launch', () => moved.push('launch'), { hint: 'KMY-3' }),
          ],
        },
      },
    });

  test('goes on to the choices, names what it acts on and says how many there are', async () => {
    const palette = await mount(() => [stepped([])]);
    await palette.open();
    await person().keyboard('{ArrowDown}');
    // Enter opens the second step: the foot says open, not run.
    expect(palette.view.getByText('open')).toBeDefined();
    await person().keyboard('{Enter}');
    await settle();
    expect(palette.closed).toEqual([]);
    expect(palette.options()).toEqual(['No stage', 'DesignKMY-2', 'LaunchKMY-3']);
    expect(palette.input().getAttribute('placeholder')).toBe('Move to stage…');
    expect(palette.input().getAttribute('aria-label')).toBe('Move to stage…');
    expect(palette.view.getByText('KMY-7')).toBeDefined();
    // The choice in use is said as checked, the rest not.
    expect(
      palette.view.getAllByRole('option').map((option) => option.getAttribute('aria-checked')),
    ).toEqual(['true', null, null]);
    expect(within(palette.view.getByRole('dialog')).getByRole('status').textContent).toBe(
      'Move to stage: 3 choices',
    );
    // The dialog says what this list is for, not what the first one was.
    const about = palette.view.getByRole('dialog').getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(about)?.textContent).toBe(
      'KMY-7, Move to stage: type to narrow the choices, press Enter to choose. Esc goes back.',
    );
    expect(palette.view.getByText('back')).toBeDefined();
    // Enter chooses here: the foot says so.
    expect(palette.view.getByText('choose')).toBeDefined();
    await expectNoAxeViolations(palette.view.getByRole('dialog'));
  });

  test('typing narrows the choices; Enter takes one, which runs the move and closes', async () => {
    const moved: string[] = [];
    const palette = await mount(() => [stepped(moved)]);
    await palette.open();
    await person().keyboard('{ArrowDown}{Enter}');
    await person().type(palette.input(), 'lau');
    await settle();
    expect(palette.options()).toEqual(['LaunchKMY-3']);
    await person().keyboard('{Enter}');
    await settle();
    expect(moved).toEqual(['launch']);
    expect(palette.closed).toEqual([false]);
  });

  test('words that match no choice say so', async () => {
    const palette = await mount(() => [stepped([])]);
    await palette.open();
    await person().keyboard('{ArrowDown}{Enter}');
    await person().type(palette.input(), 'zzz');
    await settle();
    expect(palette.view.getAllByText('No choice matches “zzz”').length).toBeGreaterThan(0);
  });

  test('Backspace on an empty field steps back to the action that opened it, the words typed before it back', async () => {
    const palette = await mount(() => [stepped([])]);
    await palette.open();
    await person().type(palette.input(), 'move');
    await person().keyboard('{Enter}');
    await person().type(palette.input(), 'd');
    await person().keyboard('{Backspace}');
    // The first Backspace takes the letter; the second, on nothing, steps back.
    expect(palette.options()).toContain('No stage');
    await person().keyboard('{Backspace}');
    await settle();
    expect(palette.input().value).toBe('move');
    expect(palette.selected()).toBe('Move to stage…');
  });

  test('Escape steps back first, and closes the palette only from the first list', async () => {
    const palette = await mount(() => [stepped([])]);
    await palette.open();
    await person().keyboard('{ArrowDown}{Enter}');
    await person().keyboard('{Escape}');
    await settle();
    expect(palette.closed).toEqual([]);
    expect(palette.options()).toContain('Copy ID');
    // Back on the action that opened the step, not on the first row.
    expect(palette.selected()).toBe('Move to stage…');
    await person().keyboard('{Escape}');
    await settle();
    expect(palette.closed).toEqual([false]);
    expectFocusOn(palette.view.getByRole('button', { name: 'KMY-7 row' }));
  });

  test('Back, for a finger with no Escape, steps back and leaves the focus in the field', async () => {
    const palette = await mount(() => [stepped([])]);
    await palette.open();
    await person().keyboard('{ArrowDown}{Enter}');
    await person().click(palette.view.getByRole('button', { name: 'Back' }));
    await settle();
    expect(palette.options()).toContain('Copy ID');
    expectFocusOn(palette.input());
  });
});

describe('a group found by its key', () => {
  test('is shown whatever else the words match', async () => {
    const palette = await mount((ask) =>
      ask.query === '7'
        ? [
            group({
              id: 'found:7',
              found: true,
              actions: [action('open', 'Open'), action('copy-id', 'Copy ID')],
              hints: { open: 'Fix the login' },
            }),
          ]
        : [],
    );
    await palette.open();
    await person().type(palette.input(), '7');
    await settle();
    expect(palette.options().slice(0, 2)).toEqual(['OpenFix the login', 'Copy ID']);
  });

  test('the find’s hit of that same item is not offered a second time; another item it found still is', async () => {
    const ITEM = '00000000-0000-4000-8000-0000000000b7';
    const OTHER = '00000000-0000-4000-8000-0000000000b8';
    const hit = (id: string, title: string, key: string): FindHit => ({
      id,
      title,
      excerpt: null,
      at: WHEN,
      target: { type: 'work_item', itemId: id },
      key,
    });
    const api = apiWith({
      find: () =>
        Promise.resolve({
          groups: [
            {
              source: 'work_items',
              hits: [hit(ITEM, 'Fix the login', 'KMY-7'), hit(OTHER, 'Fix the logout', 'KMY-70')],
              more: false,
            },
          ],
          skipped: [],
          partial: false,
        }),
    });
    const palette = await mount(
      (ask) =>
        ask.query === 'KMY-7'
          ? [
              group({
                id: `found:${ITEM}`,
                found: true,
                itemIds: [ITEM],
                actions: [action('open', 'Open'), action('copy-id', 'Copy ID')],
                hints: { open: 'Fix the login' },
              }),
            ]
          : [],
      api,
    );
    await palette.open();
    await person().type(palette.input(), 'KMY-7');
    // The find answers once the typing rests: the other item it found is drawn, the same one is not.
    expect(await palette.view.findByRole('option', { name: /Fix the logout/ })).toBeDefined();
    const shown = palette.options();
    expect(shown.filter((option) => option.includes('Fix the login'))).toEqual([
      'OpenFix the login',
    ]);
  });
});

describe('a place that changes while the palette is open', () => {
  test('is asked again: an item gone from it takes its actions out of the palette', async () => {
    let offered = true;
    const palette = await mount(() =>
      offered ? [group({ actions: [action('copy-id', 'Copy ID')] })] : [],
    );
    await palette.open();
    expect(palette.options()).toContain('Copy ID');
    // The place draws anew without the item (here: any render of it), with the palette still open.
    offered = false;
    fireEvent.click(palette.view.getByText('take the row away', { selector: 'button' }));
    await settle();
    expect(palette.options()).not.toContain('Copy ID');
  });
});

describe('a module whose palette rows fail to draw', () => {
  test('takes its rows out of the palette, so none of them is offered or holds the current option', async () => {
    const palette = await mount((ask) => {
      if (ask.query === 'copy i') throw new Error('the place broke');
      return [group({ actions: [action('copy-id', 'Copy ID')] })];
    });
    await palette.open();
    await person().type(palette.input(), 'copy ');
    await settle();
    expect(palette.options()).toContain('Copy ID');
    await person().type(palette.input(), 'i');
    await settle();
    expect(palette.options()).not.toContain('Copy ID');
  });
});

describe('the current option is kept by what it is, not where it stands (#1795)', () => {
  test('a source that answers late, above it, does not move Enter onto its row', async () => {
    let answer: (overview: ProjectOverview) => void = () => undefined;
    const opened: string[] = [];
    const api = apiWith({
      projectOverview: () =>
        new Promise<ProjectOverview>((resolve) => {
          answer = resolve;
        }),
      openDirectMessage: (_workspaceId, userId) => {
        opened.push(userId);
        return Promise.reject(new Error('stop here'));
      },
    });
    const palette = await mount(() => [], api);
    await palette.open();
    await person().type(palette.input(), 'alice');
    await settle();
    expect(palette.selected()).toContain('alice');
    // A project of the same letters arrives: Projects is drawn above People.
    await act(async () => {
      answer({
        ...NO_OVERVIEW,
        rows: [
          { projectId: '00000000-0000-4000-8000-0000000000a1', name: 'Alice launch' },
        ] as unknown as ProjectOverview['rows'],
      });
      await Promise.resolve();
    });
    await settle();
    expect(palette.options()[0]).toBe('Alice launch');
    expect(palette.selected()).toContain('alice');
    await person().keyboard('{ArrowDown}{ArrowUp}{Enter}');
    await settle();
    expect(opened).toEqual([ALICE.id]);
  });

  test('a row is not pinned while a module still shows what it made for the words before: an item its key finds leads', async () => {
    const api = apiWith({
      projectOverview: () =>
        Promise.resolve({
          ...NO_OVERVIEW,
          rows: [
            { projectId: '00000000-0000-4000-8000-0000000000a2', name: 'KMY-7 hazırlık' },
          ] as unknown as ProjectOverview['rows'],
        }),
    });
    const palette = await mount(
      (ask) =>
        ask.query === 'KMY-7'
          ? [
              group({
                id: 'found:7',
                found: true,
                actions: [action('open', 'Open'), action('copy-id', 'Copy ID')],
                hints: { open: 'Fix the login' },
              }),
            ]
          : [],
      api,
    );
    await palette.open();
    await person().type(palette.input(), 'KMY-7');
    await settle();
    // The project of the same letters is drawn a moment before the item the key finds, and does not keep Enter.
    expect(palette.options()[0]).toBe('OpenFix the login');
    expect(palette.selected()).toBe('OpenFix the login');
  });
});
