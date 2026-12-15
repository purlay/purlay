/**
 * A component test's DOM is there before its imports (`dom-preload.ts`), so React takes a browser's path for a text
 * field: a change made with no key reaches `onChange`, and a render that comes after it for any other reason keeps it.
 *
 * Found as "finds a person by the plain letters of a Turkish name" (#1791): `clear` emptied the field but not React's
 * state, the wall clock's minute drew the dialog again, and the old letters came back in front of the next ones typed.
 * Here the render between the two is made on purpose, so the order is not left to the clock.
 */
import { describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from './dom';
import { asksForDom } from './dom-first';
import { person } from './user';

installDom();

const Field = ({
  changes,
  drawAgain,
}: {
  readonly changes: string[];
  readonly drawAgain: { current: () => void };
}): React.JSX.Element => {
  const [value, setValue] = useState('');
  const [, setDrawn] = useState(0);
  drawAgain.current = (): void => {
    setDrawn((drawn) => drawn + 1);
  };
  return (
    <input
      aria-label="Find a person"
      value={value}
      onChange={(event) => {
        changes.push(event.target.value);
        setValue(event.target.value);
      }}
    />
  );
};

describe('the DOM before the imports', () => {
  test('a field emptied with no key is empty for React too, through a render for another reason', async () => {
    const changes: string[] = [];
    const drawAgain = {
      current: (): void => {
        throw new Error('not drawn yet');
      },
    };
    const view = render(<Field changes={changes} drawAgain={drawAgain} />);
    const field = view.getByLabelText('Find a person');
    if (!(field instanceof HTMLInputElement)) throw new Error('the field is not an input');
    await person().type(field, 'cag');
    await person().clear(field);
    act(() => {
      drawAgain.current();
    });
    expect(changes.at(-1)).toBe('');
    expect(field.value).toBe('');
    await person().type(field, 'ışık');
    expect(field.value).toBe('ışık');
    view.unmount();
  });

  test('is given to a file that calls installDom(), and not to one that only names it', () => {
    expect(asksForDom("import { installDom } from './dom';\n\ninstallDom();\n")).toBe(true);
    expect(asksForDom('/** A component test calls `installDom()` once. */\n')).toBe(false);
    expect(asksForDom("import { describe } from 'bun:test';\n")).toBe(false);
  });
});
