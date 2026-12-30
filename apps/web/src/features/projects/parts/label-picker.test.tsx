/**
 * The labels' picker (D-439): found by the one folding of a project's names (Turkish i's alike), ticked several at once in the
 * item's order, a label made in place and ticked, at most ten worn, and how it ended told once: Done, Tab and a press outside
 * save what is ticked, Escape leaves it.
 */
import { describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { ProjectLabel } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { pressedPart } from '../../../testing/pressed-part';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import type { EditEnd } from '../views/cell-edit';
import { LabelPicker, type MakeLabel } from './label-picker';

installDom();

const uid = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const label = (n: number, name: string, tone: ProjectLabel['tone'] = 'blue'): ProjectLabel => ({
  id: uid(n),
  name,
  tone,
});
const ISTANBUL = label(1, 'İstanbul');
const URGENT = label(2, 'Acil', 'red');
const SUPPLY = label(3, 'Tedarik', 'green');
const LABELS = [ISTANBUL, URGENT, SUPPLY];

interface Ended {
  readonly chosen: readonly string[];
  readonly how: EditEnd;
}

const Harness = ({
  start,
  worn,
  make,
  onEnd,
}: {
  readonly start: readonly ProjectLabel[];
  readonly worn: readonly string[];
  readonly make?: MakeLabel;
  readonly onEnd: (ended: Ended) => void;
}): React.JSX.Element => {
  const [labels, setLabels] = useState(start);
  // As the List's editor does: a label made is the project's before the picker ticks it.
  const made: MakeLabel | undefined =
    make === undefined
      ? undefined
      : async (name): ReturnType<MakeLabel> => {
          const answer = await make(name);
          if ('made' in answer) setLabels((was) => [...was, answer.made]);
          return answer;
        };
  return (
    <LabelPicker
      label="Labels of OM-12"
      labels={labels}
      worn={worn}
      {...(made === undefined ? {} : { make: made })}
      onEnd={(chosen, how) => {
        onEnd({ chosen, how });
      }}
      trigger={<button type="button">anchor</button>}
    />
  );
};

const open = async (
  props: Omit<React.ComponentProps<typeof Harness>, 'onEnd' | 'start'> & {
    readonly start?: readonly ProjectLabel[];
  },
): Promise<Ended[]> => {
  const ended: Ended[] = [];
  await renderApp(
    <Harness
      start={props.start ?? LABELS}
      worn={props.worn}
      {...(props.make === undefined ? {} : { make: props.make })}
      onEnd={(end) => {
        ended.push(end);
      }}
    />,
  );
  await within(document.body).findByRole('listbox', { name: 'Labels of OM-12' });
  return ended;
};

const options = (): HTMLElement[] =>
  within(within(document.body).getByRole('listbox')).getAllByRole('option');
const optionNamed = (name: string): HTMLElement =>
  within(within(document.body).getByRole('listbox')).getByRole('option', {
    name: new RegExp(name),
  });

describe('finding and ticking', () => {
  test('opens with the item’s labels ticked, the first marked as the one it is grouped under', async () => {
    await open({ worn: [URGENT.id, ISTANBUL.id] });
    expect(options().map((option) => option.getAttribute('aria-selected'))).toEqual([
      'true',
      'true',
      'false',
    ]);
    expect(optionNamed('Acil').textContent).toContain('Sets the group');
    expect(optionNamed('İstanbul').textContent).not.toContain('Sets the group');
    expect(within(document.body).getByRole('listbox').getAttribute('aria-multiselectable')).toBe(
      'true',
    );
  });

  test('Turkish i’s fold as names are compared: “ist” and “ISTANBUL” find İstanbul, and no second one is offered', async () => {
    await open({ worn: [], make: () => new Promise(() => undefined) });
    await person().keyboard('ist');
    expect(options().map((option) => option.textContent)).toEqual([
      'İstanbul',
      'Create label “ist”',
    ]);
    await person().keyboard('{Backspace}{Backspace}{Backspace}ISTANBUL');
    expect(options().map((option) => option.textContent)).toEqual(['İstanbul']);
  });

  test('Enter ticks the active label; Done saves the ticks in the order made, the item’s own first', async () => {
    const ended = await open({ worn: [SUPPLY.id] });
    await person().keyboard('{Enter}');
    await person().keyboard('{ArrowDown}{Enter}');
    await person().click(within(document.body).getByRole('button', { name: /Done/ }));
    await waitFor(() => {
      expect(ended).toEqual([{ chosen: [SUPPLY.id, ISTANBUL.id, URGENT.id], how: 'enter' }]);
    });
  });

  test('an Enter that ends a composition ticks nothing', async () => {
    await open({ worn: [] });
    const field = within(document.body).getByRole('combobox');
    // In Safari's order: the Enter comes after the composition says it ended.
    fireEvent.compositionStart(field);
    fireEvent.compositionEnd(field);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(options().map((option) => option.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'false',
    ]);
  });

  test('a tick taken off is left out; Escape ends it as it was', async () => {
    const ended = await open({ worn: [ISTANBUL.id] });
    await person().keyboard('{Enter}{Escape}');
    await waitFor(() => {
      expect(ended).toEqual([{ chosen: [], how: 'escape' }]);
    });
  });

  test('Tab and Shift+Tab save and walk on', async () => {
    const ended = await open({ worn: [] });
    await person().keyboard('{Enter}{Tab}');
    await waitFor(() => {
      expect(ended).toEqual([{ chosen: [ISTANBUL.id], how: 'tab' }]);
    });
  });
});

describe('making a label', () => {
  test('a name nothing has is offered; Enter makes it, ticks it and says so', async () => {
    const asked: string[] = [];
    const ended = await open({
      worn: [ISTANBUL.id],
      make: (name) => {
        asked.push(name);
        return Promise.resolve({ made: label(9, name, 'neutral') });
      },
    });
    await person().keyboard('  Şantiye  ');
    expect(options().map((option) => option.textContent)).toEqual(['Create label “Şantiye”']);
    await person().keyboard('{Enter}');
    await waitFor(() => {
      expect(optionNamed('Şantiye').getAttribute('aria-selected')).toBe('true');
    });
    expect(asked).toEqual(['Şantiye']);
    expect(within(document.body).getByRole('status').textContent).toBe(
      'Label “Şantiye” created; press Done to add it',
    );
    expect(within(document.body).getByRole('combobox')).toHaveProperty('value', '');
    await person().keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => {
      expect(ended).toEqual([{ chosen: [ISTANBUL.id, uid(9)], how: 'enter' }]);
    });
  });

  test('a name someone made meanwhile is said, and nothing is ticked', async () => {
    await open({ worn: [], make: () => Promise.resolve({ failed: 'taken' }) });
    await person().keyboard('Şantiye{Enter}');
    expect((await within(document.body).findByRole('alert')).textContent).toBe(
      'A label named “Şantiye” already exists',
    );
    expect(
      options().filter((option) => option.getAttribute('aria-selected') === 'true'),
    ).toHaveLength(0);
  });

  test('while a label is being made, Done and Tab wait for it', async () => {
    let answer: (made: ProjectLabel) => void = () => undefined;
    const ended = await open({
      worn: [],
      make: () =>
        new Promise((resolve) => {
          answer = (made): void => {
            resolve({ made });
          };
        }),
    });
    await person().keyboard('Şantiye{Enter}');
    const done = within(document.body).getByRole('button', { name: /Done/ });
    expect(done).toHaveProperty('disabled', true);
    await person().keyboard('{Tab}');
    expect(ended).toEqual([]);
    answer(label(9, 'Şantiye'));
    await waitFor(() => {
      expect(done).toHaveProperty('disabled', false);
    });
    await person().keyboard('{Tab}');
    await waitFor(() => {
      expect(ended).toEqual([{ chosen: [uid(9)], how: 'tab' }]);
    });
  });

  test('a name too long is offered off, and the status line says why while it is the active choice', async () => {
    const asked: string[] = [];
    await open({
      worn: [],
      make: (name) => {
        asked.push(name);
        return Promise.resolve({ made: label(9, name) });
      },
    });
    // The limit is reached by a paste, one event, and crossed by a key.
    await person().paste('x'.repeat(40));
    expect(optionNamed('Create label').getAttribute('aria-disabled')).toBeNull();
    await person().keyboard('x');
    expect(optionNamed('Create label').getAttribute('aria-disabled')).toBe('true');
    expect(within(document.body).getByRole('status').textContent).toBe(
      'A label’s name is at most 40 characters',
    );
    await person().keyboard('{Enter}');
    expect(asked).toEqual([]);
    await person().keyboard('{Backspace}');
    expect(optionNamed('Create label').getAttribute('aria-disabled')).toBeNull();
    expect(within(document.body).getByRole('status').textContent).toBe('');
  });

  test('taken away open, it saves a changed tick as a press outside would, and an unchanged one not at all', async () => {
    for (const changed of [true, false]) {
      const ended: Ended[] = [];
      const view = await renderApp(
        <Harness
          start={LABELS}
          worn={[ISTANBUL.id]}
          onEnd={(end) => {
            ended.push(end);
          }}
        />,
      );
      await within(document.body).findByRole('listbox', { name: 'Labels of OM-12' });
      if (changed) await person().click(optionNamed('Acil'));
      view.unmount();
      expect(ended).toEqual(changed ? [{ chosen: [ISTANBUL.id, uid(2)], how: 'away' }] : []);
    }
  });

  test('without the right to make one, a new name is not offered', async () => {
    await open({ worn: [] });
    await person().keyboard('Şantiye');
    expect(
      within(within(document.body).getByRole('listbox')).queryAllByRole('option'),
    ).toHaveLength(0);
  });
});

describe('at most ten', () => {
  const many = Array.from({ length: 12 }, (_, at) => label(20 + at, `Etiket ${String(at + 1)}`));

  test('at ten, the labels not ticked are off, said why, and a press on one ticks nothing', async () => {
    const ended = await open({
      start: many,
      worn: many.slice(0, 10).map((each) => each.id),
      make: () => Promise.resolve({ made: label(99, 'x') }),
    });
    const eleventh = optionNamed('Etiket 11');
    expect(eleventh.getAttribute('aria-disabled')).toBe('true');
    expect(optionNamed('Etiket 2$').getAttribute('aria-disabled')).toBeNull();
    expect(within(document.body).getByRole('status').textContent).toBe(
      'An item wears at most 10 labels',
    );
    await person().click(eleventh);
    expect(eleventh.getAttribute('aria-selected')).toBe('false');
    await person().keyboard('Yeni');
    expect(optionNamed('Create label').getAttribute('aria-disabled')).toBe('true');
    // One taken off frees a place.
    await person().keyboard('{Backspace}{Backspace}{Backspace}{Backspace}');
    await person().click(optionNamed('Etiket 2$'));
    expect(optionNamed('Etiket 11').getAttribute('aria-disabled')).toBeNull();
    await person().click(within(document.body).getByRole('button', { name: /Done/ }));
    await waitFor(() => {
      expect(ended.at(-1)?.chosen).toHaveLength(9);
    });
  });
});

describe('a press on a part that stops it', () => {
  test('closes the picker, what is ticked told once as by a press outside', async () => {
    const ended = await open({ worn: [] });
    await person().click(optionNamed('Acil'));
    const part = pressedPart(undefined, { stubborn: true });
    await person().click(part);
    part.remove();
    expect(ended).toEqual([{ chosen: [URGENT.id], how: 'away' }]);
    await waitFor(() => {
      expect(within(document.body).queryByRole('listbox')).toBeNull();
    });
  });
});
