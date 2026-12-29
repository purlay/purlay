/**
 * The split primary (buttons v1 §7, one Tab stop as briefed on 2026-12-04): its main part runs the default, its chevron opens the
 * other options, a choice runs and becomes the default for that person and place, and the keyboard moves between the parts
 * with the arrows. The default survives a refused storage and falls back when it is no longer offered.
 */
import { groupNameOf } from '../../../testing/group-name';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { expectNoAxeViolations } from '../../../testing/axe';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { expectFocusOn } from '../../../testing/focus';
import { TooltipProvider } from '../../../ui/tooltip';
import { template } from '../testing/item-templates-server';
import { chosenOf, rememberedKey, useRememberedChoice } from './remembered-choice';
import { SplitActionButton, type SplitOption } from './split-action-button';

installDom();

const OPTIONS: readonly SplitOption[] = [
  { id: 'task', label: 'Task', glyph: 'task' },
  { id: 'bug', label: 'Bug', glyph: 'alert' },
  { id: 'epic', label: 'Epic', glyph: 'flag' },
];
const CONTEXT = 'project:p1:new-item';

const Harness = ({
  person = 'u1',
  templates = [],
  runs,
}: {
  readonly person?: string;
  readonly templates?: React.ComponentProps<typeof SplitActionButton>['templates'];
  readonly runs: string[];
}): React.JSX.Element => {
  const [chosen, choose] = useRememberedChoice(
    person,
    CONTEXT,
    OPTIONS.map((option) => option.id),
  );
  return (
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <TooltipProvider>
        <SplitActionButton
          options={OPTIONS}
          defaultId={chosen ?? 'task'}
          onRun={(id) => {
            runs.push(id);
          }}
          onChoose={choose}
          label="New item"
          moreLabel="Other kinds of item"
          describeDefault={(option) => `Makes a ${option.label}`}
          templates={templates}
          onTemplate={(id) => {
            runs.push(`template:${id}`);
          }}
        />
      </TooltipProvider>
    </I18nProvider>
  );
};

const mount = async (
  person?: string,
  templates?: React.ComponentProps<typeof SplitActionButton>['templates'],
): Promise<{
  readonly runs: string[];
  readonly view: ReturnType<typeof render>;
  readonly main: () => HTMLElement;
  readonly more: () => HTMLElement;
}> => {
  const runs: string[] = [];
  const view = render(
    <Harness
      runs={runs}
      {...(person === undefined ? {} : { person })}
      {...(templates === undefined ? {} : { templates })}
    />,
  );
  await view.findByRole('button', { name: 'New item' });
  return {
    runs,
    view,
    // Hidden too: an open menu hides the page behind it from assistive technology, as a modal menu does.
    main: () => view.getByRole('button', { name: 'New item', hidden: true }),
    more: () => view.getByRole('button', { name: 'Other kinds of item', hidden: true }),
  };
};

const openMenu = async (more: HTMLElement): Promise<void> => {
  await act(async () => {
    more.focus();
    fireEvent.keyDown(more, { key: 'Enter' });
    await Promise.resolve();
  });
};

/**
 * A choice runs once the menu has closed and given the focus back, which Radix does a task after the close, as in a
 * browser: waited for by what it does, not by a number of turns.
 */
const chosenRuns = async (runs: readonly string[], expected: readonly string[]): Promise<void> => {
  await waitFor(() => {
    expect(runs).toEqual(expected);
  });
};

afterEach(() => {
  localStorage.clear();
});

describe('a split primary', () => {
  test('is one group with one Tab stop, the main part first; the arrows move between its parts and take the Tab stop along', async () => {
    const { main, more, view } = await mount();
    expect(view.getByRole('group', { name: 'New item' })).toBeDefined();
    expect(main().tabIndex).toBe(0);
    expect(more().tabIndex).toBe(-1);
    act(() => {
      main().focus();
    });
    await act(async () => {
      fireEvent.keyDown(main(), { key: 'ArrowRight' });
      await Promise.resolve();
    });
    expectFocusOn(more());
    expect(more().tabIndex).toBe(0);
    expect(main().tabIndex).toBe(-1);
    await act(async () => {
      fireEvent.keyDown(more(), { key: 'ArrowLeft' });
      await Promise.resolve();
    });
    expectFocusOn(main());
    expect(main().tabIndex).toBe(0);
    view.unmount();
  });

  test('its main part runs the default, its name stays its words and the default is its description', async () => {
    const { main, runs, view } = await mount();
    fireEvent.click(main());
    expect(runs).toEqual(['task']);
    const describedBy = main().getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe('Makes a Task');
    view.unmount();
  });

  test('its main part keeps the plus whatever the default is; the kind is in its description and the menu', async () => {
    const { main, more, view } = await mount();
    const glyphOf = (): string => main().querySelector('svg')?.innerHTML ?? '';
    const atTask = glyphOf();
    expect(main().querySelectorAll('svg')).toHaveLength(1);
    await openMenu(more());
    await act(async () => {
      fireEvent.click(view.getByRole('menuitemradio', { name: /Bug/ }));
      await Promise.resolve();
    });
    expect(glyphOf()).toBe(atTask);
    expect(main().querySelectorAll('svg')).toHaveLength(1);
    view.unmount();
  });

  test('its chevron says it opens a menu, and the menu offers every option, the default checked, each with its digit', async () => {
    const { more, view } = await mount();
    expect(more().getAttribute('aria-haspopup')).toBe('menu');
    expect(more().getAttribute('aria-expanded')).toBe('false');
    await openMenu(more());
    expect(more().getAttribute('aria-expanded')).toBe('true');
    const rows = view.getAllByRole('menuitemradio');
    expect(rows.map((row) => row.textContent)).toEqual(['Task', 'Bug2', 'Epic3']);
    expect(new Set(rows.map(groupNameOf)).size).toBe(1);
    expect(groupNameOf(rows[0] ?? document.body)).not.toBeNull();
    expect(rows[0]?.getAttribute('aria-checked')).toBe('true');
    view.unmount();
  });

  test('a choice runs, becomes the default for this person and place, and is kept in this browser', async () => {
    const { main, more, runs, view } = await mount();
    await openMenu(more());
    await act(async () => {
      fireEvent.click(view.getByRole('menuitemradio', { name: /Bug/ }));
      await Promise.resolve();
    });
    await chosenRuns(runs, ['bug']);
    expect(localStorage.getItem(rememberedKey('u1', CONTEXT))).toBe('bug');
    fireEvent.click(main());
    expect(runs).toEqual(['bug', 'bug']);
    const describedBy = main().getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe('Makes a Bug');
    view.unmount();
    // Another person in the same browser keeps their own.
    const other = await mount('u2');
    fireEvent.click(other.main());
    expect(other.runs).toEqual(['task']);
    other.view.unmount();
  });

  test('a digit in the open menu chooses at once', async () => {
    const { more, runs, view } = await mount();
    await openMenu(more());
    await act(async () => {
      fireEvent.keyDown(view.getByRole('menu'), { key: '3' });
      await Promise.resolve();
    });
    await chosenRuns(runs, ['epic']);
    expect(localStorage.getItem(rememberedKey('u1', CONTEXT))).toBe('epic');
    view.unmount();
  });

  test('Alt+ArrowDown on the main part opens the menu', async () => {
    const { main, more, view } = await mount();
    await act(async () => {
      main().focus();
      fireEvent.keyDown(main(), { key: 'ArrowDown', altKey: true });
      await Promise.resolve();
    });
    expect(more().getAttribute('aria-expanded')).toBe('true');
    view.unmount();
  });

  test('the project’s templates stand under the kinds in a group of their own that scrolls; one chosen runs and is no default', async () => {
    const { more, main, runs, view } = await mount('u4', [
      { ...template(1, 'Release'), itemsUnder: 6 },
      template(2, 'Bug report'),
    ]);
    await openMenu(more());
    const listed = view.getByRole('group', { name: 'Templates' });
    expect(view.getAllByRole('group', { hidden: true }).at(-1)).toBe(listed);
    expect(
      listed.querySelector('.overflow-y-auto')?.querySelectorAll('[role="menuitem"]'),
    ).toHaveLength(2);
    expect(listed.textContent).toContain('6 sub-items');
    await expectNoAxeViolations(view.getByRole('menu'));
    fireEvent.click(view.getByRole('menuitem', { name: 'Release' }));
    await chosenRuns(runs, [`template:${template(1, 'Release').id}`]);
    fireEvent.click(main());
    expect(runs).toEqual([`template:${template(1, 'Release').id}`, 'task']);
    view.unmount();
  });

  test('has nothing axe finds, closed and open', async () => {
    const { more, view } = await mount();
    await expectNoAxeViolations(view.container);
    await openMenu(more());
    await expectNoAxeViolations(view.getByRole('menu'));
    view.unmount();
  });
});

describe('the remembered default', () => {
  test('is the stored option while it is offered, else the first; none when nothing is offered', () => {
    expect(chosenOf('bug', ['task', 'bug'])).toBe('bug');
    expect(chosenOf('epic', ['task', 'bug'])).toBe('task');
    expect(chosenOf(null, ['task', 'bug'])).toBe('task');
    expect(chosenOf('bug', [])).toBeUndefined();
  });

  test('a storage that refuses leaves the choice working for the page', async () => {
    const refuse = (): never => {
      throw new Error('refused');
    };
    const writes = spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    const reads = spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    try {
      const { more, main, runs, view } = await mount('u3');
      await openMenu(more());
      await act(async () => {
        fireEvent.click(view.getByRole('menuitemradio', { name: /Epic/ }));
        await Promise.resolve();
      });
      await chosenRuns(runs, ['epic']);
      fireEvent.click(main());
      expect(runs).toEqual(['epic', 'epic']);
      view.unmount();
    } finally {
      writes.mockRestore();
      reads.mockRestore();
    }
  });
});
