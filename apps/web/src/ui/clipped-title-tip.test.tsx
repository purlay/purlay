/**
 * The one tip of a list of cut-off titles (`clipped-title-tip.tsx`): said for a row whose words are cut by an ellipsis, from the
 * keyboard's focus at once and from the pointer after a moment, never for a title that fits, and gone with Escape.
 */
import { installDom } from '../testing/dom';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { useClippedTitleTip } from './clipped-title-tip';

installDom();

const List = (): React.JSX.Element => {
  const { rowEvents, tip } = useClippedTitleTip();
  return (
    <div>
      <button type="button" data-row="long" {...rowEvents('A long title')}>
        <span data-words="long" style={{ textOverflow: 'ellipsis' }}>
          A long ti
        </span>
      </button>
      <button type="button" data-row="short" {...rowEvents('Short')}>
        <span data-words="short" style={{ textOverflow: 'ellipsis' }}>
          Short
        </span>
      </button>
      {tip}
    </div>
  );
};

const cut = (
  view: ReturnType<typeof render>,
  which: string,
  scroll: number,
  client: number,
): void => {
  const words = view.container.querySelector(`[data-words="${which}"]`);
  if (words === null) throw new Error('the words are drawn');
  Object.defineProperty(words, 'scrollWidth', { configurable: true, value: scroll });
  Object.defineProperty(words, 'clientWidth', { configurable: true, value: client });
};
const row = (view: ReturnType<typeof render>, which: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(`[data-row="${which}"]`);
  if (found === null) throw new Error('the row is drawn');
  return found;
};

describe('the clipped title tip', () => {
  test('keyboard focus on a clipped row says the whole title at once; Escape takes it away', () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    act(() => {
      row(view, 'long').focus();
    });
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toBe('A long title');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    view.unmount();
  });

  test('a row whose title fits says nothing', async () => {
    const view = render(<List />);
    cut(view, 'short', 60, 60);
    act(() => {
      row(view, 'short').focus();
    });
    fireEvent.pointerEnter(row(view, 'short'));
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    view.unmount();
  });

  test('the pointer on a clipped row says it after a moment, and leaving takes it away', async () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    fireEvent.pointerEnter(row(view, 'long'), { pointerType: 'mouse' });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 550));
    });
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toBe('A long title');
    fireEvent.pointerLeave(row(view, 'long'));
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    view.unmount();
  });
});
