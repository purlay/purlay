import { expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { useArrivals } from './arrival';

installDom();

const Rows = ({
  ids,
  scope,
}: {
  readonly ids?: readonly string[];
  readonly scope?: string;
}): React.JSX.Element => {
  const arrival = useArrivals(ids, scope);
  return (
    <ul>
      {ids?.map((id) => (
        <li key={id} data-testid={`row-${id}`} {...arrival(id)}>
          <span>{id}</span>
        </li>
      ))}
    </ul>
  );
};

test('a newly arrived row finishes once, on its own final animation', () => {
  const view = render(<Rows />);
  view.rerender(<Rows ids={['existing']} />);
  expect(view.getByTestId('row-existing').hasAttribute('data-arrived')).toBe(false);

  view.rerender(<Rows ids={['existing', 'new']} />);
  const row = view.getByTestId('row-new');
  expect(row.hasAttribute('data-arrived')).toBe(true);

  fireEvent.animationEnd(view.getByText('new'), { animationName: 'arrive-glow' });
  fireEvent.animationEnd(row, { animationName: 'arrive-rise' });
  expect(row.hasAttribute('data-arrived')).toBe(true);

  fireEvent.animationEnd(row, { animationName: 'arrive-glow' });
  expect(row.hasAttribute('data-arrived')).toBe(false);

  view.rerender(<Rows ids={['existing']} />);
  view.rerender(<Rows ids={['existing', 'new']} />);
  expect(view.getByTestId('row-new').hasAttribute('data-arrived')).toBe(false);
  view.unmount();
});

test('rows a new scope shows did not arrive, and one still arriving when the scope changed stops arriving', () => {
  const view = render(<Rows ids={['a']} scope="open" />);
  view.rerender(<Rows ids={['a', 'b']} scope="open" />);
  expect(view.getByTestId('row-b').hasAttribute('data-arrived')).toBe(true);

  // A filter changed: what it shows now is its first look, not an arrival, the row that was arriving included.
  view.rerender(<Rows ids={['b', 'c']} scope="done" />);
  expect(view.getByTestId('row-b').hasAttribute('data-arrived')).toBe(false);
  expect(view.getByTestId('row-c').hasAttribute('data-arrived')).toBe(false);

  // Within the new scope, a row that comes later is an arrival again.
  view.rerender(<Rows ids={['b', 'c', 'd']} scope="done" />);
  expect(view.getByTestId('row-d').hasAttribute('data-arrived')).toBe(true);
  view.unmount();
});
