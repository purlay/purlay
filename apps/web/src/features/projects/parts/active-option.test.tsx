/**
 * The walk every picker of Projects shares (`active-option.ts`): round at the ends, Home and End, the active choice kept in
 * sight, an empty list with no place to go to, and the keys of a composition left to the IME.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, createEvent, fireEvent, render, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { useActiveOption } from './active-option';

installDom();

const scrolled: string[] = [];

const List = ({
  names,
  drawn,
  search,
  onLeft,
}: {
  readonly names: readonly string[];
  readonly drawn?: boolean;
  readonly search?: string;
  readonly onLeft?: (key: string) => void;
}): React.JSX.Element => {
  const { activeId, setActive, watchField, walk } = useActiveOption({
    count: names.length,
    idOf: (at) => `option-${String(at)}`,
    keyOf: (at) => names[at] ?? '',
    ...(drawn === undefined ? {} : { drawn }),
    ...(search === undefined ? {} : { search }),
  });
  return (
    <>
      <input
        ref={watchField}
        role="combobox"
        aria-label="Pick"
        aria-expanded="true"
        aria-controls="list"
        aria-activedescendant={activeId}
        onChange={() => {
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (!walk(event)) onLeft?.(event.key);
        }}
      />
      <ul id="list" role="listbox" aria-label="Pick">
        {names.map((name, at) => (
          <li
            key={name}
            id={`option-${String(at)}`}
            role="option"
            aria-selected={false}
            ref={(element) => {
              if (element !== null)
                element.scrollIntoView = (): void => {
                  scrolled.push(name);
                };
            }}
          >
            {name}
          </li>
        ))}
      </ul>
    </>
  );
};

const field = (): HTMLElement => within(document.body).getByRole('combobox');
const active = (): string | undefined =>
  document.getElementById(field().getAttribute('aria-activedescendant') ?? '')?.textContent;
const press = (...keys: readonly string[]): void => {
  for (const key of keys) fireEvent.keyDown(field(), { key });
};
const CITIES = ['Adana', 'Bursa', 'Çorum'];

afterEach(() => {
  cleanup();
  scrolled.length = 0;
});

describe('the walk of a picker’s choices', () => {
  test.each([
    [[], 'Adana'],
    [['ArrowDown'], 'Bursa'],
    [['ArrowDown', 'ArrowDown', 'ArrowDown'], 'Adana'],
    [['ArrowUp'], 'Çorum'],
    [['End'], 'Çorum'],
    [['End', 'ArrowUp'], 'Bursa'],
    [['End', 'Home'], 'Adana'],
  ] as const)('%j is on %s', (keys, reached) => {
    render(<List names={CITIES} />);
    press(...keys);
    expect(active()).toBe(reached);
  });

  test('takes the keys that walk from the field, and leaves every other to the picker', () => {
    const left: string[] = [];
    render(<List names={CITIES} onLeft={(key) => left.push(key)} />);
    const down = createEvent.keyDown(field(), { key: 'ArrowDown' });
    fireEvent(field(), down);
    expect(down.defaultPrevented).toBe(true);
    press('Enter', 'Tab', 'Escape', 'a');
    expect(left).toEqual(['Enter', 'Tab', 'Escape', 'a']);
  });

  test('the active choice stays itself as the list changes around it', () => {
    const view = render(<List names={CITIES} />);
    press('ArrowDown');
    view.rerender(<List names={['Bursa', 'Çorum']} />);
    expect(active()).toBe('Bursa');
    view.rerender(<List names={['Adana', 'Ankara', 'Bursa', 'Çorum']} />);
    expect(active()).toBe('Bursa');
  });

  test.each([
    ['ArrowDown', 'Adana'],
    ['ArrowUp', 'Bursa'],
  ])('one that left the list is on none, until %s', (key, reached) => {
    const view = render(<List names={CITIES} />);
    press('End');
    view.rerender(<List names={['Adana', 'Bursa']} />);
    expect(field().getAttribute('aria-activedescendant')).toBeNull();
    press(key);
    expect(active()).toBe(reached);
  });

  test('a new search’s answer starts at its first, even one that came with no empty list between', () => {
    const view = render(<List names={CITIES} search="newest" />);
    press('ArrowDown');
    view.rerender(<List names={['Denizli', 'Edirne']} search="TED-1" />);
    expect(active()).toBe('Denizli');
    view.rerender(<List names={CITIES} search="newest" />);
    expect(active()).toBe('Adana');
    press('End');
    view.rerender(<List names={['Adana', 'Bursa']} search="newest" />);
    expect(field().getAttribute('aria-activedescendant')).toBeNull();
  });

  test('an emptied list is on none, and one filled after an arrow on its first', () => {
    const view = render(<List names={CITIES} />);
    press('End');
    view.rerender(<List names={[]} />);
    expect(field().getAttribute('aria-activedescendant')).toBeNull();
    press('ArrowUp');
    view.rerender(<List names={CITIES} />);
    expect(active()).toBe('Adana');
    view.rerender(<List names={[]} />);
    press('End');
    view.rerender(<List names={CITIES} />);
    expect(active()).toBe('Adana');
  });

  test('scrolls to the active choice, and to none while the list is not drawn', () => {
    const view = render(<List names={CITIES} />);
    press('End');
    expect(scrolled).toEqual(['Adana', 'Çorum']);
    view.rerender(<List names={CITIES} drawn={false} />);
    press('Home');
    expect(scrolled).toEqual(['Adana', 'Çorum']);
  });

  test('a letter typed after the list was scrolled by hand brings its first choice back in sight', () => {
    render(<List names={CITIES} />);
    scrolled.length = 0;
    fireEvent.change(field(), { target: { value: 'a' } });
    expect(scrolled).toEqual(['Adana']);
  });

  test.each(['shiftKey', 'ctrlKey', 'altKey', 'metaKey'])(
    'Home and End with %s are the field’s own, to select or move in its words',
    (modifier) => {
      render(<List names={CITIES} />);
      press('ArrowDown');
      for (const key of ['Home', 'End']) {
        const down = createEvent.keyDown(field(), { key, [modifier]: true });
        fireEvent(field(), down);
        expect(down.defaultPrevented).toBe(false);
        expect(active()).toBe('Bursa');
      }
    },
  );

  test('the key an engine reports as the input method’s is not given to the picker', () => {
    const left: string[] = [];
    render(<List names={CITIES} onLeft={(key) => left.push(key)} />);
    press('Process');
    expect(left).toEqual([]);
  });

  test('Safari’s Enter, pressed after the composition says it ended, is not given to the picker; the next one is', async () => {
    const left: string[] = [];
    render(<List names={CITIES} onLeft={(key) => left.push(key)} />);
    fireEvent.compositionStart(field());
    fireEvent.compositionEnd(field());
    press('Enter');
    expect(left).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    press('Enter');
    expect(left).toEqual(['Enter']);
  });

  test('neither moves for a composition’s keys nor gives them to the picker', () => {
    const left: string[] = [];
    render(<List names={CITIES} onLeft={(key) => left.push(key)} />);
    const down = createEvent.keyDown(field(), { key: 'ArrowDown', isComposing: true });
    fireEvent(field(), down);
    fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
    expect(down.defaultPrevented).toBe(false);
    expect(active()).toBe('Adana');
    expect(left).toEqual([]);
  });
});
