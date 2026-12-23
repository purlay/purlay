/** The searched select says how many options the typed words leave, once the typing rests (#2179). */
import { afterEach, describe, expect, jest, spyOn, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import * as announcer from '../../../ui/announcer';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { COUNT_SAID_AFTER_MS, useSaidCount } from './use-said-count';

installDom();

afterEach(() => {
  jest.useRealTimers();
});

/** As many options as letters short of three: none left after three. */
const Probe = (): React.JSX.Element => {
  const [typed, setTyped] = useState('');
  useSaidCount(typed, Math.max(3 - typed.length, 0));
  return (
    <input
      aria-label="probe"
      value={typed}
      onChange={(event) => {
        setTyped(event.target.value);
      }}
    />
  );
};

const passes = (ms: number): void => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};

describe('the count of options left (#2179)', () => {
  test('is said once, after the typing rests, and never for no words', async () => {
    const view = await renderApp(<Probe />);
    jest.useFakeTimers();
    const said = spyOn(announcer, 'announce');
    const box = view.getByRole('textbox', { name: 'probe' });
    passes(COUNT_SAID_AFTER_MS * 2);
    fireEvent.change(box, { target: { value: 'i' } });
    passes(COUNT_SAID_AFTER_MS - 1);
    fireEvent.change(box, { target: { value: 'is' } });
    passes(COUNT_SAID_AFTER_MS - 1);
    expect(said).not.toHaveBeenCalled();
    passes(1);
    expect(said.mock.calls).toEqual([['polite', '1 option']]);
    fireEvent.change(box, { target: { value: 'ist' } });
    passes(COUNT_SAID_AFTER_MS);
    expect(said.mock.calls.at(-1)).toEqual(['polite', 'No option by that name']);
    said.mockRestore();
  });
});
