/** The one handle a view gives the screen it is drawn on (`view-handle.ts`, #2333), and when the screen holds which. */
import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { installDom } from '../../../testing/dom';
import { useViewHandle, viewSlot, type ViewHandle, type ViewSlot } from './view-handle';

installDom();

const NO_VIEW = 'no view';

/** A handle that says which view it is of: it steps from any item to its own name. */
const handleOf = (name: string): ViewHandle => ({
  focusItem: () => undefined,
  stepItem: () => name,
  showItem: null,
  revealItem: null,
  foldGroups: null,
});

const drawnOn = (slot: ViewSlot): string | null =>
  slot.current === null ? NO_VIEW : slot.current.stepItem('any', 1);

const View = ({ slot, name }: { readonly slot: ViewSlot; readonly name: string }): null => {
  useViewHandle(slot, handleOf(name));
  return null;
};

test('the screen holds the handle of the drawing that stands, and none once the view has gone', () => {
  const slot = viewSlot();
  expect(drawnOn(slot)).toBe(NO_VIEW);
  const view = render(<View slot={slot} name="first drawing" />);
  expect(drawnOn(slot)).toBe('first drawing');
  view.rerender(<View slot={slot} name="second drawing" />);
  expect(drawnOn(slot)).toBe('second drawing');
  view.unmount();
  expect(drawnOn(slot)).toBe(NO_VIEW);
});

test('a view drawn in another’s place is the one that answers, whole: nothing of the first is left', () => {
  const slot = viewSlot();
  const List = (): null => {
    useViewHandle(slot, { ...handleOf('list'), foldGroups: () => undefined });
    return null;
  };
  const view = render(<List />);
  expect(slot.current?.foldGroups).toBeFunction();
  view.rerender(<View slot={slot} name="board" />);
  expect(drawnOn(slot)).toBe('board');
  expect(slot.current?.foldGroups).toBeNull();
  view.unmount();
});

test('a view that leaves after another gave its own takes nothing of that one’s away', () => {
  const slot = viewSlot();
  const takeBackFirst = slot.give(handleOf('first'));
  const takeBackSecond = slot.give(handleOf('second'));
  takeBackFirst();
  expect(drawnOn(slot)).toBe('second');
  takeBackSecond();
  expect(drawnOn(slot)).toBe(NO_VIEW);
});

test('drawn again, a view is never without its handle: what runs in the same commit finds one', () => {
  const slot = viewSlot();
  const found: (string | null)[] = [];
  // A child's layout effect runs before its parent's, so before the view gives the handle of this drawing.
  const Row = ({ turn }: { readonly turn: number }): null => {
    useLayoutEffect(() => {
      if (turn > 1) found.push(drawnOn(slot));
    }, [turn]);
    return null;
  };
  const WithRow = ({ turn }: { readonly turn: number }): React.JSX.Element => {
    useViewHandle(slot, handleOf(`drawing ${String(turn)}`));
    return <Row turn={turn} />;
  };
  const view = render(<WithRow turn={1} />);
  view.rerender(<WithRow turn={2} />);
  expect(found).toEqual(['drawing 1']);
  view.unmount();
});

test('a handle is given whole, and only by its view: neither a part of one nor a write to the slot compiles', () => {
  const slot = viewSlot();
  const { focusItem, stepItem, showItem, revealItem } = handleOf('partial');
  // @ts-expect-error a view says of each thing asked of it how it does it, or that it does not: nothing of `foldGroups` here
  const give = (): unknown => slot.give({ focusItem, stepItem, showItem, revealItem });
  const write = (): void => {
    // @ts-expect-error the slot is filled by `give` alone
    slot.current = handleOf('written');
  };
  expect(give).toBeFunction();
  expect(write).toThrow();
  expect(drawnOn(slot)).toBe(NO_VIEW);
});
