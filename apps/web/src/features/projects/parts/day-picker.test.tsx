/**
 * The day picker: a month grid that is a keyboard widget (arrows, Page keys, Home/End, Enter), its quick choices, a day typed
 * as people type one, today marked, days past a bound refused, the start-to-due range drawn, and Escape kept to itself.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { pressedPart } from '../../../testing/pressed-part';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { DayPicker } from './day-picker';

installDom();

const TODAY = '2026-12-09';

const Harness = ({
  first,
  onChange,
  onOuterKey,
  min,
  max,
  range,
}: {
  readonly first: string | null;
  readonly onChange: (day: string | null) => void;
  readonly onOuterKey: (key: string) => void;
  readonly min?: string;
  readonly max?: string;
  readonly range?: { readonly from: string | null; readonly to: string | null };
}): React.JSX.Element => {
  const [day, setDay] = useState(first);
  return (
    <div
      onKeyDown={(event) => {
        onOuterKey(event.key);
      }}
    >
      <DayPicker
        label="Due"
        value={day}
        today={TODAY}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        {...(range === undefined ? {} : { range })}
        onChange={(next) => {
          setDay(next);
          onChange(next);
        }}
        trigger={<button type="button">{`Due: ${day ?? '—'}`}</button>}
      />
    </div>
  );
};

const draw = async (
  props: Partial<Omit<React.ComponentProps<typeof Harness>, 'onChange' | 'onOuterKey'>> = {},
  locale: 'en' | 'tr' = 'en',
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  chosen: (string | null)[];
  outer: string[];
}> => {
  const chosen: (string | null)[] = [];
  const outer: string[] = [];
  const view = await renderApp(
    <Harness
      first={null}
      {...props}
      onChange={(day) => chosen.push(day)}
      onOuterKey={(key) => outer.push(key)}
    />,
    { locale },
  );
  return { view, chosen, outer };
};

const open = async (view: Awaited<ReturnType<typeof renderApp>>): Promise<HTMLElement> => {
  await person().click(view.getByRole('button', { name: /^Due:/ }));
  return await view.findByRole('dialog', { name: 'Due' });
};

const focusedDay = (): string | null => document.activeElement?.getAttribute('data-day') ?? null;

describe('the month grid', () => {
  test('opens on the chosen day, Monday first, today marked, the month named', async () => {
    const { view } = await draw({ first: '2026-12-24' });
    const picker = await open(view);
    const grid = within(picker).getByRole('grid', { name: 'Due' });
    expect(within(picker).getByText('December 2026')).toBeDefined();
    const heads = within(grid)
      .getAllByRole('columnheader')
      .map((head) => head.textContent);
    expect(heads).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    await waitFor(() => {
      expect(focusedDay()).toBe('2026-12-24');
    });
    const today = within(grid).getByRole('button', { name: /December 9, 2026/ });
    expect(today.getAttribute('aria-current')).toBe('date');
    const chosen = within(grid).getByRole('gridcell', { selected: true });
    expect(chosen.textContent).toBe('24');
    // Said on the focused day itself.
    expect(within(chosen).getByRole('button').getAttribute('aria-label')).toBe(
      'Thursday, December 24, 2026, selected',
    );
  });

  test('in Turkish the heads are the language’s own short names, so Monday is never read as Sunday (Pz)', async () => {
    const { view } = await draw({ first: '2026-12-24' }, 'tr');
    const picker = await open(view);
    const heads = within(within(picker).getByRole('grid', { name: 'Due' })).getAllByRole(
      'columnheader',
    );
    expect(heads.map((head) => head.textContent)).toEqual([
      'Pzt',
      'Sal',
      'Çar',
      'Per',
      'Cum',
      'Cmt',
      'Paz',
    ]);
    // The accessible name stays the whole day.
    expect(heads.map((head) => head.getAttribute('aria-label'))).toEqual([
      'Pazartesi',
      'Salı',
      'Çarşamba',
      'Perşembe',
      'Cuma',
      'Cumartesi',
      'Pazar',
    ]);
  });

  test('with no day chosen, opens on today', async () => {
    const { view } = await draw();
    await open(view);
    await waitFor(() => {
      expect(focusedDay()).toBe(TODAY);
    });
  });

  test('arrows walk days and weeks across the month’s end, Page keys a month, Enter picks and closes', async () => {
    const { view, chosen } = await draw({ first: '2026-12-30' });
    const picker = await open(view);
    await waitFor(() => {
      expect(focusedDay()).toBe('2026-12-30');
    });
    await person().keyboard('{ArrowRight}{ArrowRight}');
    expect(focusedDay()).toBe('2027-01-01');
    expect(within(picker).getByText('January 2027')).toBeDefined();
    await person().keyboard('{ArrowUp}{Home}');
    expect(focusedDay()).toBe('2026-12-21');
    await person().keyboard('{PageDown}{End}');
    expect(focusedDay()).toBe('2027-01-24');
    await person().keyboard('{Enter}');
    expect(chosen).toEqual(['2027-01-24']);
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expectFocusOn(view.getByRole('button', { name: 'Due: 2027-01-24' }));
  });

  test('the month buttons turn the month and keep the day in it', async () => {
    const { view } = await draw({ first: '2027-01-31' });
    const picker = await open(view);
    await person().click(within(picker).getByRole('button', { name: 'Next month' }));
    expect(within(picker).getByText('February 2027')).toBeDefined();
    await person().click(within(picker).getByRole('button', { name: 'Previous month' }));
    await person().click(within(picker).getByRole('button', { name: 'Previous month' }));
    expect(within(picker).getByText('December 2026')).toBeDefined();
  });

  test('a day past a bound is shown but refused, by the pointer and by Enter', async () => {
    const { view, chosen } = await draw({ first: '2026-12-10', max: '2026-12-10' });
    const picker = await open(view);
    const later = within(picker).getByRole('button', { name: /December 11, 2026/ });
    expect(later.getAttribute('aria-disabled')).toBe('true');
    await person().click(later);
    await waitFor(() => {
      expect(focusedDay()).toBe('2026-12-10');
    });
    await person().keyboard('{ArrowRight}{Enter}');
    expect(chosen).toEqual([]);
    expect(view.queryByRole('dialog')).not.toBeNull();
  });

  test('a refused day says why when it is pressed, not silently (audit L5)', async () => {
    const { view } = await draw({ first: '2026-12-10', max: '2026-12-10' });
    const picker = await open(view);
    expect(within(picker).queryByRole('alert')).toBeNull();
    await person().click(within(picker).getByRole('button', { name: /December 11, 2026/ }));
    expect(within(picker).getByRole('alert').textContent).not.toBe('');
  });

  test('a day pressed past a bound is said on the day the focus is on, not on the typed field (#2024)', async () => {
    const { view } = await draw({ first: '2026-12-10', max: '2026-12-10' });
    const picker = await open(view);
    await person().click(within(picker).getByRole('button', { name: /December 11, 2026/ }));
    const reason = within(picker).getByRole('alert');
    // Nothing was typed: the empty field is not marked invalid, nor described by a reason that is not its own.
    const field = within(picker).getByRole('textbox', { name: 'Due' });
    expect(field.getAttribute('aria-invalid')).toBeNull();
    expect(field.getAttribute('aria-describedby')).toBeNull();
    // The focus stays where it was, as a disabled control leaves it, and the day it is on carries the reason.
    const stop = within(picker).getByRole('button', { name: /December 10, 2026/ });
    expect(stop.getAttribute('tabindex')).toBe('0');
    expect(stop.getAttribute('aria-describedby')).toBe(reason.id);
    // Gone with the next move, as it is with the next key typed.
    await person().keyboard('{ArrowLeft}');
    expect(within(picker).queryByRole('alert')).toBeNull();
  });

  test('a refused day leaves the month where it was: the reason is drawn over the quick choices (#2024)', async () => {
    const { view } = await draw({ first: '2026-12-10', max: '2026-12-10' });
    const picker = await open(view);
    const quick = within(picker).getByRole('button', { name: /^Today/ }).parentElement;
    await person().click(within(picker).getByRole('button', { name: /December 11, 2026/ }));
    // In the quick choices' own box, which keeps its height, so nothing under it (the month) moves.
    expect(quick?.contains(within(picker).getByRole('alert'))).toBe(true);
  });

  test('the range from the start to the due date is drawn, its ends named', async () => {
    const { view } = await draw({
      first: '2026-12-10',
      range: { from: '2026-12-03', to: '2026-12-10' },
    });
    const picker = await open(view);
    const cellOf = (name: RegExp): HTMLElement | null =>
      within(picker).getByRole('button', { name }).closest('[role="gridcell"]');
    expect(cellOf(/December 3, 2026/)?.getAttribute('data-range')).toBe('start');
    expect(cellOf(/December 6, 2026/)?.getAttribute('data-range')).toBe('between');
    expect(cellOf(/December 10, 2026/)?.getAttribute('data-range')).toBe('end');
    expect(cellOf(/December 11, 2026/)?.getAttribute('data-range')).toBeNull();
    expect(
      within(picker)
        .getByRole('button', { name: /December 3, 2026/ })
        .getAttribute('aria-label'),
    ).toContain('Start');
  });
});

describe('the quick choices and a typed day', () => {
  test('Today, Tomorrow and Next week pick their day; No date clears it', async () => {
    const { view, chosen } = await draw({ first: '2026-12-24' });
    await person().click(within(await open(view)).getByRole('button', { name: /^Tomorrow/ }));
    await person().click(within(await open(view)).getByRole('button', { name: /^Next week/ }));
    await person().click(within(await open(view)).getByRole('button', { name: /^Today/ }));
    await person().click(within(await open(view)).getByRole('button', { name: 'No date' }));
    expect(chosen).toEqual(['2026-12-10', '2026-12-14', TODAY, null]);
  });

  test('a quick choice past a bound cannot be pressed; No date with no day chosen neither', async () => {
    const { view } = await draw({ max: '2026-12-09' });
    const picker = await open(view);
    expect(
      within(picker)
        .getByRole('button', { name: /^Tomorrow/ })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(within(picker).getByRole('button', { name: 'No date' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  test('a day typed day first is picked by Enter; what is no day is said and nothing is picked', async () => {
    const { view, chosen } = await draw();
    const picker = await open(view);
    const field = within(picker).getByRole('textbox', { name: 'Due' });
    await person().type(field, '31.2{Enter}');
    expect(chosen).toEqual([]);
    expect(within(picker).getByRole('alert').textContent).toContain('24.12.2026');
    await person().clear(field);
    await person().type(field, '24.12{Enter}');
    expect(chosen).toEqual(['2026-12-24']);
  });

  test('a day typed with its month named is picked', async () => {
    const { view, chosen } = await draw();
    const picker = await open(view);
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), 'Jan 5{Enter}');
    expect(chosen).toEqual(['2027-01-05']);
  });

  test('a day typed and left by a click outside is picked, as a field saves on leaving (audit L5); Escape still puts it back', async () => {
    const { view, chosen } = await draw();
    let picker = await open(view);
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), '24.12');
    await person().click(document.body);
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(chosen).toEqual(['2026-12-24']);
    picker = await open(view);
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), '31.12{Escape}');
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(chosen).toEqual(['2026-12-24']);
  });

  test('a typed day past a bound, left by a click outside, changes nothing; typed and refused, the day as read is named', async () => {
    const { view, chosen } = await draw({ first: '2026-12-10', max: '2026-12-20' });
    const picker = await open(view);
    const field = within(picker).getByRole('textbox', { name: 'Due' });
    // Typed on December 9 without a year, 8.12 is next year's December 8: past the bound, and said as that day.
    await person().type(field, '8.12{Enter}');
    const reason = within(picker).getByRole('alert');
    expect(reason.textContent).toContain('December 8, 2027');
    // What was typed is what was refused: the field is the invalid one, and the reason is its description.
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe(reason.id);
    await person().click(document.body);
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(chosen).toEqual([]);
  });

  test('a typed day is picked when the picker is left by a press on its own button', async () => {
    const { view, chosen } = await draw();
    const picker = await open(view);
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), '24.12');
    await person().click(view.getByRole('button', { name: /^Due:/ }));
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(chosen).toEqual(['2026-12-24']);
  });

  test('what is typed and is no day, left by a click outside, changes nothing', async () => {
    const { view, chosen } = await draw({ first: '2026-12-24' });
    const picker = await open(view);
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), 'soon');
    await person().click(document.body);
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(chosen).toEqual([]);
  });
});

describe('Escape', () => {
  test('closes the picker, changes nothing and goes no further', async () => {
    const { view, chosen, outer } = await draw({ first: '2026-12-24' });
    await open(view);
    await person().keyboard('{ArrowRight}{Escape}');
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(chosen).toEqual([]);
    expect(outer).not.toContain('Escape');
    expectFocusOn(view.getByRole('button', { name: 'Due: 2026-12-24' }));
  });

  test('typed in the field, closes the picker too', async () => {
    const { view, outer } = await draw();
    const picker = await open(view);
    act(() => {
      within(picker).getByRole('textbox', { name: 'Due' }).focus();
    });
    fireEvent.keyDown(within(picker).getByRole('textbox', { name: 'Due' }), { key: 'Escape' });
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(outer).not.toContain('Escape');
  });
});

/** A picker beside a button that reads the day as it is sent, and a day held that a change does not move (a server's). */
const FormHarness = ({
  onSent,
  onChange,
}: {
  readonly onSent: (day: string | null) => void;
  readonly onChange: (day: string | null) => void;
}): React.JSX.Element => {
  const [day, setDay] = useState<string | null>(null);
  return (
    <>
      <DayPicker
        label="Due"
        value={day}
        today={TODAY}
        onChange={(next) => {
          setDay(next);
          onChange(next);
        }}
        trigger={<button type="button">{`Due: ${day ?? '—'}`}</button>}
      />
      {/* As New project's Create: beside the form, sending what the screen holds as it is clicked. */}
      <button
        type="button"
        onClick={() => {
          onSent(day);
        }}
      >
        Create
      </button>
    </>
  );
};

/** The picker open with `typed` in its field. */
const typedIn = async (
  view: Awaited<ReturnType<typeof renderApp>>,
  typed: string,
): Promise<void> => {
  const picker = await open(view);
  await person().type(within(picker).getByRole('textbox', { name: 'Due' }), typed);
};

const gone = async (view: Awaited<ReturnType<typeof renderApp>>): Promise<void> => {
  await waitFor(() => {
    expect(view.queryByRole('dialog')).toBeNull();
  });
};

describe('a typed day left by a press that does something', () => {
  test('a form sent by that press already holds the day, which is saved once', async () => {
    const sent: (string | null)[] = [];
    const chosen: (string | null)[] = [];
    const view = await renderApp(
      <FormHarness onSent={(day) => sent.push(day)} onChange={(day) => chosen.push(day)} />,
    );
    await typedIn(view, '24.12');
    await person().click(view.getByRole('button', { name: 'Create' }));
    await gone(view);
    expect(sent).toEqual(['2026-12-24']);
    expect(chosen).toEqual(['2026-12-24']);
  });

  test('a press that takes the picker away saves the day first', async () => {
    const { view, chosen } = await draw();
    await typedIn(view, '24.12');
    const before: (readonly (string | null)[])[] = [];
    const part = pressedPart(() => {
      before.push([...chosen]);
      view.unmount();
    });
    await person().click(part);
    part.remove();
    expect(before).toEqual([['2026-12-24']]);
    expect(chosen).toEqual(['2026-12-24']);
  });

  test('a part that stops the press closes the picker too, the day saved once', async () => {
    const { view, chosen } = await draw();
    await typedIn(view, '24.12');
    const part = pressedPart(undefined, { stubborn: true });
    await person().click(part);
    part.remove();
    await gone(view);
    expect(chosen).toEqual(['2026-12-24']);
  });

  test('the focus stays with what was pressed, not back on the picker’s button', async () => {
    const { view } = await draw();
    await typedIn(view, '24.12');
    const part = pressedPart(
      () => {
        part.focus();
      },
      { stubborn: true },
    );
    await person().click(part);
    await gone(view);
    expectFocusOn(part);
    part.remove();
  });

  test('a day the server has not moved yet is not saved again by what the library tells later', async () => {
    const chosen: (string | null)[] = [];
    const view = await renderApp(
      <DayPicker
        label="Due"
        value={null}
        today={TODAY}
        onChange={(day) => chosen.push(day)}
        trigger={<button type="button">Due: —</button>}
      />,
    );
    await typedIn(view, '24.12');
    await person().click(document.body);
    await gone(view);
    await typedIn(view, '25.12');
    await person().click(view.getByRole('button', { name: /^Due:/ }));
    await gone(view);
    expect(chosen).toEqual(['2026-12-24', '2026-12-25']);
  });

  test('a finger that goes down and scrolls saves nothing and closes nothing', async () => {
    const { view, chosen } = await draw();
    await typedIn(view, '24.12');
    fireEvent.pointerDown(document.body, { button: 0, pointerType: 'touch' });
    fireEvent.pointerCancel(document.body, { pointerType: 'touch' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(view.queryByRole('dialog', { name: 'Due' })).not.toBeNull();
    expect(chosen).toEqual([]);
  });

  test('a press that began in the picker and ended outside is no press outside', async () => {
    const { view, chosen } = await draw();
    await typedIn(view, '24.12');
    fireEvent.pointerDown(view.getByRole('textbox', { name: 'Due' }), { button: 0 });
    fireEvent.click(document.body);
    expect(view.queryByRole('dialog', { name: 'Due' })).not.toBeNull();
    expect(chosen).toEqual([]);
  });

  test('with no one day, the bar’s, such a press closes it and changes nothing', async () => {
    const chosen: (string | null)[] = [];
    const view = await renderApp(
      <DayPicker
        label="Due"
        today={TODAY}
        onChange={(day) => chosen.push(day)}
        trigger={<button type="button">Due: —</button>}
      />,
    );
    await typedIn(view, '24.12');
    const part = pressedPart(undefined, { stubborn: true });
    await person().click(part);
    part.remove();
    await gone(view);
    expect(chosen).toEqual([]);
  });
});
