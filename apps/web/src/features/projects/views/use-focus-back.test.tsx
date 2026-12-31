/**
 * An edit's end gives its cell the focus once the change is drawn, but only while the person has not taken it elsewhere (#3124).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useFocusBack, type FocusBack } from './use-focus-back';

installDom();
afterEach(cleanup);

const INDEX = new Map([['item', 3]]);

const listWithEditor = (): {
  readonly ask: FocusBack;
  readonly draw: () => void;
  readonly focused: string[];
  readonly at: (name: string) => HTMLElement;
} => {
  const focused: string[] = [];
  const handle: React.RefObject<WindowedRowsHandle | null> = {
    current: {
      focusRow: (index): void => {
        focused.push(`row ${String(index)}`);
      },
      focusCell: (index, column): void => {
        focused.push(`${column} ${String(index)}`);
      },
      showRow: (index): void => {
        focused.push(`shown ${String(index)}`);
      },
    },
  };
  let ask: FocusBack = () => undefined;
  const List = (): React.JSX.Element => {
    ask = useFocusBack(INDEX, handle);
    return (
      <>
        <div {...{ [CELL_EDITOR]: '' }} tabIndex={-1} data-testid="editor">
          <button type="button" data-testid="choice" />
        </div>
        <button type="button" data-testid="elsewhere" />
      </>
    );
  };
  const view = render(<List />);
  return {
    ask: (place): void => {
      ask(place);
    },
    draw: (): void => {
      view.rerender(<List />);
    },
    focused,
    at: (name): HTMLElement => view.getByTestId(name),
  };
};

describe('the focus given back as an edit ends', () => {
  test('goes to the cell, the focus still in the editor', () => {
    const list = listWithEditor();
    list.at('choice').focus();
    list.ask({ itemId: 'item', column: 'status', then: 'focus' });
    // A menu's card takes the focus from its item as the pointer leaves it: the person is still there.
    list.at('editor').focus();
    list.draw();
    expect(list.focused).toEqual(['status 3']);
  });

  test('stays where the person has gone before the draw, a cell’s and a row’s alike', () => {
    const list = listWithEditor();
    for (const place of [
      { itemId: 'item', column: 'status', then: 'focus' },
      { itemId: 'item', then: 'row' },
    ] as const) {
      list.at('choice').focus();
      list.ask(place);
      list.at('elsewhere').focus();
      list.draw();
    }
    expect(list.focused).toEqual([]);
  });

  test('goes to the cell where nothing held the focus as it was asked, unless something does by then', () => {
    const list = listWithEditor();
    list.ask({ itemId: 'item', column: 'status', then: 'focus' });
    list.draw();
    expect(list.focused).toEqual(['status 3']);
    list.ask({ itemId: 'item', column: 'status', then: 'focus' });
    list.at('elsewhere').focus();
    list.draw();
    expect(list.focused).toEqual(['status 3']);
  });
});
