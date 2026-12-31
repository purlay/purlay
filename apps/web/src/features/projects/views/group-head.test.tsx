/**
 * A group's heading in the List as a person and a screen reader meet it (D-445): its pill and count, what its work comes to
 * (the share done, the late ones, the estimate), the chevron that folds it by pointer, the held copy under the column heads,
 * a phone's heading off the band, and the sentence a screen reader reads for its row.
 */
import { describe, expect, mock, test } from 'bun:test';
import {
  fireEvent,
  render,
  within,
  type BoundFunctions,
  type queries,
} from '@testing-library/react';
import type { ProjectDetail } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider, useI18n } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { DoneBar, GroupCell, groupSpoken } from './group-head';
import type { GroupLine } from './group-lines';

installDom();

const work = {
  project: {
    statuses: [
      {
        id: 'todo',
        name: 'To do',
        position: 0,
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
      },
    ],
  } as unknown as ProjectDetail,
  members: [
    {
      user: { id: 'ada', username: 'ada', displayName: 'Ada Yıldız', avatarUrl: null },
      role: 'member' as const,
      joinedAt: '2026-11-01T09:00:00.000Z',
      profile: { title: null, timeZone: null, status: null },
    },
  ],
};

/** A group's heading with no summary, as a due group's and the plan's loose heading are. */
const aBareGroup = (over: Partial<GroupLine> = {}): GroupLine => ({
  kind: 'group',
  key: 'group:todo',
  fold: 'todo',
  level: 1,
  title: 'To do',
  count: 3,
  hue: 'neutral',
  mark: null,
  expanded: true,
  ...over,
});

const aGroup = (over: Partial<GroupLine> = {}): GroupLine =>
  aBareGroup({ summary: { overdue: 2, estimateMinutes: 29 * 60, doneShare: 17 }, ...over });

const ports = {
  storage: memoryStorage(),
  languages: ['en'],
  load: (): Promise<typeof en> => Promise.resolve(en),
  target: { setAttribute: (): void => undefined },
};

type Cell = Partial<React.ComponentProps<typeof GroupCell>>;

/** A heading drawn, its queries kept to its own box: a test draws several. */
type Drawn = BoundFunctions<typeof queries> & { readonly container: HTMLElement };

const drawn = async (line: GroupLine, over: Cell = {}): Promise<Drawn> => {
  const { container } = render(
    <I18nProvider ports={ports}>
      <GroupCell
        line={line}
        work={work}
        span={5}
        band
        first={false}
        airy={false}
        onToggle={() => undefined}
        {...over}
      />
    </I18nProvider>,
  );
  const view = within(container);
  await view.findByText(line.title);
  return { ...view, container };
};

const pillOf = (view: Drawn): HTMLElement => {
  const pill = view.container.querySelector<HTMLElement>('[data-group-pill]');
  if (pill === null) throw new Error('no group pill');
  return pill;
};

describe('the bar of a share done', () => {
  const fill = (share: number, props: { wide?: boolean; accent?: boolean } = {}): HTMLElement => {
    const { container } = render(<DoneBar share={share} {...props} />);
    const meter = container.querySelector<HTMLElement>('[data-meter]');
    if (meter === null) throw new Error('no meter');
    return meter;
  };

  test('is kept from a screen reader and fills as much as is done', () => {
    const { container } = render(<DoneBar share={40} />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector<HTMLElement>('[data-meter]')?.style.width).toBe('40%');
  });

  test('is grey while partly done and green once all is done', () => {
    expect(fill(99).className).toContain('bg-ink-tertiary');
    expect(fill(100).className).toContain('bg-pill-green-ink');
  });

  test('a phone’s stage heading keeps its accent bar, green at the end as before', () => {
    expect(fill(50, { accent: true }).className).toContain('bg-accent');
    expect(fill(100, { accent: true }).className).toContain('bg-pill-green-dot');
  });

  test('is 48 px beside a group’s pill and wider beside a stage’s', () => {
    const narrow = render(<DoneBar share={10} />).container.firstElementChild;
    const wide = render(<DoneBar share={10} wide />).container.firstElementChild;
    expect(narrow?.className).toContain('w-12');
    expect(wide?.className).not.toContain('w-12');
  });
});

describe('what a screen reader reads for a group’s row', () => {
  const spoken = async (line: GroupLine): Promise<string> => {
    const Reader = (): React.JSX.Element => {
      const { t, format } = useI18n();
      return <p data-spoken="">{groupSpoken(line, t, format.percent)}</p>;
    };
    const { container } = render(
      <I18nProvider ports={ports}>
        <Reader />
      </I18nProvider>,
    );
    const view = within(container);
    // The catalogue arrives after the first draw: the words are read once they are in it.
    await view.findByText(/items?/);
    return container.querySelector('[data-spoken]')?.textContent ?? '';
  };

  test('says its name, its items, how many are late, its estimate and its share done', async () => {
    expect(await spoken(aGroup())).toBe('To do, 3 items, 2 late, 29h estimated, 17% done');
  });

  test('leaves out what is nothing: no late, no estimate, a status’s share that is not told', async () => {
    expect(
      await spoken(aGroup({ summary: { overdue: 0, estimateMinutes: 0, doneShare: null } })),
    ).toBe('To do, 3 items');
  });

  test('says its name and items alone when it has no summary, as a due group’s heading', async () => {
    expect(await spoken(aBareGroup())).toBe('To do, 3 items');
  });
});

describe('a group’s heading cell', () => {
  test('at a desk is a grid cell on the band spanning the columns, with its pill, count and numbers', async () => {
    const view = await drawn(aGroup());
    const cell = view.getByRole('gridcell');
    expect(cell.getAttribute('aria-colspan')).toBe('5');
    expect(cell.hasAttribute('data-head-band')).toBe(true);
    expect(pillOf(view).textContent).toBe('To do3');
    expect(view.getByText('17% done')).toBeDefined();
    expect(view.getByText('2 late')).toBeDefined();
    expect(view.getByText('29h estimated')).toBeDefined();
    expect(view.container.querySelector<HTMLElement>('[data-meter]')?.style.width).toBe('17%');
  });

  test('says nothing of the numbers it has none of', async () => {
    const view = await drawn(
      aGroup({ summary: { overdue: 0, estimateMinutes: 0, doneShare: null } }),
    );
    expect(view.queryByText(/done|late|estimated/)).toBeNull();
    expect(view.container.querySelector('[data-meter]')).toBeNull();
    const bare = await drawn(aBareGroup({ title: 'Overdue' }));
    expect(bare.queryByText(/late|estimated/)).toBeNull();
  });

  test('its chevron turns when the group is folded', async () => {
    const open = await drawn(aGroup());
    const folded = await drawn(aGroup({ title: 'Folded', expanded: false }));
    const turn = (view: Drawn): string | undefined =>
      view.container.querySelector('button svg')?.getAttribute('style') ?? undefined;
    expect(turn(open)).toBeUndefined();
    expect(turn(folded)).toBeDefined();
  });

  test('its chevron folds an open group and opens a folded one, without a second toggle from the row', async () => {
    const onToggle = mock(() => undefined);
    const onRow = mock(() => undefined);
    const open = await drawn(aGroup(), { onToggle });
    // The row folds on a click of its own, and sits above the chevron: the click must not rise to it.
    document.body.addEventListener('click', onRow);
    fireEvent.click(open.getByRole('button'));
    expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ fold: 'todo' }), false);
    const folded = await drawn(aGroup({ title: 'Folded', expanded: false }), { onToggle });
    fireEvent.click(folded.getByRole('button'));
    expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Folded' }), true);
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onRow).not.toHaveBeenCalled();
    document.body.removeEventListener('click', onRow);
  });

  test('its chevron is no stop of the keyboard and a press on it does not take the focus', async () => {
    const view = await drawn(aGroup());
    const chevron = view.getByRole('button');
    expect(chevron.getAttribute('tabindex')).toBe('-1');
    // preventDefault on mousedown is what leaves the focus where it was: fireEvent says false when it was prevented.
    expect(fireEvent.mouseDown(chevron)).toBe(false);
  });

  test('the held copy is no grid cell and no band of its own', async () => {
    const view = await drawn(aGroup(), { held: true });
    expect(view.queryByRole('gridcell')).toBeNull();
    expect(view.container.querySelector('[data-head-band]')).toBeNull();
    expect(pillOf(view).textContent).toBe('To do3');
  });

  test('a phone’s heading stays off the band, with no columns to span, and hides the stats that need room', async () => {
    const view = await drawn(aGroup(), { band: false, span: undefined, airy: true });
    const cell = view.getByRole('gridcell');
    expect(cell.hasAttribute('data-head-band')).toBe(false);
    expect(cell.hasAttribute('aria-colspan')).toBe(false);
    // The share and the estimate are left to the desk; the late ones stay.
    expect(view.getByText('17% done').closest('span')?.className).toContain('max-phone:hidden');
    expect(view.getByText('29h estimated').className).toContain('max-phone:hidden');
    expect(view.getByText('2 late').className).not.toContain('max-phone:hidden');
  });

  test('a phone’s first heading sits closer to the top than one after rows', async () => {
    const first = await drawn(aGroup(), { band: false, first: true });
    const later = await drawn(aGroup({ title: 'Later' }), { band: false, airy: true });
    expect(first.getByRole('gridcell').className).toContain('pt-3');
    expect(later.getByRole('gridcell').className).toContain('pt-8');
    const compact = await drawn(aGroup({ title: 'Compact' }), { band: false });
    expect(compact.getByRole('gridcell').className).toContain('pt-7');
  });

  test('at a desk it is a white row parted by the rows’ hairline, no grey shelf and no firmer rule, held or not (D-458)', async () => {
    const after = await drawn(aGroup());
    const first = await drawn(aGroup({ title: 'First' }), { first: true });
    const held = await drawn(aGroup({ title: 'Held' }), { held: true });
    for (const view of [after, first]) {
      const classes = view.getByRole('gridcell').className.split(' ');
      for (const part of ['bg-table-surface', 'border-b-hairline', 'border-table-divider'])
        expect(classes).toContain(part);
      expect(classes.some((each) => each.startsWith('border-t-'))).toBe(false);
    }
    // The held copy is drawn over the rows scrolling under it: as opaque as the heading it holds.
    expect(held.container.firstElementChild?.className).toContain('bg-table-surface');
  });
});

describe('a sub-group’s heading (D-542)', () => {
  const sub = async (over: Partial<GroupLine>): Promise<HTMLElement> => {
    const { container } = await drawn(aGroup({ level: 2, ...over }));
    expect(container.querySelector('[data-group-pill]')).toBeNull();
    const name = container.querySelector<HTMLElement>('[data-group-name]');
    if (name === null) throw new Error('no name');
    return name;
  };

  test('says its name and count in plain words, no pill, and its work beside them', async () => {
    const name = await sub({ mark: { kind: 'status', statusId: 'todo' } });
    expect(name.textContent).toBe('To do3');
    expect(name.querySelector('svg')).not.toBeNull();
    expect(name.closest('[role="gridcell"]')?.textContent).toContain('2 late');
  });

  test('both levels keep their height in a phone’s short List, whose rows take their words’ height', async () => {
    for (const [over, height] of [
      [{ level: 2 }, 'min-h-9'],
      [{ level: 1, subgroups: 2 }, 'min-h-12'],
    ] as const) {
      const { container } = await drawn(aGroup(over));
      expect(container.querySelector('[role="gridcell"]')?.className).toContain(height);
    }
  });

  test('a person is their face, nobody and one who left a quiet glyph', async () => {
    const ada = await sub({ title: 'Ada Yıldız', mark: { kind: 'person', personId: 'ada' } });
    expect(ada.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('AY');
    for (const personId of [null, 'left']) {
      const none = await sub({ title: 'Nobody', mark: { kind: 'person', personId } });
      expect(none.querySelector('[data-initials]')).toBeNull();
      expect(none.querySelector('svg')).not.toBeNull();
    }
  });

  test('a stage, a label and a priority are marked as an item’s row marks them', async () => {
    const flag = await sub({ title: 'Plan', mark: { kind: 'flag' } });
    expect(flag.querySelector('svg')).not.toBeNull();
    const dot = await sub({ title: 'Site', hue: 'teal', mark: { kind: 'dot' } });
    expect(dot.querySelector('.rounded-pill')).not.toBeNull();
    const high = await sub({
      title: 'High',
      hue: 'amber',
      mark: { kind: 'priority', priority: 'high' },
    });
    expect(high.querySelectorAll('i')).toHaveLength(3);
    const none = await sub({ title: 'No priority', mark: { kind: 'priority', priority: 'none' } });
    expect(none.textContent).toBe('No priority3');
  });
});

describe('what a group’s pill draws before its words', () => {
  const marked = async (over: Partial<GroupLine>): Promise<HTMLElement> => {
    const view = await drawn(aBareGroup(over));
    return pillOf(view);
  };

  test('a status’s glyph, a person’s or a stage’s glyph, each in front of the title', async () => {
    const status = await marked({ mark: { kind: 'status', statusId: 'todo' } });
    expect(status.querySelector('svg')).not.toBeNull();
    expect(status.textContent).toBe('To do3');
    const person = await marked({ title: 'Ayşe', mark: { kind: 'person', personId: null } });
    expect(person.querySelector('svg')).not.toBeNull();
    const stage = await marked({ title: 'Plan', mark: { kind: 'flag' } });
    expect(stage.querySelector('svg')).not.toBeNull();
  });

  test('an urgent priority is a "!" kept from a screen reader, solid red as its badge is', async () => {
    const pill = await marked({ title: 'Urgent', mark: { kind: 'priority', priority: 'urgent' } });
    expect(pill.querySelector('[aria-hidden="true"]')?.textContent).toBe('!');
    expect(pill.className).toContain('bg-solid-red-bg');
  });

  test('another priority draws its bars in its hue; none draws nothing before the words', async () => {
    const high = await marked({
      title: 'High',
      hue: 'amber',
      mark: { kind: 'priority', priority: 'high' },
    });
    expect(high.querySelector('i')).not.toBeNull();
    expect(high.className).toContain('bg-pill-amber-bg');
    const none = await marked({
      title: 'No priority',
      mark: { kind: 'priority', priority: 'none' },
    });
    expect(none.querySelector('svg, i, [aria-hidden="true"]')).toBeNull();
    expect(none.textContent).toBe('No priority3');
  });

  test('a group with no mark, such as a due group, has only its words and its count', async () => {
    const pill = await marked({ title: 'Today', hue: 'amber', mark: null });
    expect(pill.querySelector('svg, i')).toBeNull();
    expect(pill.textContent).toBe('Today3');
  });
});
